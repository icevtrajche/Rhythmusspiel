/** Personal bests and app state saved in localStorage. */
import { sanitizeMods } from './game/mods';
import { DIFFICULTIES, LAMP_ORDER } from './game/types';
import type { Difficulty, Grade, Lamp, ModId, PlayResult } from './game/types';

export interface ChartRecord {
  score: number;
  accuracy: number;
  grade: Grade;
  lamp: Lamp;
  maxCombo: number;
  plays: number;
  /** Mods used for the best score. */
  mods: ModId[];
  date: number;
}

export interface AppState {
  songId: string;
  difficulty: Difficulty;
  mods: ModId[];
  tutorialDone: boolean;
}

const RECORDS_KEY = 'beatdrop.records.v2';
const STATE_KEY = 'beatdrop.state.v2';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export function recordKey(songId: string, difficulty: Difficulty): string {
  return `${songId}:${difficulty}`;
}

export function loadRecords(): Record<string, ChartRecord> {
  return read<Record<string, ChartRecord>>(RECORDS_KEY) ?? {};
}

export interface SaveOutcome {
  record: ChartRecord;
  /** The previous best score, if any. */
  previous: ChartRecord | null;
  newBest: boolean;
}

/** Stores a finished play (autoplay is never saved). */
export function saveResult(r: PlayResult): SaveOutcome {
  const all = loadRecords();
  const key = recordKey(r.songId, r.difficulty);
  const prev = all[key] ?? null;
  if (r.autoplay) return { record: prev ?? emptyRecord(), previous: prev, newBest: false };

  const better = !r.failed && (!prev || r.score > prev.score);
  const lampRank = (l: Lamp) => LAMP_ORDER.indexOf(l);
  const lamp = prev && lampRank(prev.lamp) > lampRank(r.lamp) ? prev.lamp : r.lamp;
  const record: ChartRecord = better
    ? {
        score: r.score,
        accuracy: r.accuracy,
        grade: r.grade,
        lamp,
        maxCombo: Math.max(r.maxCombo, prev?.maxCombo ?? 0),
        plays: (prev?.plays ?? 0) + 1,
        mods: r.mods,
        date: Date.now(),
      }
    : {
        ...(prev ?? emptyRecord()),
        lamp,
        maxCombo: Math.max(r.maxCombo, prev?.maxCombo ?? 0),
        plays: (prev?.plays ?? 0) + 1,
      };
  all[key] = record;
  write(RECORDS_KEY, all);
  return { record, previous: prev, newBest: better };
}

function emptyRecord(): ChartRecord {
  return { score: 0, accuracy: 0, grade: 'F', lamp: 'none', maxCombo: 0, plays: 0, mods: [], date: 0 };
}

export function resetRecords(): void {
  write(RECORDS_KEY, {});
}

export function loadAppState(defaultSong: string): AppState {
  const s = read<Partial<AppState>>(STATE_KEY) ?? {};
  return {
    songId: typeof s.songId === 'string' ? s.songId : defaultSong,
    difficulty: DIFFICULTIES.includes(s.difficulty as Difficulty) ? (s.difficulty as Difficulty) : 'Normal',
    mods: sanitizeMods(Array.isArray(s.mods) ? s.mods : []),
    tutorialDone: s.tutorialDone === true,
  };
}

export function saveAppState(s: AppState): void {
  write(STATE_KEY, s);
}
