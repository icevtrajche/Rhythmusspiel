/**
 * Builds charts from the composed music, so every arrow lands on something you
 * can hear: melody notes first, then kicks and snares, then bass, stabs and
 * arpeggios as the difficulty rises. Lanes follow the melody's contour (higher
 * pitch → further right), long melody notes become freeze arrows and big
 * accents become jumps.
 */
import { STEPS_PER_BAR } from '../music/composer';
import type { ComposedSection, ComposedSong, InstrumentId } from '../music/types';
import { analyzeChart } from './chartAnalysis';
import type { Chart, ChartNote, Difficulty, Lane } from './types';

interface Candidate {
  step: number;
  weight: number;
  /** Melodic pitch used for lane mapping, null for drum-only onsets. */
  pitch: number | null;
  pitchPrio: number;
  /** Length (steps) of the sustained note at this onset. */
  len: number;
  /** Melody (lead/bell) length; melody wins over pads for freeze arrows. */
  melodyLen: number;
  padLen: number;
  accent: boolean;
  kick: boolean;
  snare: boolean;
  section: ComposedSection;
  insts: Set<InstrumentId>;
}

const WEIGHTS: Partial<Record<InstrumentId, number>> = {
  lead: 3,
  bell: 2.6,
  kick: 2.2,
  snare: 1.6,
  clap: 1.6,
  crash: 1.5,
  impact: 1.5,
  stab: 1,
  piano: 1,
  pad: 0.8,
  bass: 0.7,
  arp: 0.6,
  openhat: 0.35,
  hat: 0.25,
};

/** Which instrument's pitch wins when several start on the same step. */
const PITCH_PRIORITY: Partial<Record<InstrumentId, number>> = {
  lead: 6,
  bell: 5,
  piano: 4,
  stab: 3,
  arp: 2,
  pad: 1.5,
  bass: 1,
};

/** Instruments whose note length can turn into a freeze arrow. */
const SUSTAINED: ReadonlySet<InstrumentId> = new Set(['lead', 'bell', 'pad', 'piano']);

interface DiffParams {
  /** Target notes per second at full energy. */
  nps: number;
  minGapMs: number;
  /** Finest step grid allowed (2 = eighths, 1 = sixteenths). */
  grid: number;
  holdMinSteps: number;
  /** Freeze arrows must also last at least this long. */
  holdMinMs: number;
  jumpChance: number;
  chordChance: number;
  jackMinMs: number;
  minScore: number;
  /** Whether other arrows may appear while a freeze arrow is held. */
  notesDuringHolds: boolean;
}

const PARAMS: Record<Difficulty, DiffParams> = {
  Easy: { nps: 1.6, minGapMs: 320, grid: 2, holdMinSteps: 8, holdMinMs: 700, jumpChance: 0, chordChance: 0, jackMinMs: 650, minScore: 1.5, notesDuringHolds: false },
  Normal: { nps: 3.1, minGapMs: 158, grid: 2, holdMinSteps: 6, holdMinMs: 600, jumpChance: 0.12, chordChance: 0, jackMinMs: 420, minScore: 1.1, notesDuringHolds: false },
  Hard: { nps: 5.3, minGapMs: 84, grid: 1, holdMinSteps: 4, holdMinMs: 500, jumpChance: 0.28, chordChance: 0, jackMinMs: 230, minScore: 0.75, notesDuringHolds: true },
  Expert: { nps: 8.2, minGapMs: 66, grid: 1, holdMinSteps: 4, holdMinMs: 500, jumpChance: 0.4, chordChance: 0.12, jackMinMs: 150, minScore: 0.45, notesDuringHolds: true },
};

function createRng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function sectionAt(song: ComposedSong, step: number): ComposedSection {
  for (const s of song.sections) if (step >= s.startStep && step < s.endStep) return s;
  return song.sections[song.sections.length - 1];
}

