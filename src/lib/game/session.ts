/**
 * One play of one chart: wires the audio clock, keyboard/touch input, the
 * judgement engine and the renderer together, and reports a PlayResult when
 * the stage is cleared or failed.
 */
import { audio } from '../audio';
import type { MusicHandle } from '../audio';
import { laneForCode } from '../settings';
import type { Settings } from '../settings';
import { GameEngine } from './engine';
import type { EngineEvent } from './engine';
import { prepareNotes } from './mods';
import type { PlayConfig } from './mods';
import { GameRenderer } from './renderer';
import type { RendererSong } from './renderer';
import type { Chart, Difficulty, Lane, PlayResult } from './types';

/**
 * Maps performance.now() to song time. Follows the audio clock but smooths its
 * jitter, and freezes while paused.
 */
export class SongClock {
  private offset = 0;
  private ready = false;
  private frozen: number | null = null;

  sync(perf: number, audioSongMs: number): void {
    if (this.frozen !== null) return;
    const raw = perf - audioSongMs;
    if (!this.ready || Math.abs(raw - this.offset) > 25) {
      this.offset = raw;
      this.ready = true;
    } else {
      this.offset += (raw - this.offset) * 0.06;
    }
  }

  at(perf: number): number {
    return this.frozen ?? perf - this.offset;
  }

  freeze(perf: number): void {
    this.frozen = this.at(perf);
  }

  unfreeze(): void {
    this.frozen = null;
    this.ready = false;
  }
}

export interface SessionOptions {
  canvas: HTMLCanvasElement;
  chart: Chart;
  song: RendererSong & { id: string; bpm: number };
  difficulty: Difficulty;
  buffer: AudioBuffer;
  play: PlayConfig;
  settings: Settings;
  /** Silence before the music starts, ms. */
  leadInMs?: number;
  /** Loop region (seconds) for backing tracks. */
  loop?: { start: number; end: number };
  minimal?: boolean;
  /** Seed for the Random mod. */
  seed?: number;
  /** Start part-way into the song (real-time ms); earlier notes are skipped. */
  startAtMs?: number;
  onEvent?: (e: EngineEvent) => void;
  /** Called once, after the clear / fail animation. */
  onComplete: (result: PlayResult) => void;
  onPauseRequest?: () => void;
}

export class GameSession {
  readonly engine: GameEngine;
  private readonly o: SessionOptions;
  private readonly renderer: GameRenderer;
  private readonly clock = new SongClock();
  private music: MusicHandle | null = null;
  private startCtx = 0;
  private raf = 0;
  private paused = false;
  private over = false;
  private completed = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private readonly laneCodes: Set<string>[] = [new Set(), new Set(), new Set(), new Set()];
  private readonly pointerLanes = new Map<number, Lane>();
  private resizeObserver: ResizeObserver | null = null;

  constructor(o: SessionOptions) {
    this.o = o;
    const startAt = o.startAtMs ?? 0;
    const notes = prepareNotes(o.chart.notes, o.play.mods, o.play.rate, o.seed ?? Date.now()).filter(
      (n) => n.timeMs >= startAt,
    );
    this.engine = new GameEngine(notes, o.play, (e) => this.onEngineEvent(e));
    this.renderer = new GameRenderer({
      canvas: o.canvas,
      engine: this.engine,
      song: o.song,
      difficulty: o.difficulty,
      level: o.chart.level,
      play: o.play,
      settings: o.settings,
      lengthMs: o.chart.songLengthMs / o.play.rate,
      beatMs: 60_000 / o.song.bpm / o.play.rate,
      minimal: o.minimal,
    });
  }

  start(): void {
    const ctx = audio.context;
    if (!ctx) throw new Error('Audio is not unlocked');
    const leadIn = (this.o.leadInMs ?? 2400) / 1000;
    const startAt = (this.o.startAtMs ?? 0) / 1000;
    const when = ctx.currentTime + leadIn;
    this.startCtx = when - startAt;
    this.music = audio.playMusic(this.o.buffer, {
      when,
      offset: startAt * this.o.play.playbackRate,
      playbackRate: this.o.play.playbackRate,
      loop: this.o.loop,
    });
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('blur', this.onBlur);
    this.o.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.o.canvas.addEventListener('pointerup', this.onPointerUp);
    this.o.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.resizeObserver = new ResizeObserver(() => this.renderer.resize());
    this.resizeObserver.observe(this.o.canvas);
    this.raf = requestAnimationFrame(this.frame);
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isOver(): boolean {
    return this.over;
  }

  /** Freezes the song (the audio context is suspended). */
  pause(): void {
    if (this.paused || this.over) return;
    const perf = performance.now();
    const t = this.clock.at(perf);
    this.clock.freeze(perf);
    this.paused = true;
    for (let lane = 0; lane < 4; lane++) {
      if (this.laneCodes[lane].size > 0) {
        this.laneCodes[lane].clear();
        if (!this.o.play.autoplay) this.engine.release(lane as Lane, t);
      }
    }
    this.pointerLanes.clear();
    void audio.suspend();
  }

  async resume(): Promise<void> {
    if (!this.paused) return;
    await audio.resume();
    this.clock.unfreeze();
    this.paused = false;
  }

  /** Hands the music over (e.g. so the results screen can fade it out). */
  takeMusic(): MusicHandle | null {
    const m = this.music;
    this.music = null;
    return m;
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onBlur);
    this.o.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.o.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.o.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.resizeObserver?.disconnect();
    this.music?.stop(0.15);
    this.music = null;
    if (this.paused) void audio.resume();
  }

