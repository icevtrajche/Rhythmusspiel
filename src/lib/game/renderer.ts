/**
 * Canvas renderer for the gameplay screen: DDR-style playfield, notes, freeze
 * arrows, hit explosions, judgements, combo + multiplier, life gauge, score,
 * accuracy and an osu!-style unstable-rate bar.
 */
import type { JacketPattern } from '../music/types';
import type { Settings } from '../settings';
import { StageBackground } from './background';
import type { EngineEvent, GameEngine, NoteState } from './engine';
import { modInfo } from './mods';
import type { PlayConfig } from './mods';
import { multiplierProgress } from './scoring';
import {
  DIFFICULTY_COLORS,
  FONT_DISPLAY,
  FONT_MONO,
  FONT_UI,
  JUDGE_COLORS,
  JUDGE_LABEL,
  LANE_COLORS,
  LANE_ROTATION,
  QUANT_COLORS,
  SPRITE_PAD,
  glowSprite,
  greySprite,
  noteSprite,
  quantIndex,
  receptorSprite,
  rgba,
  shade,
} from './skin';
import type { Sprite } from './skin';
import type { Difficulty, JudgementName, Lamp, Lane } from './types';

const MULT_COLORS = ['#cbd5e1', '#cbd5e1', '#38bdf8', '#4ade80', '#fbbf24'];
const FREEZE = ['#5dffa0', '#14b85c'];
const HIT_FX_MS = 240;
const JUDGE_MS = 650;
const UR_TICK_MS = 6000;

export interface RendererSong {
  title: string;
  artist: string;
  colors: [string, string, string];
  pattern: JacketPattern;
}

export interface RendererOptions {
  canvas: HTMLCanvasElement;
  engine: GameEngine;
  song: RendererSong;
  difficulty: Difficulty;
  level: number;
  play: PlayConfig;
  settings: Settings;
  /** Real-time song length (ms) for the progress bar. */
  lengthMs: number;
  /** Real-time ms per beat. */
  beatMs: number;
  /** Tutorial mode: no song info, score or life gauge. */
  minimal?: boolean;
}

interface HitFx {
  lane: number;
  start: number;
  judgement: JudgementName;
}

interface TextFx {
  lane: number;
  start: number;
  text: string;
  color: string;
}

interface UrTick {
  offset: number;
  judgement: JudgementName;
  at: number;
}

export class GameRenderer {
  private readonly o: RendererOptions;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bg: StageBackground;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private laneW = 0;
  private fieldX = 0;
  private fieldW = 0;
  private noteSize = 0;
  private receptorY = 0;
  /** -1: notes move down to the receptors; +1: up (Reverse). */
  private dir = -1;
  private travelPx = 0;
  private pxPerMs = 0;

  private notes: Sprite[][] = [];
  private greyNotes: Sprite[][] = [];
  private receptors: Sprite[] = [];
  private receptorFlash: Sprite[] = [];
  private receptorPressed: Sprite[] = [];
  private glows: Record<JudgementName, Sprite> | null = null;
  private holdGlow: Sprite | null = null;

  private hitFx: HitFx[] = [];
  private textFx: TextFx[] = [];
  private judge: { j: JudgementName; offset: number; start: number } | null = null;
  private comboPopAt = -1e9;
  private multPopup: { mult: number; start: number } | null = null;
  private banner: { lamp: Lamp; start: number } | null = null;
  private failAt: number | null = null;
  private urTicks: UrTick[] = [];
  private meanEma: number | null = null;
  private displayScore = 0;
  private scanStart = 0;
  private startedAt = performance.now();

  constructor(o: RendererOptions) {
    this.o = o;
    const ctx = o.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.bg = new StageBackground(o.song.colors, o.song.pattern);
    this.resize();
  }

  // -------------------------------------------------------------- layout --

