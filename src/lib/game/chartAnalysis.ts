import type { ChartNote, Difficulty, GrooveRadar } from './types';

export interface ChartStats {
  notes: number;
  onsets: number;
  jumps: number;
  holds: number;
  avgNps: number;
  peakNps: number;
  /** Share of onsets on sixteenth off-beats. */
  offbeat16: number;
  holdShare: number;
  drainSec: number;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function chartStats(notes: ChartNote[]): ChartStats {
  if (notes.length === 0) {
    return { notes: 0, onsets: 0, jumps: 0, holds: 0, avgNps: 0, peakNps: 0, offbeat16: 0, holdShare: 0, drainSec: 0 };
  }
  const times: number[] = [];
  const byTime = new Map<number, number>();
  let holds = 0;
  let holdMs = 0;
  let off16 = 0;
  for (const n of notes) {
    if (!byTime.has(n.timeMs)) {
      times.push(n.timeMs);
      const frac = n.beat * 2 - Math.floor(n.beat * 2);
      if (frac > 0.01 && frac < 0.99) off16++;
    }
    byTime.set(n.timeMs, (byTime.get(n.timeMs) ?? 0) + 1);
    if (n.holdMs > 0) {
      holds++;
      holdMs += n.holdMs;
    }
  }
  const jumps = [...byTime.values()].filter((c) => c >= 2).length;
  const first = notes[0].timeMs;
  const last = notes[notes.length - 1].timeMs;
  const drainSec = Math.max(1, (last - first) / 1000);

  // Densest 2-second window.
  const win = 2000;
  let peak = 0;
  let j = 0;
  for (let i = 0; i < notes.length; i++) {
    while (notes[j].timeMs < notes[i].timeMs - win) j++;
    peak = Math.max(peak, i - j + 1);
  }

  return {
    notes: notes.length,
    onsets: times.length,
    jumps,
    holds,
    avgNps: notes.length / drainSec,
    peakNps: peak / (win / 1000),
    offbeat16: off16 / times.length,
    holdShare: holdMs / (drainSec * 1000),
    drainSec,
  };
}

const LEVEL_RANGE: Record<Difficulty, [number, number]> = {
  Easy: [1, 5],
  Normal: [3, 8],
  Hard: [6, 11],
  Expert: [9, 15],
};

export function analyzeChart(
  notes: ChartNote[],
  _bpm: number,
  difficulty: Difficulty,
): { level: number; radar: GrooveRadar; stats: ChartStats } {
  const s = chartStats(notes);
  const jumpRate = (s.jumps / s.drainSec) * 60; // per minute
  const raw = s.avgNps * 0.95 + s.peakNps * 0.45 + s.offbeat16 * 2.2 + Math.min(1.5, jumpRate / 40);
  const [lo, hi] = LEVEL_RANGE[difficulty];
  const level = Math.max(lo, Math.min(hi, Math.round(raw)));
  const radar: GrooveRadar = {
    stream: clamp01(s.avgNps / 9),
    voltage: clamp01(s.peakNps / 13),
    air: clamp01(jumpRate / 50),
    freeze: clamp01(s.holdShare * 1.6),
    chaos: clamp01(s.offbeat16 * 1.8 + (s.peakNps - s.avgNps) / 20),
  };
  return { level, radar, stats: s };
}
