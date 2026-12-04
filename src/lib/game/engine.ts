/**
 * Judgement engine: timing windows, freeze arrows, combo multipliers, life
 * gauge, fail conditions, autoplay and hit-error tracking. Time is always the
 * real (rate-adjusted) song time in ms.
 */
import type { PlayConfig } from './mods';
import {
  ACCURACY_WEIGHT,
  BASE_POINTS,
  HOLD_POINTS,
  LIFE,
  gradeFor,
  hitStats,
  lampFor,
  multiplierFor,
} from './scoring';
import type { ChartNote, Grade, HitRecord, JudgementName, Lamp, Lane } from './types';

export type EngineEvent =
  | { type: 'hit'; lane: Lane; judgement: JudgementName; offset: number; time: number }
  | { type: 'miss'; lane: Lane; time: number }
  | { type: 'holdOk'; lane: Lane; time: number }
  | { type: 'holdNg'; lane: Lane; time: number }
  | { type: 'multiplier'; mult: number; time: number }
  | { type: 'fail'; time: number }
  | { type: 'finish'; time: number };

export type HoldState = 'none' | 'pending' | 'ok' | 'ng';

export interface NoteState {
  note: ChartNote;
  judgement: JudgementName | null;
  /** When the head was hit (ms), for hit animations. */
  hitTime: number | null;
  holding: boolean;
  /** Set while the key is up during a freeze arrow (grace period). */
  releasedAt: number | null;
  hold: HoldState;
}

/** Time allowed to re-press after letting go of a freeze arrow. */
export const HOLD_GRACE_MS = 160;
/** Letting go this close to the end of a freeze arrow still counts. */
const HOLD_EARLY_RELEASE_MS = 90;

export class GameEngine {
  readonly notes: NoteState[];
  readonly pressed = [false, false, false, false];
  /** Autoplay "presses" for receptor animations. */
  readonly autoPressedUntil = [-Infinity, -Infinity, -Infinity, -Infinity];

  score = 0;
  combo = 0;
  maxCombo = 0;
  life = LIFE.start;
  failed = false;
  finished = false;
  failTime = 0;
  holdsOk = 0;
  holdsNg = 0;
  readonly counts: Record<JudgementName, number> = { marvelous: 0, perfect: 0, great: 0, good: 0, miss: 0 };
  readonly hits: HitRecord[] = [];
  readonly lifeHistory: [number, number][] = [[0, LIFE.start]];

  private readonly cfg: PlayConfig;
  private readonly emit: (e: EngineEvent) => void;
  private readonly lanes: NoteState[][] = [[], [], [], []];
  private readonly next = [0, 0, 0, 0];
  private readonly holdingNote: (NoteState | null)[] = [null, null, null, null];
  private unresolved = 0;
  private accEarned = 0;
  private accPossible = 0;
  private offsetSum = 0;
  private offsetSqSum = 0;
  private offsetCount = 0;
  private lastLifeSample = 0;