  resize(): void {
    const c = this.o.canvas;
    const rect = c.getBoundingClientRect();
    this.w = Math.max(1, rect.width);
    this.h = Math.max(1, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(this.w * this.dpr);
    c.height = Math.round(this.h * this.dpr);

    this.laneW = Math.max(52, Math.min(110, Math.min(this.w * 0.2, this.h * 0.115)));
    this.fieldW = this.laneW * 4;
    this.fieldX = (this.w - this.fieldW) / 2;
    this.noteSize = this.laneW * 0.86;
    const reverse = this.o.play.reverse;
    this.dir = reverse ? 1 : -1;
    if (reverse) {
      this.receptorY = Math.max(70 + this.noteSize * 0.6, this.h * 0.17);
      this.travelPx = this.h - this.receptorY + this.noteSize;
    } else {
      this.receptorY = this.h - Math.max(118, this.h * 0.17);
      this.travelPx = this.receptorY + this.noteSize;
    }
    const travelMs = 2500 / this.o.settings.scrollSpeed;
    this.pxPerMs = this.travelPx / travelMs;
    this.buildSprites();
  }

  private buildSprites(): void {
    const size = this.noteSize;
    const dpr = this.dpr;
    const palette = this.o.settings.noteColors === 'lane' ? LANE_COLORS : QUANT_COLORS;
    this.notes = palette.map((col) => LANE_ROTATION.map((rot) => noteSprite(size, dpr, col, rot)));
    this.greyNotes = this.notes.map((row) => row.map((s) => greySprite(s)));
    this.receptors = LANE_ROTATION.map((rot) => receptorSprite(size, dpr, rot, 'idle'));
    this.receptorFlash = LANE_ROTATION.map((rot) => receptorSprite(size, dpr, rot, 'flash'));
    this.receptorPressed = LANE_ROTATION.map((rot, i) =>
      receptorSprite(size, dpr, rot, 'pressed', this.o.settings.noteColors === 'lane' ? LANE_COLORS[i] : '#7df9ff'),
    );
    const g = (j: JudgementName) => glowSprite(size, dpr, JUDGE_COLORS[j][1]);
    this.glows = { marvelous: g('marvelous'), perfect: g('perfect'), great: g('great'), good: g('good'), miss: g('miss') };
    this.holdGlow = glowSprite(size, dpr, FREEZE[0]);
  }

  /** Lane under an x coordinate (CSS px), for touch input. */
  laneAt(x: number): Lane | null {
    const l = Math.floor((x - this.fieldX) / this.laneW);
    if (l >= 0 && l < 4) return l as Lane;
    if (x >= this.fieldX - this.laneW * 0.5 && x < this.fieldX) return 0;
    if (x >= this.fieldX + this.fieldW && x < this.fieldX + this.fieldW + this.laneW * 0.5) return 3;
    return null;
  }

  private laneX(lane: number): number {
    return this.fieldX + this.laneW * (lane + 0.5);
  }

  private yAt(noteMs: number, t: number): number {
    return this.receptorY + this.dir * (noteMs - t) * this.pxPerMs;
  }

  private drawSprite(s: Sprite, x: number, y: number, scale = 1, alpha = 1): void {
    const size = this.noteSize * SPRITE_PAD * scale;
    if (alpha <= 0) return;
    const ctx = this.ctx;
    if (alpha < 1) ctx.globalAlpha = alpha;
    ctx.drawImage(s, x - size / 2, y - size / 2, size, size);
    if (alpha < 1) ctx.globalAlpha = 1;
  }

  // -------------------------------------------------------------- events --

  onEngineEvent(e: EngineEvent, perf: number): void {
    switch (e.type) {
      case 'hit':
        this.hitFx.push({ lane: e.lane, start: perf, judgement: e.judgement });
        this.judge = { j: e.judgement, offset: e.offset, start: perf };
        this.comboPopAt = perf;
        this.urTicks.push({ offset: e.offset, judgement: e.judgement, at: perf });
        if (this.urTicks.length > 80) this.urTicks.shift();
        this.meanEma = this.meanEma === null ? e.offset : this.meanEma + (e.offset - this.meanEma) * 0.12;
        break;
      case 'miss':
        this.judge = { j: 'miss', offset: 0, start: perf };
        break;
      case 'holdOk':
        this.textFx.push({ lane: e.lane, start: perf, text: 'OK!', color: '#7dffb2' });
        this.hitFx.push({ lane: e.lane, start: perf, judgement: 'great' });
        this.comboPopAt = perf;
        break;
      case 'holdNg':
        this.textFx.push({ lane: e.lane, start: perf, text: 'NG', color: '#ff5a6e' });
        break;
      case 'multiplier':
        this.multPopup = { mult: e.mult, start: perf };
        break;
      case 'fail':
        this.failAt = perf;
        break;
      case 'finish':
        break;
    }
  }

  showClear(lamp: Lamp, perf: number): void {
    this.banner = { lamp, start: perf };
  }

  // -------------------------------------------------------------- render --

  render(t: number, perf: number, pressed: readonly boolean[]): void {
    const ctx = this.ctx;
    const { w, h } = this;
    const o = this.o;
    const eng = o.engine;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const beat = t / o.beatMs;
    const beatFrac = beat - Math.floor(beat);
    const pulse = t >= 0 ? Math.max(0, 1 - beatFrac * 4) * (Math.floor(beat) % 4 === 0 ? 1 : 0.6) : 0;

    this.bg.draw(ctx, w, h, t, beat, o.settings.bgDim, pulse);
    this.drawPlayfield(pressed);
    this.drawReceptors(pressed, t >= 0 ? Math.max(0, 1 - beatFrac * 5) : 0, perf);
    this.drawNotes(t);
    this.drawHitFx(perf);
    if (o.play.flashlight) this.drawFlashlight(eng.combo);
    this.drawJudgement(perf);
    if (!o.minimal) this.drawMultiplier(perf);
    if (!o.minimal) this.drawHud(t, perf);
    if (o.settings.showUrBar) this.drawUrBar(perf);
    this.drawKeyLabels(pressed);
    this.drawIntro(t, perf);
    this.drawBanner(perf);
    if (this.failAt !== null) this.drawFail(perf);
  }

  private drawPlayfield(pressed: readonly boolean[]): void {
    const ctx = this.ctx;
    const { fieldX: x, fieldW: fw, laneW, h } = this;
    const panel = ctx.createLinearGradient(x, 0, x + fw, 0);
    panel.addColorStop(0, 'rgba(6,6,14,0.78)');
    panel.addColorStop(0.5, 'rgba(10,10,22,0.7)');
    panel.addColorStop(1, 'rgba(6,6,14,0.78)');
    ctx.fillStyle = panel;
    ctx.fillRect(x, 0, fw, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const lx = Math.round(x + laneW * i) + 0.5;
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, h);
    }
    ctx.stroke();

    const accent = this.o.song.colors[0];
    for (const edge of [x, x + fw]) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgba(accent, 0));
      g.addColorStop(0.5, rgba(accent, 0.75));
      g.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = g;
      ctx.fillRect(edge - 1.5, 0, 3, h);
    }

    // Key beams for held lanes.
    for (let i = 0; i < 4; i++) {
      if (!pressed[i]) continue;
      const col = this.o.settings.noteColors === 'lane' ? LANE_COLORS[i] : '#7df9ff';
      const len = this.travelPx * 0.45;
      const y0 = this.receptorY;
      const y1 = this.receptorY + this.dir * len;
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, rgba(col, 0.38));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x + laneW * i + 2, Math.min(y0, y1), laneW - 4, Math.abs(y1 - y0));
    }
  }

  private drawReceptors(pressed: readonly boolean[], flash: number, perf: number): void {
    for (let i = 0; i < 4; i++) {
      const x = this.laneX(i);
      const y = this.receptorY;
      if (pressed[i]) {
        this.drawSprite(this.receptors[i], x, y, 0.92);
        this.drawSprite(this.receptorPressed[i], x, y, 0.92, 0.9);
      } else {
        this.drawSprite(this.receptors[i], x, y, 1);
        if (flash > 0) this.drawSprite(this.receptorFlash[i], x, y, 1, flash * 0.85);
      }
      if (this.o.engine.isHolding(i) && this.holdGlow) {
        const s = 1 + 0.12 * Math.sin(perf / 45);
        this.ctx.globalCompositeOperation = 'lighter';
        this.drawSprite(this.holdGlow, x, y, s * 0.9 / SPRITE_PAD * 2, 0.7);
        this.ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  private noteAlpha(y: number): number {
    const frac = Math.abs(y - this.receptorY) / this.travelPx;
    if (this.o.play.hidden) return Math.max(0, Math.min(1, (frac - 0.28) / 0.14));
    if (this.o.play.sudden) return Math.max(0, Math.min(1, (0.6 - frac) / 0.12));
    return 1;
  }

  private colorIndex(ns: NoteState): number {
    return this.o.settings.noteColors === 'lane' ? ns.note.lane : quantIndex(ns.note.beat);
  }

  private drawNotes(t: number): void {
    const notes = this.o.engine.notes;
    const lookahead = this.travelPx / this.pxPerMs + 200;
    const margin = this.noteSize;
    // advance the scan start past notes that are completely gone
    while (this.scanStart < notes.length) {
      const n = notes[this.scanStart];
      const end = n.note.timeMs + n.note.holdMs;
      if (end < t - 2000) this.scanStart++;
      else break;
    }
    // holds first (bodies under heads)
    for (let i = this.scanStart; i < notes.length; i++) {
      const ns = notes[i];
      if (ns.note.timeMs - t > lookahead) break;
      if (ns.note.holdMs > 0) this.drawHoldBody(ns, t, margin);
    }
    for (let i = this.scanStart; i < notes.length; i++) {
      const ns = notes[i];
      if (ns.note.timeMs - t > lookahead) break;
      this.drawHead(ns, t, margin);
    }
  }

  private drawHoldBody(ns: NoteState, t: number, margin: number): void {
    if (ns.hold === 'ok') return;
    const ctx = this.ctx;
    const n = ns.note;
    const end = n.timeMs + n.holdMs;
    const dead = ns.hold === 'ng' || ns.judgement === 'miss';
    const active = ns.holding && ns.releasedAt === null;
    let y0 = ns.holding ? this.receptorY : this.yAt(n.timeMs, t);
    const y1 = this.yAt(end, t);
    if (dead && ns.judgement !== 'miss' && ns.hitTime !== null) y0 = this.yAt(Math.max(n.timeMs, t), t);
    const top = Math.min(y0, y1);
    const bottom = Math.max(y0, y1);
    if (bottom < -margin || top > this.h + margin) return;
    const x = this.laneX(n.lane);
    const bw = this.noteSize * 0.56;
    const alpha = this.noteAlpha((y0 + y1) / 2);
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha * (dead ? 0.55 : 1);
    const g = ctx.createLinearGradient(x - bw / 2, 0, x + bw / 2, 0);
    if (dead) {
      g.addColorStop(0, '#2a2c36');
      g.addColorStop(0.5, '#4b4f5e');
      g.addColorStop(1, '#2a2c36');
    } else {
      const bright = active ? 0.25 : 0;
      g.addColorStop(0, shade(FREEZE[1], -0.2 + bright));
      g.addColorStop(0.5, shade(FREEZE[0], bright));
      g.addColorStop(1, shade(FREEZE[1], -0.2 + bright));
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, top, bw, bottom - top, bw / 2);
    ctx.fill();
    if (!dead) {
      // scrolling stripes
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x - bw / 2, top, bw, bottom - top, bw / 2);
      ctx.clip();
      ctx.strokeStyle = active ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = bw * 0.12;
      const step = bw * 0.7;
      const shift = ((t * this.pxPerMs * 0.5) % step) * -this.dir;
      ctx.beginPath();
      for (let y = top - step + shift; y < bottom + step; y += step) {
        ctx.moveTo(x - bw, y + bw * 0.6);
        ctx.lineTo(x + bw, y - bw * 0.6);
      }
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = shade(FREEZE[1], -0.5);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x - bw / 2, top, bw, bottom - top, bw / 2);
      ctx.stroke();
    }
    // tail cap
    ctx.fillStyle = dead ? '#3a3d4a' : FREEZE[0];
    ctx.beginPath();
    ctx.arc(x, y1, bw * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = dead ? '#1d1f28' : shade(FREEZE[1], -0.5);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawHead(ns: NoteState, t: number, margin: number): void {
    const n = ns.note;
    const isHold = n.holdMs > 0;
    if (ns.judgement !== null && ns.judgement !== 'miss' && !(isHold && ns.holding)) return; // hit & gone
    if (isHold && ns.hold === 'ok') return;
    const y = ns.holding ? this.receptorY : this.yAt(n.timeMs, t);
    if (y < -margin || y > this.h + margin) return;
    const missed = ns.judgement === 'miss';
    const ci = this.colorIndex(ns);
    const sprite = (missed ? this.greyNotes : this.notes)[ci][n.lane];
    const alpha = ns.holding ? 1 : this.noteAlpha(y) * (missed ? 0.6 : 1);
    this.drawSprite(sprite, this.laneX(n.lane), y, 1, alpha);
  }

  private drawHitFx(perf: number): void {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    this.hitFx = this.hitFx.filter((fx) => perf - fx.start < HIT_FX_MS);
    for (const fx of this.hitFx) {
      const p = (perf - fx.start) / HIT_FX_MS;
      const x = this.laneX(fx.lane);
      const y = this.receptorY;
      const glow = this.glows?.[fx.judgement];
      if (glow) this.drawSprite(glow, x, y, (0.75 + p * 0.9) * (2 / SPRITE_PAD), (1 - p) * 0.9);
      this.drawSprite(this.receptorFlash[fx.lane], x, y, 1 + p * 0.35, (1 - p) * 0.9);
    }
    ctx.globalCompositeOperation = 'source-over';

    this.textFx = this.textFx.filter((fx) => perf - fx.start < 520);
    for (const fx of this.textFx) {
      const p = (perf - fx.start) / 520;
      const x = this.laneX(fx.lane);
      const y = this.receptorY + this.dir * (this.noteSize * 0.75 + p * 18);
      ctx.globalAlpha = 1 - p;
      ctx.font = `italic 900 ${Math.round(this.noteSize * 0.3)}px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#05050c';
      ctx.strokeText(fx.text, x, y);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, x, y);
      ctx.globalAlpha = 1;
    }
  }

  private drawFlashlight(combo: number): void {
    const ctx = this.ctx;
    const frac = combo >= 200 ? 0.24 : combo >= 100 ? 0.3 : 0.36;
    const open = this.travelPx * frac;
    const soft = this.travelPx * 0.1;
    const x = this.fieldX - 6;
    const fw = this.fieldW + 12;
    const y0 = this.receptorY + this.dir * open;
    const y1 = this.receptorY + this.dir * (open + soft);
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.97)');
    ctx.fillStyle = g;
    ctx.fillRect(x, Math.min(y0, y1), fw, Math.abs(y1 - y0));
    ctx.fillStyle = 'rgba(0,0,0,0.97)';
    if (this.dir < 0) ctx.fillRect(x, 0, fw, Math.max(0, y1));
    else ctx.fillRect(x, y1, fw, this.h - y1);
  }

  private chromeText(
    text: string,
    x: number,
    y: number,
    size: number,
    colors: [string, string],
    maxWidth = Infinity,
    glow?: string,
  ): void {
    const ctx = this.ctx;
    ctx.font = `italic 900 ${size}px ${FONT_DISPLAY}`;
    let s = size;
    const width = ctx.measureText(text).width;
    if (width > maxWidth) {
      s = Math.max(10, (size * maxWidth) / width);
      ctx.font = `italic 900 ${s}px ${FONT_DISPLAY}`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const g = ctx.createLinearGradient(0, y - s * 0.55, 0, y + s * 0.45);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.42, colors[0]);
    g.addColorStop(0.5, colors[1]);
    g.addColorStop(1, shade(colors[1].startsWith('#') ? colors[1] : '#ffffff', 0.35));
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, s * 0.17);
    ctx.strokeStyle = '#05050c';
    ctx.strokeText(text, x, y);
    if (glow) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = s * 0.45;
    }
    ctx.fillStyle = g;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = 0;
  }

  private judgeY(): number {
    return this.dir < 0 ? this.h * 0.4 : this.h * 0.6;
  }

  private drawJudgement(perf: number): void {
    const eng = this.o.engine;
    const cx = this.fieldX + this.fieldW / 2;
    const jy = this.judgeY();
    const j = this.judge;
    if (j && perf - j.start < JUDGE_MS) {
      const age = perf - j.start;
      const pop = age < 90 ? 1.3 - (age / 90) * 0.3 : 1;
      const alpha = age > JUDGE_MS - 180 ? (JUDGE_MS - age) / 180 : 1;
      let colors = JUDGE_COLORS[j.j];
      if (j.j === 'marvelous') {
        const hue = (perf / 4) % 360;
        colors = [`hsl(${hue},100%,85%)`, `hsl(${(hue + 60) % 360},100%,62%)`];
      }
      this.ctx.globalAlpha = alpha;
      const size = Math.min(this.laneW * 0.5, 46) * pop;
      this.chromeText(JUDGE_LABEL[j.j], cx, jy, size, colors, this.fieldW - 10, j.j === 'miss' ? undefined : JUDGE_COLORS[j.j][1]);
      if (
        this.o.settings.showFastSlow &&
        j.j !== 'miss' &&
        j.j !== 'marvelous' &&
        Math.abs(j.offset) > this.o.play.windows.marvelous
      ) {
        const early = j.offset < 0;
        this.ctx.font = `italic 900 ${Math.round(size * 0.38)}px ${FONT_DISPLAY}`;
        this.ctx.lineWidth = 4;
        this.ctx.strokeStyle = '#05050c';
        const label = early ? 'FAST' : 'SLOW';
        const yy = jy - size * 0.75;
        this.ctx.strokeText(label, cx, yy);
        this.ctx.fillStyle = early ? '#4fb4ff' : '#ff6a5a';
        this.ctx.fillText(label, cx, yy);
      }
      this.ctx.globalAlpha = 1;
    }

    if (eng.combo >= 4) {
      const age = perf - this.comboPopAt;
      const pop = age < 80 ? 1.12 - (age / 80) * 0.12 : 1;
      const size = Math.min(this.laneW * 0.62, 60) * pop;
      const lamp = eng.lamp;
      const colors: [string, string] =
        lamp === 'mfc'
          ? ['#e0fbff', '#5ee7ff']
          : lamp === 'pfc'
            ? ['#fff6b0', '#ffc21c']
            : lamp === 'fc'
              ? ['#d9ffc8', '#3ddc63']
              : ['#ffffff', '#b9c0d8'];
      const y = jy + Math.min(this.laneW * 0.6, 58);
      this.chromeText(String(eng.combo), cx, y, size, colors);
      this.ctx.font = `italic 900 ${Math.round(size * 0.3)}px ${FONT_DISPLAY}`;
      this.ctx.fillStyle = 'rgba(255,255,255,0.75)';
      this.ctx.lineWidth = 3;
      this.ctx.strokeStyle = '#05050c';
      this.ctx.strokeText('COMBO', cx, y + size * 0.62);
      this.ctx.fillText('COMBO', cx, y + size * 0.62);
    }

    const mp = this.multPopup;
    if (mp && perf - mp.start < 900) {
      const age = perf - mp.start;
      const p = age / 900;
      this.ctx.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
      const size = Math.min(this.laneW * 0.42, 34) * (age < 120 ? 0.6 + (age / 120) * 0.4 : 1);
      const col = MULT_COLORS[Math.min(4, mp.mult)];
      this.chromeText(`×${mp.mult} MULTIPLIER!`, cx, jy - Math.min(this.laneW * 0.9, 80) - p * 14, size, ['#ffffff', col], this.fieldW * 1.2, col);
      this.ctx.globalAlpha = 1;
    }
  }

  private drawMultiplier(perf: number): void {
    const ctx = this.ctx;
    const eng = this.o.engine;
    const mult = eng.multiplier;
    const prog = multiplierProgress(eng.combo);
    const r = Math.min(34, this.laneW * 0.34);
    const roomLeft = this.fieldX;
    const x = roomLeft > r * 2 + 24 ? this.fieldX - r - 18 : this.fieldX + this.fieldW + r + 18;
    if (x + r > this.w) {
      // No room beside the playfield: a compact badge under the combo instead.
      const cx = this.fieldX + this.fieldW / 2;
      const cy = this.judgeY() + Math.min(this.laneW * 0.6, 58) + Math.min(this.laneW * 0.62, 60) * 0.62 + 26;
      this.chromeText(`×${mult}`, cx, cy, 22, ['#ffffff', MULT_COLORS[Math.min(4, mult)]]);
      return;
    }
    const y = (this.judgeY() + this.receptorY) / 2 + this.dir * -10;
    const col = MULT_COLORS[Math.min(4, mult)];
    ctx.fillStyle = 'rgba(5,5,12,0.75)';
    ctx.beginPath();
    ctx.arc(x, y, r + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    // segmented progress ring
    const segs = 10;
    for (let i = 0; i < segs; i++) {
      const a0 = -Math.PI / 2 + (i / segs) * Math.PI * 2 + 0.06;
      const a1 = -Math.PI / 2 + ((i + 1) / segs) * Math.PI * 2 - 0.06;
      const lit = mult >= 4 || i < Math.floor(prog * segs);
      ctx.strokeStyle = lit ? (mult >= 4 ? `hsl(${(perf / 5 + i * 36) % 360},100%,62%)` : col) : 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.arc(x, y, r, a0, a1);
      ctx.stroke();
    }
    this.chromeText(`×${mult}`, x, y + 1, r * 0.95, ['#ffffff', col]);
    ctx.font = `700 ${Math.round(r * 0.28)}px ${FONT_UI}`;
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textAlign = 'center';
    ctx.fillText('MULTI', x, y + r + 16);
  }

  private drawHud(t: number, perf: number): void {
    const ctx = this.ctx;
    const o = this.o;
    const eng = o.engine;
    const { w } = this;
    // top strip
    const strip = ctx.createLinearGradient(0, 0, 0, 64);
    strip.addColorStop(0, 'rgba(0,0,0,0.85)');
    strip.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = strip;
    ctx.fillRect(0, 0, w, 64);
    ctx.fillStyle = rgba(o.song.colors[0], 0.8);
    ctx.fillRect(0, 63, w, 1);

    // progress
    const prog = Math.max(0, Math.min(1, t / o.lengthMs));
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 0, w, 3);
    const pg = ctx.createLinearGradient(0, 0, w, 0);
    pg.addColorStop(0, o.song.colors[1]);
    pg.addColorStop(1, o.song.colors[0]);
    ctx.fillStyle = pg;
    ctx.fillRect(0, 0, w * prog, 3);

    const compact = w < 760;

    // song info (left)
    if (!compact) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `italic 900 17px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(o.song.title.toUpperCase(), 16, 27, Math.max(80, this.fieldX - 210));
      ctx.font = `600 12px ${FONT_UI}`;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText(o.song.artist, 16, 44, Math.max(80, this.fieldX - 210));
    }
    // difficulty badge
    const dcol = DIFFICULTY_COLORS[o.difficulty];
    const badge = `${o.difficulty.toUpperCase()} ${o.level}`;
    ctx.font = `italic 900 11px ${FONT_DISPLAY}`;
    const bw = ctx.measureText(badge).width + 16;
    const bx = compact ? 10 : 16;
    const by = compact ? 12 : 50;
    ctx.fillStyle = dcol;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 16, 3);
    ctx.fill();
    ctx.fillStyle = '#0a0a12';
    ctx.textAlign = 'left';
    ctx.fillText(badge, bx + 8, by + 12);
    // mods
    let mx = bx + bw + 6;
    for (const id of o.play.mods) {
      const info = modInfo(id);
      ctx.font = `italic 900 10px ${FONT_DISPLAY}`;
      const mw = ctx.measureText(id).width + 10;
      ctx.fillStyle = rgba(info.color, 0.9);
      ctx.beginPath();
      ctx.roundRect(mx, by + 1, mw, 14, 7);
      ctx.fill();
      ctx.fillStyle = '#0a0a12';
      ctx.fillText(id, mx + 5, by + 12);
      mx += mw + 4;
    }

    // life gauge: centred on wide screens, its own row on narrow ones
    if (compact) {
      this.drawLifeGauge(12, 38, w - 160, 16, eng.life, perf);
    } else {
      const gw = Math.min(this.fieldW + 120, w - 420, 560);
      if (gw > 80) this.drawLifeGauge((w - gw) / 2, 14, gw, 22, eng.life, perf);
    }

    // score + accuracy (right)
    this.displayScore += (eng.score - this.displayScore) * 0.3;
    if (Math.abs(eng.score - this.displayScore) < 1) this.displayScore = eng.score;
    const digits = String(Math.round(this.displayScore)).padStart(9, '0');
    const firstSig = digits.search(/[1-9]/);
    const size = compact ? 18 : 24;
    ctx.font = `italic 900 ${size}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const charW = ctx.measureText('0').width;
    const sx = w - 14 - charW * 9;
    for (let i = 0; i < 9; i++) {
      const lit = firstSig !== -1 && i >= firstSig;
      ctx.fillStyle = lit ? '#ffffff' : 'rgba(255,255,255,0.18)';
      ctx.fillText(digits[i], sx + i * charW, compact ? 26 : 30);
    }
    ctx.font = `700 ${compact ? 9 : 10}px ${FONT_UI}`;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.textAlign = 'right';
    ctx.fillText('SCORE', sx - 6, compact ? 25 : 29);
    ctx.font = `italic 900 ${compact ? 14 : 17}px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#7df9ff';
    const accText = `${eng.accuracy.toFixed(2)}%`;
    const accY = compact ? 52 : 54;
    ctx.fillText(accText, w - 14, accY);
    const accW = ctx.measureText(accText).width;
    ctx.font = `700 ${compact ? 9 : 10}px ${FONT_UI}`;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillText('ACCURACY', w - 22 - accW, accY - 1);
  }

  private drawLifeGauge(x: number, y: number, w: number, h: number, life: number, perf: number): void {
    const ctx = this.ctx;
    // chrome frame
    const frame = ctx.createLinearGradient(0, y - 3, 0, y + h + 3);
    frame.addColorStop(0, '#f1f4ff');
    frame.addColorStop(0.5, '#7b8199');
    frame.addColorStop(0.51, '#3e4357');
    frame.addColorStop(1, '#b9bfd6');
    ctx.fillStyle = frame;
    ctx.beginPath();
    ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 6);
    ctx.fill();
    ctx.fillStyle = '#05050c';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();

    const segs = 40;
    const gap = 2;
    const sw = (w - 8 - gap * (segs - 1)) / segs;
    const filled = life * segs;
    const danger = life < 0.25;
    const full = life >= 0.999;
    for (let i = 0; i < segs; i++) {
      const sx = x + 4 + i * (sw + gap);
      let a = Math.max(0, Math.min(1, filled - i));
      if (a <= 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(sx, y + 4, sw, h - 8);
        continue;
      }
      let col: string;
      if (full) col = `hsl(${(i * 9 + perf / 6) % 360},100%,60%)`;
      else if (danger) {
        col = '#ff3048';
        a *= 0.55 + 0.45 * Math.abs(Math.sin(perf / 120));
      } else {
        const p = i / segs;
        col = `hsl(${190 + p * 40},95%,${52 + 10 * Math.sin(perf / 300 + i * 0.4)}%)`;
      }
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      ctx.fillRect(sx, y + 4, sw, h - 8);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(sx, y + 4, sw, (h - 8) * 0.35);
      ctx.globalAlpha = 1;
    }
    ctx.font = `italic 900 10px ${FONT_DISPLAY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#05050c';
    const label = danger ? 'DANGER!' : full ? 'MAX!' : 'LIFE';
    ctx.strokeText(label, x + 8, y + h / 2 + 1);
    ctx.fillStyle = danger ? '#ffd0d5' : '#ffffff';
    ctx.fillText(label, x + 8, y + h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }

  private drawUrBar(perf: number): void {
    const ctx = this.ctx;
    const win = this.o.play.windows;
    const width = Math.min(this.fieldW + 40, 380, this.w - 100);
    const half = width / 2;
    const cx = this.fieldX + this.fieldW / 2;
    const y = this.h - 30;
    const scale = half / win.good;
    const zones: [number, string][] = [
      [win.good, 'rgba(59,156,255,0.55)'],
      [win.great, 'rgba(53,211,93,0.65)'],
      [win.perfect, 'rgba(255,184,28,0.75)'],
      [win.marvelous, 'rgba(255,255,255,0.85)'],
    ];
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(cx - half - 4, y - 7, width + 8, 14);
    for (const [ms, col] of zones) {
      ctx.fillStyle = col;
      ctx.fillRect(cx - ms * scale, y - 2, ms * scale * 2, 4);
    }
    this.urTicks = this.urTicks.filter((tk) => perf - tk.at < UR_TICK_MS);
    for (const tk of this.urTicks) {
      const a = 1 - (perf - tk.at) / UR_TICK_MS;
      const x = cx + Math.max(-win.good, Math.min(win.good, tk.offset)) * scale;
      ctx.globalAlpha = a;
      ctx.fillStyle = JUDGE_COLORS[tk.judgement][1];
      ctx.fillRect(x - 1, y - 9, 2, 18);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, y - 11, 2, 22);
    if (this.meanEma !== null) {
      const mx = cx + Math.max(-win.good, Math.min(win.good, this.meanEma)) * scale;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(mx, y - 10);
      ctx.lineTo(mx - 6, y - 18);
      ctx.lineTo(mx + 6, y - 18);
      ctx.closePath();
      ctx.fill();
    }
    ctx.font = `700 10px ${FONT_UI}`;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText('EARLY', cx - half - 8, y);
    ctx.textAlign = 'left';
    ctx.fillText('LATE', cx + half + 8, y);
    ctx.textAlign = 'center';
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const ur = this.o.engine.unstableRate;
    const mean = this.o.engine.meanOffset;
    ctx.fillText(`UR ${ur.toFixed(2)}   avg ${mean >= 0 ? '+' : ''}${mean.toFixed(1)}ms`, cx, y + 18);
    ctx.textBaseline = 'alphabetic';
  }

  private drawKeyLabels(pressed: readonly boolean[]): void {
    const ctx = this.ctx;
    const keys = this.o.settings.keys;
    ctx.font = `700 12px ${FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = this.receptorY - this.dir * (this.noteSize * 0.5 + 16);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = pressed[i] ? '#ffffff' : 'rgba(255,255,255,0.35)';
      ctx.fillText(keys[i].label, this.laneX(i), y);
    }
    ctx.textBaseline = 'alphabetic';
  }

  private drawIntro(t: number, perf: number): void {
    const cx = this.fieldX + this.fieldW / 2;
    const cy = this.h * 0.5;
    if (t < 0) {
      const ready = t < -700;
      const size = Math.min(this.laneW * 0.75, 64);
      if (ready) {
        const pulse = 1 + 0.04 * Math.sin(perf / 90);
        this.chromeText('READY?', cx, cy, size * pulse, ['#fff6b0', '#ffb81c'], this.w * 0.9, '#ffb81c');
      } else {
        this.chromeText('GO!', cx, cy, size * 1.2, ['#c8ffb0', '#35d35d'], this.w * 0.9, '#35d35d');
      }
    } else if (t < 350) {
      this.ctx.globalAlpha = 1 - t / 350;
      const size = Math.min(this.laneW * 0.75, 64) * (1.2 + t / 600);
      this.chromeText('GO!', cx, cy, size, ['#c8ffb0', '#35d35d'], this.w * 0.95, '#35d35d');
      this.ctx.globalAlpha = 1;
    }

    // Stage card sliding in from the left for the first seconds.
    if (this.o.minimal) return;
    const age = perf - this.startedAt;
    if (age < 3200) {
      const ctx = this.ctx;
      const inP = Math.min(1, age / 350);
      const outP = age > 2700 ? (age - 2700) / 500 : 0;
      const x = -360 + 360 * (1 - Math.pow(1 - inP, 3)) - outP * 420;
      const y = this.h * 0.22;
      ctx.save();
      ctx.transform(1, 0, -0.25, 1, 0, 0);
      const g = ctx.createLinearGradient(x, 0, x + 380, 0);
      g.addColorStop(0, rgba(this.o.song.colors[0], 0.95));
      g.addColorStop(1, rgba(this.o.song.colors[1], 0.15));
      ctx.fillStyle = g;
      ctx.fillRect(x + y * 0.25, y, 380, 66);
      ctx.restore();
      ctx.textAlign = 'left';
      ctx.font = `italic 900 11px ${FONT_DISPLAY}`;
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(`NOW PLAYING — ${this.o.difficulty.toUpperCase()} ${this.o.level}`, x + 30, y + 20);
      ctx.font = `italic 900 24px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(this.o.song.title.toUpperCase(), x + 24, y + 46, 330);
      ctx.font = `600 12px ${FONT_UI}`;
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(this.o.song.artist, x + 22, y + 61);
    }
  }

  private drawBanner(perf: number): void {
    const b = this.banner;
    if (!b) return;
    const ctx = this.ctx;
    const age = perf - b.start;
    const cx = this.w / 2;
    const cy = this.h * 0.45;
    const text =
      b.lamp === 'mfc'
        ? 'MARVELOUS FULL COMBO!!'
        : b.lamp === 'pfc'
          ? 'PERFECT FULL COMBO!'
          : b.lamp === 'fc'
            ? 'FULL COMBO!'
            : 'STAGE CLEARED!';
    const colors: [string, string] =
      b.lamp === 'mfc'
        ? [`hsl(${(perf / 4) % 360},100%,85%)`, `hsl(${(perf / 4 + 60) % 360},100%,60%)`]
        : b.lamp === 'pfc'
          ? ['#fff6b0', '#ffb81c']
          : b.lamp === 'fc'
            ? ['#c8ffb0', '#35d35d']
            : ['#e0f2ff', '#38bdf8'];
    // ring burst
    if (b.lamp !== 'clear') {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const p = ((age - i * 160) % 1400) / 1400;
        if (age - i * 160 < 0) continue;
        ctx.strokeStyle = rgba('#ffffff', 0.5 * (1 - p));
        ctx.lineWidth = 6 * (1 - p) + 1;
        ctx.beginPath();
        ctx.arc(cx, cy, 40 + p * Math.max(this.w, this.h) * 0.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const scale = age < 250 ? 0.4 + (age / 250) * 0.75 : age < 400 ? 1.15 - ((age - 250) / 150) * 0.15 : 1;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, cy - 48, this.w, 96);
    this.chromeText(text, cx, cy, Math.min(56, this.w / 14) * scale, colors, this.w * 0.92, colors[1]);
  }

  private drawFail(perf: number): void {
    const ctx = this.ctx;
    const age = perf - (this.failAt ?? perf);
    const p = Math.min(1, age / 900);
    ctx.fillStyle = `rgba(40,0,8,${0.55 * p})`;
    ctx.fillRect(0, 0, this.w, this.h);
    const shake = age < 400 ? Math.sin(age / 18) * 10 * (1 - age / 400) : 0;
    const size = Math.min(84, this.w / 7) * (age < 200 ? 1.6 - (age / 200) * 0.6 : 1);
    this.chromeText('FAILED', this.w / 2 + shake, this.h * 0.45, size, ['#ffd0d5', '#e0263b'], this.w * 0.9, '#ff1a3c');
  }
}
