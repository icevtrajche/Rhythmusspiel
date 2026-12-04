/**
 * Main-thread side of the song renderer. Jobs run one at a time in a Web
 * Worker; queued jobs can be dropped (e.g. when the player scrolls past a song
 * before its preview is ready). Falls back to rendering on the main thread if
 * workers are unavailable.
 */
import { composeSong } from './composer';
import type { RenderRequest, RenderResponse } from './protocol';
import { findSpec } from './songs';
import { STYLE_SOUNDS } from './styles';
import { renderSong } from './synth';

export interface RenderedAudio {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  startStep: number;
  stepSec: number;
}

export type RenderPriority = 0 | 1 | 2; // 0 = needed now, 1 = preview, 2 = prefetch

export type RenderParams = Omit<RenderRequest, 'id'>;

interface Job {
  req: RenderRequest;
  priority: RenderPriority;
  resolve: (r: RenderedAudio) => void;
  reject: (e: Error) => void;
  onProgress?: (p: number) => void;
}

export class RenderCancelled extends Error {
  constructor() {
    super('Render cancelled');
    this.name = 'RenderCancelled';
  }
}

export class RenderClient {
  private worker: Worker | null = null;
  private workerBroken = false;
  private nextId = 1;
  private queue: Job[] = [];
  private current: Job | null = null;

  render(params: RenderParams, priority: RenderPriority, onProgress?: (p: number) => void): Promise<RenderedAudio> {
    return new Promise<RenderedAudio>((resolve, reject) => {
      const job: Job = { req: { ...params, id: this.nextId++ }, priority, resolve, reject, onProgress };
      this.queue.push(job);
      this.queue.sort((a, b) => a.priority - b.priority || a.req.id - b.req.id);
      this.pump();
    });
  }

  /** Raises the priority of queued jobs that match (e.g. a prefetch the player now needs). */
  promote(match: (params: RenderParams) => boolean, priority: RenderPriority): void {
    let changed = false;
    for (const job of this.queue) {
      if (match(job.req) && job.priority > priority) {
        job.priority = priority;
        changed = true;
      }
    }
    if (changed) this.queue.sort((a, b) => a.priority - b.priority || a.req.id - b.req.id);
  }

  /** Drops queued (not yet running) jobs that match. */
  cancelQueued(match: (params: RenderParams, priority: RenderPriority) => boolean): void {
    const keep: Job[] = [];
    for (const job of this.queue) {
      if (match(job.req, job.priority)) job.reject(new RenderCancelled());
      else keep.push(job);
    }
    this.queue = keep;
  }

  private ensureWorker(): Worker | null {
    if (this.workerBroken) return null;
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<RenderResponse>) => this.onMessage(e.data);
      w.onerror = (e) => {
        e.preventDefault();
        this.workerBroken = true;
        this.worker?.terminate();
        this.worker = null;
        const job = this.current;
        this.current = null;
        if (job) {
          // Retry the interrupted job on the main thread.
          this.queue.unshift(job);
        }
        this.pump();
      };
      this.worker = w;
      return w;
    } catch {
      this.workerBroken = true;
      return null;
    }
  }

  private onMessage(msg: RenderResponse): void {
    const job = this.current;
    if (!job || msg.id !== job.req.id) return;
    if (msg.type === 'progress') {
      job.onProgress?.(msg.progress);
      return;
    }
    this.current = null;
    if (msg.type === 'done') {
      job.onProgress?.(1);
      job.resolve({
        left: msg.left,
        right: msg.right,
        sampleRate: msg.sampleRate,
        startStep: msg.startStep,
        stepSec: msg.stepSec,
      });
    } else {
      job.reject(new Error(msg.message));
    }
    this.pump();
  }

  private pump(): void {
    if (this.current || this.queue.length === 0) return;
    const job = this.queue.shift()!;
    this.current = job;
    const worker = this.ensureWorker();
    if (worker) {
      worker.postMessage(job.req);
      return;
    }
    // Main-thread fallback; yield first so the UI can paint a loading state.
    setTimeout(() => {
      try {
        const spec = findSpec(job.req.songId);
        if (!spec) throw new Error(`Unknown song ${job.req.songId}`);
        const res = renderSong(composeSong(spec), STYLE_SOUNDS[spec.style], {
          tempoScale: job.req.tempoScale,
          fromStep: job.req.fromStep,
          toStep: job.req.toStep,
          tailSec: job.req.tailSec,
        });
        job.onProgress?.(1);
        job.resolve(res);
      } catch (err) {
        job.reject(err instanceof Error ? err : new Error(String(err)));
      }
      this.current = null;
      this.pump();
    }, 30);
  }
}