  constructor(notes: readonly ChartNote[], cfg: PlayConfig, emit: (e: EngineEvent) => void) {
    this.cfg = cfg;
    this.emit = emit;
    this.notes = [...notes]
      .sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane)
      .map((note) => ({
        note,
        judgement: null,
        hitTime: null,
        holding: false,
        releasedAt: null,
        hold: note.holdMs > 0 ? 'pending' : 'none',
      }));
    for (const ns of this.notes) {
      this.lanes[ns.note.lane].push(ns);
      this.unresolved += ns.note.holdMs > 0 ? 2 : 1;
    }
    if (this.unresolved === 0) this.finished = true;
  }

  get accuracy(): number {
    return this.accPossible === 0 ? 100 : (this.accEarned / this.accPossible) * 100;
  }

  get multiplier(): number {
    return multiplierFor(this.combo);
  }

  /** Live unstable rate (10 × std-dev of hit errors). */
  get unstableRate(): number {
    if (this.offsetCount < 2) return 0;
    const mean = this.offsetSum / this.offsetCount;
    const v = Math.max(0, this.offsetSqSum / this.offsetCount - mean * mean);
    return Math.sqrt(v) * 10;
  }

  get meanOffset(): number {
    return this.offsetCount ? this.offsetSum / this.offsetCount : 0;
  }

  /** Total judgements (heads + freeze tails). */
  get totalJudgements(): number {
    return this.notes.length + this.notes.filter((n) => n.note.holdMs > 0).length;
  }

  isHolding(lane: number): boolean {
    const h = this.holdingNote[lane];
    return !!h && h.releasedAt === null;
  }

  press(lane: Lane, t: number): void {
    if (this.failed || this.finished || this.pressed[lane]) return;
    this.pressed[lane] = true;

    const held = this.holdingNote[lane];
    if (held && held.releasedAt !== null) {
      held.releasedAt = null; // caught it again within the grace period
      return;
    }

    const list = this.lanes[lane];
    let i = this.next[lane];
    while (i < list.length && list[i].judgement !== null) i++;
    this.next[lane] = i;
    if (i >= list.length) return;
    const ns = list[i];
    const offset = t - ns.note.timeMs;
    const w = this.cfg.windows;
    if (offset < -w.good || offset > w.good) return; // ghost tap, no penalty
    const abs = Math.abs(offset);
    const j: JudgementName =
      abs <= w.marvelous ? 'marvelous' : abs <= w.perfect ? 'perfect' : abs <= w.great ? 'great' : 'good';
    this.hitHead(ns, j, offset, t);
  }

  release(lane: Lane, t: number): void {
    if (!this.pressed[lane]) return;
    this.pressed[lane] = false;
    if (this.failed || this.finished) return;
    const h = this.holdingNote[lane];
    if (!h) return;
    const end = h.note.timeMs + h.note.holdMs;
    if (t >= end - HOLD_EARLY_RELEASE_MS) this.completeHold(h, lane, t);
    else h.releasedAt = t;
  }

  update(t: number): void {
    if (this.failed || this.finished) return;
    if (this.cfg.autoplay) this.autoplay(t);
    const w = this.cfg.windows;

    for (let l = 0; l < 4; l++) {
      const lane = l as Lane;
      const h = this.holdingNote[lane];
      if (h) {
        const end = h.note.timeMs + h.note.holdMs;
        if (h.releasedAt !== null && t - h.releasedAt > HOLD_GRACE_MS) {
          this.dropHold(h, lane, h.releasedAt + HOLD_GRACE_MS);
        } else if (t >= end) {
          this.completeHold(h, lane, end);
        }
        if (this.failed) return;
      }

      const list = this.lanes[lane];
      let i = this.next[lane];
      while (i < list.length) {
        const ns = list[i];
        if (ns.judgement !== null) {
          i++;
          continue;
        }
        if (t - ns.note.timeMs > w.good) {
          this.missHead(ns, lane, ns.note.timeMs + w.good);
          if (this.failed) return;
          i++;
          continue;
        }
        break;
      }
      this.next[lane] = i;
    }

    if (t - this.lastLifeSample >= 250) {
      this.lifeHistory.push([t, this.life]);
      this.lastLifeSample = t;
    }
    if (this.unresolved <= 0 && !this.finished) {
      this.finished = true;
      this.lifeHistory.push([t, this.life]);
      this.emit({ type: 'finish', time: t });
    }
  }

  get grade(): Grade {
    return gradeFor(this.accuracy, this.failed);
  }

  get lamp(): Lamp {
    return lampFor(this.counts, this.holdsNg, this.failed);
  }

  stats() {
    return hitStats(this.hits, this.cfg.windows.marvelous);
  }

  // ------------------------------------------------------------ internals --

  private autoplay(t: number): void {
    for (let l = 0; l < 4; l++) {
      const lane = l as Lane;
      const list = this.lanes[lane];
      let i = this.next[lane];
      while (i < list.length && list[i].note.timeMs <= t) {
        const ns = list[i];
        if (ns.judgement === null) {
          this.pressed[lane] = false;
          this.press(lane, ns.note.timeMs);
          this.autoPressedUntil[lane] = ns.note.timeMs + Math.max(ns.note.holdMs, 80);
          if (ns.note.holdMs === 0) this.release(lane, ns.note.timeMs);
        }
        i++;
      }
      if (this.pressed[lane] && !this.holdingNote[lane]) this.pressed[lane] = false;
    }
  }

  private addCombo(t: number): number {
    const before = multiplierFor(this.combo);
    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    const after = multiplierFor(this.combo);
    if (after > before) this.emit({ type: 'multiplier', mult: after, time: t });
    return after;
  }

  private addAccuracy(weight: number): void {
    this.accEarned += weight;
    this.accPossible += 1;
  }

  private changeLife(delta: number, t: number): void {
    this.life = Math.max(0, Math.min(1, this.life + delta));
    if (this.life <= 0 && !this.cfg.noFail) this.fail(t);
  }

  private hitHead(ns: NoteState, j: JudgementName, offset: number, t: number): void {
    ns.judgement = j;
    ns.hitTime = t;
    this.unresolved--;
    const mult = this.addCombo(t);
    this.score += Math.round(BASE_POINTS[j] * mult * this.cfg.scoreMultiplier);
    this.counts[j]++;
    this.addAccuracy(ACCURACY_WEIGHT[j]);
    this.hits.push({ t: ns.note.timeMs, offset, judgement: j });
    this.offsetSum += offset;
    this.offsetSqSum += offset * offset;
    this.offsetCount++;
    this.emit({ type: 'hit', lane: ns.note.lane, judgement: j, offset, time: t });
    if (ns.note.holdMs > 0) {
      ns.holding = true;
      this.holdingNote[ns.note.lane] = ns;
    }
    this.changeLife(LIFE.gain[j], t);
    if (this.cfg.perfectOnly && (j === 'great' || j === 'good')) this.fail(t);
  }

  private missHead(ns: NoteState, lane: Lane, t: number): void {
    ns.judgement = 'miss';
    this.unresolved--;
    this.combo = 0;
    this.counts.miss++;
    this.addAccuracy(0);
    this.hits.push({ t: ns.note.timeMs, offset: 0, judgement: 'miss' });
    this.emit({ type: 'miss', lane, time: t });
    if (ns.note.holdMs > 0) {
      // A missed freeze head also loses its tail.
      ns.hold = 'ng';
      this.holdsNg++;
      this.unresolved--;
      this.addAccuracy(0);
    }
    this.changeLife(LIFE.gain.miss * this.cfg.drain, t);
    if (!this.failed && (this.cfg.suddenDeath || this.cfg.perfectOnly)) this.fail(t);
  }

  private completeHold(h: NoteState, lane: Lane, t: number): void {
    h.holding = false;
    h.releasedAt = null;
    h.hold = 'ok';
    this.holdingNote[lane] = null;
    this.unresolved--;
    this.holdsOk++;
    const mult = this.addCombo(t);
    this.score += Math.round(HOLD_POINTS * mult * this.cfg.scoreMultiplier);
    this.addAccuracy(1);
    this.emit({ type: 'holdOk', lane, time: t });
    this.changeLife(LIFE.holdOk, t);
  }

  private dropHold(h: NoteState, lane: Lane, t: number): void {
    h.holding = false;
    h.hold = 'ng';
    this.holdingNote[lane] = null;
    this.unresolved--;
    this.holdsNg++;
    this.combo = 0;
    this.addAccuracy(0);
    this.emit({ type: 'holdNg', lane, time: t });
    this.changeLife(LIFE.holdNg * this.cfg.drain, t);
    if (!this.failed && (this.cfg.suddenDeath || this.cfg.perfectOnly)) this.fail(t);
  }

  private fail(t: number): void {
    if (this.failed) return;
    this.failed = true;
    this.failTime = t;
    this.lifeHistory.push([t, this.life]);
    this.emit({ type: 'fail', time: t });
  }
}
