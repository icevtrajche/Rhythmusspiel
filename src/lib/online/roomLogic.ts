/**
 * Pure helpers for online rooms (no networking), so they can be unit tested.
 */
import type { Difficulty, Grade, Lamp, ModId } from '../game/types';

export interface RoomSettings {
  songId: string;
  difficulty: Difficulty;
  mods: ModId[];
}

export type MemberStatus = 'lobby' | 'loading' | 'playing' | 'results';

/** What every member publishes about themselves via presence. */
export interface MemberMeta {
  id: string;
  name: string;
  avatar: string;
  joinedAt: number;
  ready: boolean;
  status: MemberStatus;
  /** Last round whose song finished loading on this member's device. */
  loadedRound: number;
  /** Only the host publishes these. */
  settings?: RoomSettings;
  round?: number;
}

export interface LiveStat {
  id: string;
  score: number;
  combo: number;
  accuracy: number;
  life: number;
  failed: boolean;
  /** 0..1 through the song. */
  progress: number;
}

export interface FinalStat extends LiveStat {
  maxCombo: number;
  grade: Grade;
  lamp: Lamp;
  unstableRate: number;
}

export interface Standing {
  id: string;
  name: string;
  avatar: string;
  score: number;
  accuracy: number;
  combo: number;
  failed: boolean;
  progress: number;
  final: FinalStat | null;
  left: boolean;
  place: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeRoomCode(rand: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 5; i++) code += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return code;
}

export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 5) return null;
  for (const c of code) if (!CODE_ALPHABET.includes(c)) return null;
  return code;
}

/** The longest-standing member is host; ties break on id so everyone agrees. */
export function hostOf(members: readonly MemberMeta[]): MemberMeta | null {
  let best: MemberMeta | null = null;
  for (const m of members) {
    if (!best || m.joinedAt < best.joinedAt || (m.joinedAt === best.joinedAt && m.id < best.id)) best = m;
  }
  return best;
}

/** Collapses presence state (one entry per tab) to one member per user id. */
export function dedupeMembers(entries: readonly MemberMeta[]): MemberMeta[] {
  const byId = new Map<string, MemberMeta>();
  for (const m of entries) {
    const prev = byId.get(m.id);
    if (!prev || m.joinedAt < prev.joinedAt) byId.set(m.id, m);
  }
  return [...byId.values()].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1));
}

/**
 * Everyone who was in the room when the round started (and is still here)
 * has finished loading its song.
 */
export function everyoneLoaded(members: readonly MemberMeta[], roster: ReadonlySet<string>, round: number): boolean {
  // Skip anyone who already gave up (back in the lobby, or on a results screen).
  const players = members.filter((m) => roster.has(m.id) && !(m.status === 'results' || (m.status === 'lobby' && !m.ready)));
  return players.every((m) => m.loadedRound >= round);
}

export function standings(
  members: readonly MemberMeta[],
  live: ReadonlyMap<string, LiveStat>,
  finals: ReadonlyMap<string, FinalStat>,
  known: ReadonlyMap<string, { name: string; avatar: string }>,
): Standing[] {
  const ids = new Set<string>([...live.keys(), ...finals.keys()]);
  const present = new Set(members.map((m) => m.id));
  const rows: Standing[] = [...ids].map((id) => {
    const f = finals.get(id) ?? null;
    const l = live.get(id);
    const info = members.find((m) => m.id === id) ?? known.get(id) ?? { name: 'Player', avatar: '' };
    const s = f ?? l!;
    return {
      id,
      name: info.name,
      avatar: info.avatar,
      score: s.score,
      accuracy: s.accuracy,
      combo: s.combo,
      failed: s.failed,
      progress: f ? 1 : s.progress,
      final: f,
      left: !present.has(id) && !f,
      place: 0,
    };
  });
  // Survivors rank above failed players, then by score.
  rows.sort((a, b) => Number(a.failed) - Number(b.failed) || b.score - a.score || b.accuracy - a.accuracy);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.place = prev && prev.score === r.score && prev.failed === r.failed ? prev.place : i + 1;
  });
  return rows;
}