function buildCandidates(song: ComposedSong): Candidate[] {
  const byStep = new Map<number, Candidate>();
  for (const e of song.events) {
    if (!Number.isInteger(e.step)) continue; // 32nd-note rolls/arps are too fast to chart
    if (e.inst === 'riser' || e.inst === 'lead2') continue;
    let c = byStep.get(e.step);
    const section = sectionAt(song, e.step);
    if (!c) {
      c = {
        step: e.step,
        weight: 0,
        pitch: null,
        pitchPrio: -1,
        len: 0,
        melodyLen: 0,
        padLen: 0,
        accent: false,
        kick: false,
        snare: false,
        section,
        insts: new Set(),
      };
      byStep.set(e.step, c);
    }
    const prio = PITCH_PRIORITY[e.inst];
    if (prio !== undefined) {
      if (prio > c.pitchPrio) {
        c.pitchPrio = prio;
        c.pitch = e.midi;
      } else if (prio === c.pitchPrio && c.pitch !== null && e.midi > c.pitch) {
        c.pitch = e.midi;
      }
    }
    if (e.inst === 'lead' || e.inst === 'bell') c.melodyLen = Math.max(c.melodyLen, e.len);
    else if (SUSTAINED.has(e.inst)) c.padLen = Math.max(c.padLen, e.len);
    c.len = c.melodyLen > 0 ? c.melodyLen : c.padLen;
    if (e.inst === 'crash' || e.inst === 'impact') c.accent = true;
    if (e.inst === 'kick') c.kick = true;
    if (e.inst === 'snare' || e.inst === 'clap') c.snare = true;
    if (c.insts.has(e.inst)) continue;
    c.insts.add(e.inst);
    let w = WEIGHTS[e.inst] ?? 0;
    if (e.inst === 'snare' && section.kind === 'build') w = 0.7; // build-up rolls
    c.weight += w;
  }
  return [...byStep.values()].sort((a, b) => a.step - b.step);
}

function positionBonus(step: number): number {
  if (step % STEPS_PER_BAR === 0) return 0.6;
  if (step % 4 === 0) return 0.35;
  if (step % 2 === 0) return 0.1;
  return 0;
}

function score(c: Candidate, p: DiffParams): number {
  const holdBonus = !p.notesDuringHolds && c.len >= p.holdMinSteps ? 1.2 : 0;
  return (c.weight + positionBonus(c.step) + holdBonus) * (0.5 + 0.5 * c.section.energy);
}

