export type Difficulty = 'Easy' | 'Normal' | 'Hard' | 'Expert';

export const DIFFICULTIES: readonly Difficulty[] = ['Easy', 'Normal', 'Hard', 'Expert'];

export type Lane = 0 | 1 | 2 | 3;

export const LANE_COUNT = 4;

export interface ChartNote {
  /** Song time in ms at normal speed. */
  timeMs: number;
  lane: Lane;
  /** Freeze-arrow length in ms; 0 for a tap. */
  holdMs: number;
  /** Position in beats from the song start (drives the rhythm colors). */
  beat: number;
}

/** DDR-style groove radar values, each 0..1. */
export interface GrooveRadar {
  stream: number;
  voltage: number;
  air: number;
  freeze: number;
  chaos: number;
}

export interface Chart {
  songId: string;
  difficulty: Difficulty;
  bpm: number;
  notes: ChartNote[];
  /** Difficulty rating 1..15. */
  level: number;
  radar: GrooveRadar;
  /** Total length of the song audio in ms. */
  songLengthMs: number;
}

export type JudgementName = 'marvelous' | 'perfect' | 'great' | 'good' | 'miss';

export const JUDGEMENTS: readonly JudgementName[] = ['marvelous', 'perfect', 'great', 'good', 'miss'];

export type Grade = 'SS' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

/** Clear lamps, worst to best. */
export type Lamp = 'none' | 'failed' | 'clear' | 'fc' | 'pfc' | 'mfc';

export const LAMP_ORDER: readonly Lamp[] = ['none', 'failed', 'clear', 'fc', 'pfc', 'mfc'];

export const LAMP_LABEL: Record<Lamp, string> = {
  none: 'NO PLAY',
  failed: 'FAILED',
  clear: 'CLEAR',
  fc: 'FULL COMBO',
  pfc: 'PERFECT FULL COMBO',
  mfc: 'MARVELOUS FULL COMBO',
};

export type ModId =
  | 'EZ'
  | 'NF'
  | 'HT'
  | 'HR'
  | 'SD'
  | 'PF'
  | 'DT'
  | 'NC'
  | 'HD'
  | 'SU'
  | 'FL'
  | 'MR'
  | 'RD'
  | 'RV'
  | 'AT';

export interface HitRecord {
  /** Note time in (rate-adjusted) song ms. */
  t: number;
  /** Hit error in ms; negative = early. */
  offset: number;
  judgement: JudgementName;
}

export interface PlayResult {
  songId: string;
  difficulty: Difficulty;
  level: number;
  mods: ModId[];
  rate: number;
  score: number;
  maxCombo: number;
  accuracy: number;
  counts: Record<JudgementName, number>;
  holdsOk: number;
  holdsNg: number;
  totalNotes: number;
  failed: boolean;
  autoplay: boolean;
  grade: Grade;
  lamp: Lamp;
  unstableRate: number;
  meanOffset: number;
  early: number;
  late: number;
  hits: HitRecord[];
  /** [time ms, life 0..1] samples over the song. */
  life: [number, number][];
  /** Song length (rate-adjusted ms). */
  lengthMs: number;
}
