/**
 * The song library: song specs, composed music, generated charts (memoised)
 * and rendered audio (rendered in a worker, cached).
 */
import { audio } from './audio';
import { generateChart } from './game/chartGenerator';
import type { Chart, Difficulty } from './game/types';
import { DIFFICULTIES } from './game/types';
import { STEPS_PER_BAR, composeSong, stepSeconds } from './music/composer';
import { RenderCancelled, RenderClient } from './music/renderClient';
import type { RenderPriority, RenderedAudio } from './music/renderClient';
import { SONG_SPECS, TUTORIAL_BEAT, findSpec } from './music/songs';
import type { ComposedSong, SongSpec } from './music/types';

export { RenderCancelled };

export const SONGS: readonly SongSpec[] = SONG_SPECS;
export const TUTORIAL_SONG: SongSpec = TUTORIAL_BEAT;

const composed = new Map<string, ComposedSong>();
const charts = new Map<string, Chart>();

export function getSpec(id: string): SongSpec {
  const spec = findSpec(id);
  if (!spec) throw new Error(`Unknown song ${id}`);
  return spec;
}

export function getComposed(id: string): ComposedSong {
  let song = composed.get(id);
  if (!song) {
    song = composeSong(getSpec(id));
    composed.set(id, song);
  }
  return song;
}

export function getChart(id: string, difficulty: Difficulty): Chart {
  const key = `${id}:${difficulty}`;
  let chart = charts.get(key);
  if (!chart) {
    chart = generateChart(getComposed(id), difficulty);
    charts.set(key, chart);
  }
  return chart;
}

export function getCharts(id: string): Record<Difficulty, Chart> {
  const out = {} as Record<Difficulty, Chart>;
  for (const d of DIFFICULTIES) out[d] = getChart(id, d);
  return out;
}

/** Song length in seconds at normal speed. */
export function songLengthSec(id: string): number {
  const song = getComposed(id);
  return song.totalSteps * stepSeconds(song.bpm);
}

export function formatLength(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- audio --

class Lru<T> {
  private readonly map = new Map<string, T>();
  private readonly cap: number;
  constructor(cap: number) {
    this.cap = cap;
  }
  get(key: string): T | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, value: T): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.cap) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  delete(key: string): void {
    this.map.delete(key);
  }
}

const client = new RenderClient();
const fullCache = new Lru<Promise<AudioBuffer>>(2);
const previewCache = new Lru<Promise<PreviewAudio>>(8);
const progress = new Map<string, number>();
const progressListeners = new Map<string, Set<(p: number) => void>>();

export interface PreviewAudio {
  buffer: AudioBuffer;
  /** Loop region within the buffer, seconds. */
  loopStart: number;
  loopEnd: number;
}

async function toBuffer(r: RenderedAudio): Promise<AudioBuffer> {
  await audio.unlock().catch(() => undefined);
  return audio.createBuffer(r.left, r.right, r.sampleRate);
}

function fullKey(id: string, tempoScale: number): string {
  return `${id}@${tempoScale}`;
}

function setProgress(key: string, p: number): void {
  progress.set(key, p);
  progressListeners.get(key)?.forEach((fn) => fn(p));
}

function requestFull(id: string, tempoScale: number, priority: RenderPriority): Promise<AudioBuffer> {
  const key = fullKey(id, tempoScale);
  const cached = fullCache.get(key);
  if (cached) {
    if (priority === 0) client.promote((p) => p.songId === id && p.tempoScale === tempoScale && p.fromStep === undefined, 0);
    return cached;
  }
  setProgress(key, 0);
  const promise = client
    .render({ songId: id, tempoScale }, priority, (p) => setProgress(key, p))
    .then(toBuffer);
  promise.then(
    () => setProgress(key, 1),
    () => fullCache.delete(key),
  );
  fullCache.set(key, promise);
  return promise;
}

/** Full song audio for gameplay. */
export function loadSongAudio(id: string, tempoScale: number, onProgress?: (p: number) => void): Promise<AudioBuffer> {
  const key = fullKey(id, tempoScale);
  let unsubscribe = () => {};
  if (onProgress) {
    const set = progressListeners.get(key) ?? new Set();
    set.add(onProgress);
    progressListeners.set(key, set);
    unsubscribe = () => set.delete(onProgress);
    onProgress(progress.get(key) ?? 0);
  }
  const p = requestFull(id, tempoScale, 0);
  p.then(unsubscribe, unsubscribe);
  return p;
}

/** Starts rendering in the background so it's ready when the player hits start. */
export function prefetchSongAudio(id: string, tempoScale: number): void {
  requestFull(id, tempoScale, 2).catch(() => undefined);
}

export function previewRange(spec: SongSpec): { from: number; to: number } {
  const song = getComposed(spec.id);
  const section = song.sections[Math.min(spec.previewSection, song.sections.length - 1)];
  const barSec = stepSeconds(spec.bpm) * STEPS_PER_BAR;
  const bars = Math.max(4, Math.min(12, Math.round(15 / barSec / 2) * 2));
  const from = section.startStep;
  return { from, to: Math.min(song.totalSteps, from + bars * STEPS_PER_BAR) };
}

/** A ~15 second loop of the song's hook for the song wheel. */
export function loadPreview(id: string): Promise<PreviewAudio> {
  const cached = previewCache.get(id);
  if (cached) return cached;
  const spec = getSpec(id);
  const { from, to } = previewRange(spec);
  const promise = client
    .render({ songId: id, tempoScale: 1, fromStep: from, toStep: to, tailSec: 0.8 }, 1)
    .then(async (r) => ({
      buffer: await toBuffer(r),
      loopStart: 0,
      loopEnd: (to - from) * r.stepSec,
    }));
  promise.catch(() => previewCache.delete(id));
  previewCache.set(id, promise);
  return promise;
}

/** Drops queued previews for songs the player has already scrolled past. */
export function cancelStalePreviews(keepId: string): void {
  client.cancelQueued((p, priority) => priority === 1 && p.songId !== keepId);
}
