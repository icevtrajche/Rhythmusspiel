/** Messages between the main thread and the render worker. */

export interface RenderRequest {
  id: number;
  songId: string;
  tempoScale: number;
  fromStep?: number;
  toStep?: number;
  tailSec?: number;
}

export interface RenderDone {
  id: number;
  type: 'done';
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  startStep: number;
  stepSec: number;
}

export type RenderResponse =
  | { id: number; type: 'progress'; progress: number }
  | RenderDone
  | { id: number; type: 'error'; message: string };