  // --------------------------------------------------------------- input --

  private audioSongMs(perf: number): number {
    return (audio.ctxTimeAt(perf) - this.startCtx) * 1000 - this.o.settings.offsetMs;
  }

  private timeOf(stamp: number): number {
    const now = performance.now();
    const perf = stamp > 0 && Math.abs(stamp - now) < 2000 ? stamp : now;
    return this.clock.at(perf);
  }

  private down(lane: Lane, id: string, stamp: number): void {
    const codes = this.laneCodes[lane];
    const first = codes.size === 0;
    codes.add(id);
    if (!first || this.paused || this.over) return;
    if (this.o.settings.hitSounds) audio.playSfx('hit', 0.55);
    if (!this.o.play.autoplay) this.engine.press(lane, this.timeOf(stamp));
  }

  private up(lane: Lane, id: string, stamp: number): void {
    const codes = this.laneCodes[lane];
    if (!codes.delete(id) || codes.size > 0) return;
    if (this.paused || this.over || this.o.play.autoplay) return;
    this.engine.release(lane, this.timeOf(stamp));
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!this.over) this.o.onPauseRequest?.();
      return;
    }
    const lane = laneForCode(this.o.settings, e.code);
    if (lane === null) return;
    e.preventDefault();
    if (e.repeat) return;
    this.down(lane, e.code, e.timeStamp);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const lane = laneForCode(this.o.settings, e.code);
    if (lane === null) return;
    e.preventDefault();
    this.up(lane, e.code, e.timeStamp);
  };

  private readonly onBlur = (): void => {
    if (!this.over && !this.paused) this.o.onPauseRequest?.();
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    const rect = this.o.canvas.getBoundingClientRect();
    const lane = this.renderer.laneAt(e.clientX - rect.left);
    if (lane === null) return;
    e.preventDefault();
    this.o.canvas.setPointerCapture?.(e.pointerId);
    this.pointerLanes.set(e.pointerId, lane);
    this.down(lane, `p${e.pointerId}`, e.timeStamp);
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const lane = this.pointerLanes.get(e.pointerId);
    if (lane === undefined) return;
    this.pointerLanes.delete(e.pointerId);
    this.up(lane, `p${e.pointerId}`, e.timeStamp);
  };

  // ---------------------------------------------------------------- loop --

  private readonly frame = (perf: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (!this.paused) this.clock.sync(perf, this.audioSongMs(perf));
    const t = this.clock.at(perf);
    if (!this.paused && !this.over) this.engine.update(t);
    const pressed = [0, 1, 2, 3].map(
      (l) => this.laneCodes[l].size > 0 || this.engine.autoPressedUntil[l] > t || this.engine.isHolding(l),
    );
    this.renderer.render(t, perf, pressed);
  };

  private onEngineEvent(e: EngineEvent): void {
    const perf = performance.now();
    this.renderer.onEngineEvent(e, perf);
    switch (e.type) {
      case 'hit':
        if (this.o.play.autoplay && this.o.settings.hitSounds) audio.playSfx('hit', 0.45);
        break;
      case 'multiplier':
        audio.playSfx('multiplier', 0.45);
        break;
      case 'fail':
        this.over = true;
        this.music?.slowDown(1.8);
        audio.playSfx('fail', 0.8);
        this.later(() => this.complete(), 2600);
        break;
      case 'finish':
        this.over = true;
        this.later(() => {
          this.renderer.showClear(this.engine.lamp, performance.now());
          audio.playSfx('clear', 0.6);
        }, 500);
        this.later(() => this.complete(), 3400);
        break;
    }
    this.o.onEvent?.(e);
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private complete(): void {
    if (this.completed) return;
    this.completed = true;
    const eng = this.engine;
    const s = eng.stats();
    const o = this.o;
    o.onComplete({
      songId: o.song.id,
      difficulty: o.difficulty,
      level: o.chart.level,
      mods: [...o.play.mods],
      rate: o.play.rate,
      score: eng.score,
      maxCombo: eng.maxCombo,
      accuracy: eng.accuracy,
      counts: { ...eng.counts },
      holdsOk: eng.holdsOk,
      holdsNg: eng.holdsNg,
      totalNotes: eng.notes.length,
      failed: eng.failed,
      autoplay: o.play.autoplay,
      grade: eng.grade,
      lamp: eng.lamp,
      unstableRate: s.unstableRate,
      meanOffset: s.meanOffset,
      early: s.early,
      late: s.late,
      hits: eng.hits.slice(),
      life: eng.lifeHistory.slice(),
      lengthMs: o.chart.songLengthMs / o.play.rate,
    });
  }
}
