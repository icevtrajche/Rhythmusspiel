/**
 * Interactive tutorial lessons. Each lesson is a short scripted chart played
 * over a looping 100 BPM backing beat, with a goal to pass.
 */
import type { ChartNote, Lane, PlayResult } from './types';

export const TUTORIAL_BPM = 100;
const BEAT = 60_000 / TUTORIAL_BPM;
/** The backing loop's first bar is an intro; notes start after it. */
const START_BEAT = 4;

export interface Lesson {
  id: string;
  title: string;
  lines: string[];
  goalText: string;
  notes: ChartNote[];
  /** Show the timing bar explanation callouts. */
  focusTiming?: boolean;
  passed: (r: PlayResult) => boolean;
}

function note(beat: number, lane: Lane, holdBeats = 0): ChartNote {
  return { timeMs: (START_BEAT + beat) * BEAT, lane, holdMs: holdBeats * BEAT, beat: START_BEAT + beat };
}

const hits = (r: PlayResult) => r.counts.marvelous + r.counts.perfect + r.counts.great + r.counts.good;

export const LESSONS: Lesson[] = [
  {
    id: 'tap',
    title: 'Step on the beat',
    lines: [
      'Arrows scroll toward the grey receptors.',
      'Press the matching key the moment an arrow reaches its receptor.',
      'Default keys are D F J K, and the arrow keys ← ↓ ↑ → work too.',
    ],
    goalText: 'Hit 6 of the 8 arrows',
    notes: [0, 1, 2, 3, 3, 2, 1, 0].map((lane, i) => note(i * 2, lane as Lane)),
    passed: (r) => hits(r) >= 6,
  },
  {
    id: 'timing',
    title: 'Timing & the UR bar',
    lines: [
      'The closer you are, the better the judgement: MARVELOUS › PERFECT › GREAT › GOOD.',
      'Watch the bar at the bottom: ticks on the left were early, ticks on the right were late.',
      'UR (unstable rate) measures how consistent you are. Lower is better.',
    ],
    goalText: 'Get 8 GREATs or better',
    focusTiming: true,
    notes: [0, 3, 1, 2, 0, 3, 1, 2, 3, 0, 2, 1].map((lane, i) => note(i, lane as Lane)),
    passed: (r) => r.counts.marvelous + r.counts.perfect + r.counts.great >= 8,
  },
  {
    id: 'jumps',
    title: 'Jumps',
    lines: ['Two arrows at once is a JUMP.', 'Press both keys together.'],
    goalText: 'Hit 9 of the 12 arrows',
    notes: (
      [
        [0, 3],
        [1, 2],
        [0, 2],
        [1, 3],
        [0, 1],
        [2, 3],
      ] as [Lane, Lane][]
    ).flatMap(([a, b], i) => [note(i * 2, a), note(i * 2, b)]),
    passed: (r) => hits(r) >= 9,
  },
  {
    id: 'freeze',
    title: 'Freeze arrows',
    lines: [
      'A green tail means HOLD the key until the tail has passed.',
      'Let go too early and the freeze is N.G. (no good).',
    ],
    goalText: 'Complete 3 of the 4 freezes',
    notes: [note(0, 1, 2), note(4, 2, 2), note(8, 0, 3), note(12, 3, 3)],
    passed: (r) => r.holdsOk >= 3,
  },
  {
    id: 'combo',
    title: 'Combo multiplier',
    lines: [
      'Every hit in a row builds your COMBO.',
      'At 10 combo your score multiplier becomes ×2, at 25 it’s ×3 and at 50 it’s ×4.',
      'A miss resets it, so stay steady!',
    ],
    goalText: 'Reach a 25 combo (×3)',
    notes: (() => {
      const out: ChartNote[] = [];
      const pattern: Lane[] = [0, 1, 2, 3, 2, 1, 0, 3, 1, 2, 0, 3, 3, 2, 1, 0];
      for (let i = 0; i < 32; i++) out.push(note(i * 0.5 + (i >= 16 ? 1 : 0), pattern[i % pattern.length]));
      return out;
    })(),
    passed: (r) => r.maxCombo >= 25,
  },
];

export const OUTRO_LINES = [
  'Mods (TAB on song select) change the game: DT and NC speed it up, and NC also pitches it up, nightcore-style.',
  'HD, SUDDEN and FL hide arrows. Mirror, Random and Reverse remix the playfield.',
  'Options (O) has scroll speed, key bindings and an audio offset. Use your average timing from the results screen to tune it.',
];
