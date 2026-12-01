/**
 * Gameplay modifiers in the spirit of osu! and StepMania.
 */
import type { ChartNote, Lane, ModId } from './types';

export type ModCategory = 'reduction' | 'increase' | 'fun';

export interface ModInfo {
  id: ModId;
  name: string;
  description: string;
  category: ModCategory;
  /** Score multiplier. */
  multiplier: number;
  color: string;
  incompatible: ModId[];
}

export const MODS: ModInfo[] = [
  {
    id: 'EZ',
    name: 'Easy',
    description: 'Wider timing windows and the life gauge drains half as fast.',
    category: 'reduction',
    multiplier: 0.5,
    color: '#4ade80',
    incompatible: ['HR'],
  },
  {
    id: 'NF',
    name: 'No Fail',
    description: "You can't fail, no matter how empty the life gauge gets.",
    category: 'reduction',
    multiplier: 0.5,
    color: '#60a5fa',
    incompatible: ['SD', 'PF', 'AT'],
  },
  {
    id: 'HT',
    name: 'Half Time',
    description: 'Everything plays at 0.75× speed.',
    category: 'reduction',
    multiplier: 0.3,
    color: '#a3a3a3',
    incompatible: ['DT', 'NC'],
  },
  {
    id: 'HR',
    name: 'Hard Rock',
    description: 'Tighter timing windows and a hungrier life gauge.',
    category: 'increase',
    multiplier: 1.06,
    color: '#f87171',
    incompatible: ['EZ'],
  },
  {
    id: 'SD',
    name: 'Sudden Death',
    description: 'One miss or dropped freeze and the stage is over.',
    category: 'increase',
    multiplier: 1,
    color: '#fb923c',
    incompatible: ['NF', 'PF', 'AT'],
  },
  {
    id: 'PF',
    name: 'Perfect',
    description: 'Anything below PERFECT fails the stage.',
    category: 'increase',
    multiplier: 1,
    color: '#facc15',
    incompatible: ['NF', 'SD', 'AT'],
  },
  {
    id: 'DT',
    name: 'Double Time',
    description: '1.5× speed with the original pitch.',
    category: 'increase',
    multiplier: 1.12,
    color: '#c084fc',
    incompatible: ['HT', 'NC'],
  },
  {
    id: 'NC',
    name: 'Nightcore',
    description: '1.5× speed AND pitched up — the real nightcore sound.',
    category: 'increase',
    multiplier: 1.12,
    color: '#f472b6',
    incompatible: ['HT', 'DT'],
  },
  {
    id: 'HD',
    name: 'Hidden',
    description: 'Arrows fade out before they reach the receptors.',
    category: 'increase',
    multiplier: 1.06,
    color: '#94a3b8',
    incompatible: ['SU', 'FL'],
  },
  {
    id: 'SU',
    name: 'Sudden',
    description: 'Arrows only appear close to the receptors.',
    category: 'increase',
    multiplier: 1.06,
    color: '#38bdf8',
    incompatible: ['HD', 'FL'],
  },
  {
    id: 'FL',
    name: 'Flashlight',
    description: 'Only a small window around the receptors is lit, and it shrinks as your combo grows.',
    category: 'increase',
    multiplier: 1.12,
    color: '#fde047',
    incompatible: ['HD', 'SU'],
  },
  {
    id: 'MR',
    name: 'Mirror',
    description: 'Flips the chart left to right.',
    category: 'fun',
    multiplier: 1,
    color: '#2dd4bf',
    incompatible: ['RD'],
  },
  {
    id: 'RD',
    name: 'Random',
    description: 'Shuffles the lanes every play.',
    category: 'fun',
    multiplier: 1,
    color: '#e879f9',
    incompatible: ['MR'],
  },
  {
    id: 'RV',
    name: 'Reverse',
    description: 'Classic upscroll: arrows rise to receptors at the top.',
    category: 'fun',
    multiplier: 1,
    color: '#818cf8',
    incompatible: [],
  },
  {
    id: 'AT',
    name: 'Autoplay',
    description: 'Sit back and watch a perfect play. Scores are not saved.',
    category: 'fun',
    multiplier: 1,
    color: '#e5e7eb',
    incompatible: ['NF', 'SD', 'PF'],
  },
];

const MOD_BY_ID = new Map(MODS.map((m) => [m.id, m]));

