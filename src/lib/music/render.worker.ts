/// Web Worker that renders songs off the main thread.
import { composeSong } from './composer';
import type { RenderRequest, RenderResponse } from './protocol';
import { findSpec } from './songs';
import { STYLE_SOUNDS } from './styles';
import { renderSong } from './synth';
import type { ComposedSong } from './types';

interface WorkerScope {
  onmessage: ((e: MessageEvent<RenderRequest>) => void) | null;
  postMessage(message: RenderResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const composed = new Map<string, ComposedSong>();

scope.onmessage = (e) => {
  const req = e.data;
  try {
    const spec = findSpec(req.songId);
    if (!spec) throw new Error(`Unknown song ${req.songId}`);
    let song = composed.get(spec.id);
    if (!song) {
      song = composeSong(spec);
      composed.set(spec.id, song);
    }
    let lastPost = 0;
    const res = renderSong(song, STYLE_SOUNDS[spec.style], {
      tempoScale: req.tempoScale,
      fromStep: req.fromStep,
      toStep: req.toStep,
      tailSec: req.tailSec,
      onProgress: (p) => {
        const now = Date.now();
        if (now - lastPost > 100) {
          lastPost = now;
          scope.postMessage({ id: req.id, type: 'progress', progress: p });
        }
      },
    });
    scope.postMessage(
      {
        id: req.id,
        type: 'done',
        left: res.left,
        right: res.right,
        sampleRate: res.sampleRate,
        startStep: res.startStep,
        stepSec: res.stepSec,
      },
      [res.left.buffer, res.right.buffer],
    );
  } catch (err) {
    scope.postMessage({ id: req.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
