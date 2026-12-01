import type { Grade, HitRecord, JudgementName, Lamp } from './types';

export const BASE_POINTS: Record<JudgementName, number> = {
  marvelous: 320,
  perfect: 300,
  great: 200,
  good: 100,
  miss: 0,
};

/** Points for a completed freeze arrow (before multipliers). */
export const HOLD_POINTS = 150;

export const ACCURACY_WEIGHT: Record<JudgementName, number> = {
  marvelous: 1,
  perfect: 0.98,
  great: 0.75,
  good: 0.4,
  miss: 0,
};

/** Life gauge changes (gauge runs 0..1). Losses are scaled by the mods' drain. */
export const LIFE = {
  start: 0.5,
  gain: { marvelous: 0.01, perfect: 0.008, great: 0.004, good: 0, miss: -0.06 } as Record<JudgementName, number>,
  holdOk: 0.008,
  holdNg: -0.05,
};

export interface MultiplierTier {
  combo: number;
  mult: number;
}

export const MULTIPLIER_TIERS: readonly MultiplierTier[] = [
  { combo: 0, mult: 1 },
  { combo: 10, mult: 2 },
  { combo: 25, mult: 3 },
  { combo: 50, mult: 4 },
];

export function multiplierFor(combo: number): number {
  let m = 1;
  for (const t of MULTIPLIER_TIERS) if (combo >= t.combo) m = t.mult;
  return m;
}

/** Progress 0..1 towards the next multiplier tier (1 when maxed). */
export function multiplierProgress(combo: number): number {
  for (let i = 0; i < MULTIPLIER_TIERS.length - 1; i++) {
    const a = MULTIPLIER_TIERS[i];
    const b = MULTIPLIER_TIERS[i + 1];
    if (combo < b.combo) return (combo - a.combo) / (b.combo - a.combo);
  }
  return 1;
}

export const GRADE_THRESHOLDS: [Grade, number][] = [
  ['SS', 99],
  ['S', 95],
  ['A', 90],
  ['B', 80],
  ['C', 70],
  ['D', 0],
];

export function gradeFor(accuracy: number, failed: boolean): Grade {
  if (failed) return 'F';
  for (const [g, min] of GRADE_THRESHOLDS) if (accuracy >= min) return g;
  return 'D';
}

export function lampFor(counts: Record<JudgementName, number>, holdsNg: number, failed: boolean): Lamp {
  if (failed) return 'failed';
  if (counts.miss > 0 || holdsNg > 0) return 'clear';
  if (counts.great > 0 || counts.good > 0) return 'fc';
  if (counts.perfect > 0) return 'pfc';
  return 'mfc';
}

export interface HitStats {
  /** Unstable rate: 10 × standard deviation of hit errors (ms). */
  unstableRate: number;
  meanOffset: number;
  early: number;
  late: number;
}

export function hitStats(hits: readonly HitRecord[], marvelousWindow: number): HitStats {
  const offsets = hits.filter((h) => h.judgement !== 'miss').map((h) => h.offset);
  if (offsets.length === 0) return { unstableRate: 0, meanOffset: 0, early: 0, late: 0 };
  const mean = offsets.reduce((a, b) => a + b, 0) / offsets.length;
  const variance = offsets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / offsets.length;
  let early = 0;
  let late = 0;
  for (const o of offsets) {
    if (o < -marvelousWindow) early++;
    else if (o > marvelousWindow) late++;
  }
  return { unstableRate: Math.sqrt(variance) * 10, meanOffset: mean, early, late };
}