export function modInfo(id: ModId): ModInfo {
  return MOD_BY_ID.get(id)!;
}

const ORDER = MODS.map((m) => m.id);

/** Toggles a mod, removing any mods that conflict with it. */
export function toggleMod(current: readonly ModId[], id: ModId): ModId[] {
  if (current.includes(id)) return current.filter((m) => m !== id);
  const blocked = new Set(modInfo(id).incompatible);
  const next = current.filter((m) => !blocked.has(m) && !modInfo(m).incompatible.includes(id));
  next.push(id);
  return next.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
}

export function sanitizeMods(list: readonly string[]): ModId[] {
  let out: ModId[] = [];
  for (const m of list) {
    if (MOD_BY_ID.has(m as ModId) && !out.includes(m as ModId)) out = toggleMod(out, m as ModId);
  }
  return out;
}

export function scoreMultiplier(mods: readonly ModId[]): number {
  return mods.reduce((acc, m) => acc * modInfo(m).multiplier, 1);
}

export interface Windows {
  marvelous: number;
  perfect: number;
  great: number;
  good: number;
}

export const BASE_WINDOWS: Windows = { marvelous: 18, perfect: 40, great: 75, good: 120 };

export interface PlayConfig {
  mods: ModId[];
  /** Overall speed: 1.5 for DT/NC, 0.75 for HT. */
  rate: number;
  /** Tempo the song is rendered at (DT/HT keep pitch by re-rendering). */
  tempoScale: number;
  /** Playback rate of the rendered audio (NC speeds up the record). */
  playbackRate: number;
  windows: Windows;
  /** Multiplier on life lost from misses and dropped freezes. */
  drain: number;
  noFail: boolean;
  suddenDeath: boolean;
  perfectOnly: boolean;
  autoplay: boolean;
  hidden: boolean;
  sudden: boolean;
  flashlight: boolean;
  reverse: boolean;
  scoreMultiplier: number;
}

export function buildPlayConfig(mods: readonly ModId[]): PlayConfig {
  const has = (m: ModId) => mods.includes(m);
  const rate = has('DT') || has('NC') ? 1.5 : has('HT') ? 0.75 : 1;
  const windowScale = has('EZ') ? 1.4 : has('HR') ? 0.7 : 1;
  const windows: Windows = {
    marvelous: BASE_WINDOWS.marvelous * windowScale,
    perfect: BASE_WINDOWS.perfect * windowScale,
    great: BASE_WINDOWS.great * windowScale,
    good: BASE_WINDOWS.good * windowScale,
  };
  return {
    mods: [...mods],
    rate,
    tempoScale: has('NC') ? 1 : rate,
    playbackRate: has('NC') ? rate : 1,
    windows,
    drain: has('EZ') ? 0.5 : has('HR') ? 1.6 : 1,
    noFail: has('NF') || has('AT'),
    suddenDeath: has('SD'),
    perfectOnly: has('PF'),
    autoplay: has('AT'),
    hidden: has('HD'),
    sudden: has('SU'),
    flashlight: has('FL'),
    reverse: has('RV'),
    scoreMultiplier: scoreMultiplier(mods),
  };
}

/** Applies Mirror/Random lane changes and the speed rate to a chart's notes. */
export function prepareNotes(notes: readonly ChartNote[], mods: readonly ModId[], rate: number, seed: number): ChartNote[] {
  let map: Lane[] = [0, 1, 2, 3];
  if (mods.includes('MR')) map = [3, 2, 1, 0];
  if (mods.includes('RD')) {
    let a = seed | 0 || 1;
    const rnd = () => {
      a ^= a << 13;
      a ^= a >>> 17;
      a ^= a << 5;
      return (a >>> 0) / 4294967296;
    };
    // Re-roll until it differs from the original order.
    for (let tries = 0; tries < 8; tries++) {
      const m: Lane[] = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [m[i], m[j]] = [m[j], m[i]];
      }
      map = m;
      if (m.some((l, i) => l !== i)) break;
    }
  }
  return notes.map((n) => ({
    timeMs: n.timeMs / rate,
    lane: map[n.lane],
    holdMs: n.holdMs / rate,
    beat: n.beat,
  }));
}

/** Short mod string like "HD DT" for HUDs and records. */
export function modsLabel(mods: readonly ModId[]): string {
  return mods.length ? mods.join(' ') : 'NO MOD';
}