export function generateChart(song: ComposedSong, difficulty: Difficulty): Chart {
  const stepMs = 60_000 / song.bpm / 4;
  const base = PARAMS[difficulty];
  const p: DiffParams = { ...base, holdMinSteps: Math.max(base.holdMinSteps, Math.ceil(base.holdMinMs / stepMs - 0.05)) };
  const rng = createRng(hashString(`${song.id}:${difficulty}`));
  const barSec = (stepMs * STEPS_PER_BAR) / 1000;
  const minGapSteps = p.minGapMs / stepMs;
  const candidates = buildCandidates(song).filter((c) => c.step % p.grid === 0 && score(c, p) >= p.minScore);

  // 1. Pick onsets bar by bar: the most important sounds first, within a note
  //    budget scaled by the section's energy.
  const chosen = new Set<number>();
  const chosenSorted: number[] = [];
  /** Step ranges reserved for freeze arrows on difficulties without notes during holds. */
  const blocked: [number, number][] = [];
  const totalBars = Math.ceil(song.totalSteps / STEPS_PER_BAR);
  let ci = 0;
  for (let bar = 0; bar < totalBars; bar++) {
    const b0 = bar * STEPS_PER_BAR;
    const b1 = b0 + STEPS_PER_BAR;
    const inBar: Candidate[] = [];
    while (ci < candidates.length && candidates[ci].step < b1) {
      if (candidates[ci].step >= b0) inBar.push(candidates[ci]);
      ci++;
    }
    if (inBar.length === 0) continue;
    const energy = sectionAt(song, b0).energy;
    const budget = Math.max(1, Math.round(p.nps * barSec * (0.3 + 0.7 * energy)));
    inBar.sort((a, b) => score(b, p) - score(a, p) || a.step - b.step);
    let taken = 0;
    for (const c of inBar) {
      if (taken >= budget) break;
      if (blocked.some(([a, b]) => c.step > a && c.step < b)) continue;
      // only check neighbours near this bar for speed
      const near = chosenSorted.filter((s) => s > c.step - 16 && s < c.step + 16);
      if (near.some((s) => Math.abs(s - c.step) < minGapSteps - 1e-6)) continue;
      if (!p.notesDuringHolds && c.len >= p.holdMinSteps) {
        // A freeze arrow needs its whole length (plus a step to breathe) free.
        if (near.some((s) => s > c.step && s <= c.step + c.len)) continue;
        blocked.push([c.step, c.step + c.len + 1]);
      }
      chosen.add(c.step);
      chosenSorted.push(c.step);
      taken++;
    }
  }
  const picks = candidates.filter((c) => chosen.has(c.step));

  // 2. Lanes, freeze arrows and jumps.
  const notes: ChartNote[] = [];
  const busyUntil = [-1, -1, -1, -1]; // step until which a freeze arrow occupies the lane
  let prevLane = 1;
  let prevPitch: number | null = null;
  let prevStep = -1e9;
  let drumToggle = 0;
  let holdEndStep = -1; // for difficulties without notes during holds

  const free = (lane: number, step: number) => busyUntil[lane] < step;
  const nearestFree = (lane: number, step: number, avoid: number): number => {
    const order = [lane, lane - 1, lane + 1, lane - 2, lane + 2, lane - 3, lane + 3];
    for (const l of order) if (l >= 0 && l <= 3 && free(l, step) && l !== avoid) return l;
    for (const l of order) if (l >= 0 && l <= 3 && free(l, step)) return l;
    return Math.max(0, Math.min(3, lane));
  };

  for (let i = 0; i < picks.length; i++) {
    const c = picks[i];
    if (!p.notesDuringHolds && c.step < holdEndStep) continue;
    const gapMs = (c.step - prevStep) * stepMs;

    let lane: number;
    if (c.pitch !== null && prevPitch !== null) {
      const d = c.pitch - prevPitch;
      if (d === 0) {
        lane = prevLane;
      } else {
        const mag = Math.abs(d) >= 5 ? 2 : 1;
        lane = prevLane + Math.sign(d) * mag;
        if (lane > 3 || lane < 0) lane = prevLane - Math.sign(d);
      }
    } else if (c.pitch !== null) {
      lane = Math.floor(((c.pitch % 12) / 12) * 4);
    } else {
      drumToggle++;
      if (c.kick && !c.snare) lane = drumToggle % 2 === 0 ? 0 : 1;
      else if (c.snare && !c.kick) lane = drumToggle % 2 === 0 ? 3 : 2;
      else lane = drumToggle % 2 === 0 ? 1 : 2;
    }
    lane = Math.max(0, Math.min(3, lane));

    // No fast jacks (same lane twice in a row).
    if (lane === prevLane && gapMs < p.jackMinMs) {
      const towardCenter = prevLane < 2 ? 1 : -1;
      lane = prevLane + (c.pitch !== null && prevPitch !== null && c.pitch < prevPitch ? -1 : towardCenter);
      lane = Math.max(0, Math.min(3, lane));
    }
    if (!free(lane, c.step)) lane = nearestFree(lane, c.step, prevLane);

    // Freeze arrow?
    let holdSteps = 0;
    if (c.len >= p.holdMinSteps) {
      const next = picks[i + 1];
      let limit = c.len - 0.5;
      if (!p.notesDuringHolds && next) limit = Math.min(limit, next.step - c.step - 1);
      if (limit >= p.holdMinSteps - 1) holdSteps = limit;
    }

    const lanes: number[] = [lane];

    // Jumps / chords.
    const drop = c.section.energy >= 0.8;
    const holdActive = busyUntil.some((b) => b >= c.step);
    const roomBefore = (c.step - prevStep) >= (difficulty === 'Expert' ? 1 : 2);
    let jump = false;
    if (roomBefore && !(holdActive && !p.notesDuringHolds)) {
      if (c.accent) jump = true;
      else if (drop && c.kick && c.step % STEPS_PER_BAR === 0 && rng() < p.jumpChance * 2) jump = true;
      else if (drop && c.kick && c.pitch !== null && rng() < p.jumpChance) jump = true;
    }
    if (jump) {
      const want = difficulty === 'Expert' && (c.accent || c.step % STEPS_PER_BAR === 0) && rng() < p.chordChance * 3 ? 3 : 2;
      const pool = (lane < 2 ? [3, 2, 0, 1] : [0, 1, 3, 2]).filter((l) => l !== lane && free(l, c.step));
      if (pool.length >= 2 && rng() < 0.5) [pool[0], pool[1]] = [pool[1], pool[0]];
      for (const l of pool) {
        if (lanes.length >= want) break;
        if (l === prevLane && gapMs < p.jackMinMs) continue;
        lanes.push(l);
      }
    }

    const timeMs = Math.round(c.step * stepMs * 10) / 10;
    for (const l of lanes) {
      const isMain = l === lane;
      const hold = isMain ? holdSteps : 0;
      notes.push({
        timeMs,
        lane: l as Lane,
        holdMs: hold > 0 ? Math.round(hold * stepMs) : 0,
        beat: c.step / 4,
      });
      busyUntil[l] = c.step + (hold > 0 ? hold + 0.5 : 0);
    }
    if (holdSteps > 0) holdEndStep = Math.max(holdEndStep, c.step + holdSteps + 1);

    prevLane = lane;
    if (c.pitch !== null) prevPitch = c.pitch;
    prevStep = c.step;
  }

  notes.sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane);
  const songLengthMs = song.totalSteps * stepMs;
  const { level, radar } = analyzeChart(notes, song.bpm, difficulty);
  return { songId: song.id, difficulty, bpm: song.bpm, notes, level, radar, songLengthMs };
}
