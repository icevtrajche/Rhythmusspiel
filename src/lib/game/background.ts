/**
 * Animated stage backgrounds, one look per song theme, pulsing with the beat.
 */
import type { JacketPattern } from '../music/types';
import { rgba, shade } from './skin';

function hash(i: number): number {
  let x = (i + 1) * 374761393;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export class StageBackground {
  private readonly colors: [string, string, string];
  private readonly pattern: JacketPattern;
  private scan: CanvasPattern | null = null;

  constructor(colors: [string, string, string], pattern: JacketPattern) {
    this.colors = colors;
    this.pattern = pattern;
  }

  /**
   * @param t song time (ms) @param beat song position in beats
   * @param dim 0..1 darkness @param pulse 0..1 beat flash
   */
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, beat: number, dim: number, pulse: number): void {
    const [c1, c2, c3] = this.colors;
    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, shade(c2, -0.78));
    base.addColorStop(0.55, '#07060f');
    base.addColorStop(1, shade(c1, -0.8));
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    const glow = ctx.createRadialGradient(w / 2, h * 0.3, 0, w / 2, h * 0.3, Math.max(w, h) * 0.7);
    glow.addColorStop(0, rgba(c1, 0.22 + 0.18 * pulse));
    glow.addColorStop(1, rgba(c1, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const sec = t / 1000;
    switch (this.pattern) {
      case 'grid':
      case 'sun':
        this.synthwave(ctx, w, h, sec, pulse, c1, c2, c3);
        break;
      case 'stars':
        this.stars(ctx, w, h, sec, pulse, c1, c3);
        break;
      case 'hearts':
        this.hearts(ctx, w, h, sec, pulse, c1, c2, c3);
        break;
      case 'prism':
        this.prism(ctx, w, h, sec, beat, pulse, c1, c2, c3);
        break;
      case 'moon':
        this.moon(ctx, w, h, sec, pulse, c2, c3);
        break;
      case 'circuit':
        this.circuit(ctx, w, h, sec, beat, pulse, c1, c3);
        break;
      case 'pixels':
        this.pixels(ctx, w, h, beat, pulse, c1, c2, c3);
        break;
      default:
        this.rings(ctx, w, h, beat, c1, c2);
    }

    // CRT scanlines + vignette: very 2011.
    if (!this.scan) {
      const p = document.createElement('canvas');
      p.width = 4;
      p.height = 3;
      const pc = p.getContext('2d')!;
      pc.fillStyle = 'rgba(0,0,0,0.5)';
      pc.fillRect(0, 2, 4, 1);
      this.scan = ctx.createPattern(p, 'repeat');
    }
    if (this.scan) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = this.scan;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.7)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    if (dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${dim})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private synthwave(ctx: CanvasRenderingContext2D, w: number, h: number, sec: number, pulse: number, c1: string, c2: string, c3: string) {
    const horizon = h * 0.5;
    // sun
    const r = Math.min(w, h) * 0.22;
    const sx = w / 2;
    const sy = horizon - r * 0.35;
    const sg = ctx.createLinearGradient(0, sy - r, 0, sy + r);
    sg.addColorStop(0, c3);
    sg.addColorStop(0.6, c1);
    sg.addColorStop(1, shade(c1, -0.3));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, horizon);
    ctx.clip();
    ctx.shadowColor = c1;
    ctx.shadowBlur = 40 + 30 * pulse;
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0a0714';
    for (let i = 0; i < 6; i++) {
      const y = sy + r * (0.05 + i * 0.16);
      ctx.fillRect(sx - r, y, r * 2, 2 + i * 1.6);
    }
    ctx.restore();
    // floor
    const floor = ctx.createLinearGradient(0, horizon, 0, h);
    floor.addColorStop(0, rgba(c2, 0.18));
    floor.addColorStop(1, 'rgba(5,3,12,0.9)');
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizon, w, h - horizon);
    ctx.strokeStyle = rgba(c2, 0.55 + 0.3 * pulse);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const phase = fract(sec * 0.9);
    for (let i = 0; i < 14; i++) {
      const z = (i + 1 - phase) / 14;
      const y = horizon + (h - horizon) * z * z;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    for (let i = -12; i <= 12; i++) {
      ctx.moveTo(w / 2 + i * w * 0.012, horizon);
      ctx.lineTo(w / 2 + i * w * 0.16, h);
    }
    ctx.stroke();
    ctx.strokeStyle = rgba(c1, 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(w, horizon);
    ctx.stroke();
  }

  private stars(ctx: CanvasRenderingContext2D, w: number, h: number, sec: number, pulse: number, c1: string, c3: string) {
    ctx.lineCap = 'round';
    const cols = ['#ffffff', c1, c3];
    for (let i = 0; i < 70; i++) {
      const speed = 0.15 + hash(i) * 0.5;
      const p = fract(hash(i + 100) + sec * speed);
      const x = (hash(i + 200) * 1.4 - 0.2) * w + p * w * 0.35;
      const y = p * (h + 120) - 60;
      const len = 20 + hash(i + 300) * 60 * (1 + pulse);
      ctx.strokeStyle = cols[i % 3];
      ctx.lineWidth = 1 + hash(i + 400) * 2;
      // bright head, fading tail drawn as two segments
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.12, y - len * 0.35);
      ctx.stroke();
      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.moveTo(x - len * 0.12, y - len * 0.35);
      ctx.lineTo(x - len * 0.35, y - len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 40; i++) {
      const tw = 0.5 + 0.5 * Math.sin(sec * (2 + hash(i + 500) * 4) + i);
      ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.5 * tw})`;
      ctx.fillRect(hash(i + 600) * w, hash(i + 700) * h, 2, 2);
    }
  }

  private hearts(ctx: CanvasRenderingContext2D, w: number, h: number, sec: number, pulse: number, c1: string, c2: string, c3: string) {
    const cols = [c1, c2, c3];
    for (let i = 0; i < 26; i++) {
      const speed = 0.05 + hash(i) * 0.12;
      const p = fract(hash(i + 50) + sec * speed);
      const size = 10 + hash(i + 80) * 26;
      const x = hash(i + 90) * w + Math.sin(sec * 1.5 + i) * 20;
      const y = h + size - p * (h + size * 2);
      const s = size * (1 + 0.15 * pulse);
      ctx.fillStyle = rgba(cols[i % 3], 0.25 + 0.25 * hash(i + 120));
      ctx.beginPath();
      ctx.moveTo(x, y + s * 0.3);
      ctx.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
      ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.75, x, y + s);
      ctx.bezierCurveTo(x, y + s * 0.75, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
      ctx.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
      ctx.fill();
    }
  }

  private prism(ctx: CanvasRenderingContext2D, w: number, h: number, sec: number, beat: number, pulse: number, c1: string, c2: string, c3: string) {
    ctx.save();
    ctx.translate(w / 2, h * 0.42);
    ctx.globalCompositeOperation = 'lighter';
    const cols = [c1, c2, c3];
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.save();
      ctx.rotate(sec * 0.08);
      ctx.fillStyle = rgba(cols[i % 3], 0.05 + 0.05 * pulse);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.max(w, h), -40);
      ctx.lineTo(Math.max(w, h), 40);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < 5; i++) {
      const r = 60 + i * 55 + ((beat * 12) % 55);
      ctx.strokeStyle = rgba(cols[i % 3], 0.3 - i * 0.05);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3 + sec * (0.2 + i * 0.05);
        if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  private moon(ctx: CanvasRenderingContext2D, w: number, h: number, sec: number, pulse: number, c2: string, c3: string) {
    const mx = w * 0.78;
    const my = h * 0.22;
    const r = Math.min(w, h) * 0.12;
    const mg = ctx.createRadialGradient(mx - r * 0.3, my - r * 0.3, r * 0.1, mx, my, r);
    mg.addColorStop(0, '#ffffff');
    mg.addColorStop(1, c3);
    ctx.save();
    ctx.shadowColor = c2;
    ctx.shadowBlur = 50;
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    for (let i = 0; i < 40; i++) {
      const speed = 0.6 + hash(i) * 1.4;
      const p = fract(hash(i + 10) + sec * speed);
      const y = h * (0.35 + hash(i + 20) * 0.65);
      const len = 60 + hash(i + 30) * 200;
      const x = w + len - p * (w + len * 2);
      ctx.strokeStyle = rgba(i % 2 ? c2 : '#ffffff', 0.15 + 0.35 * hash(i + 40) + 0.2 * pulse);
      ctx.lineWidth = 1 + hash(i + 50) * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }
  }

  private circuit(ctx: CanvasRenderingContext2D, w: number, h: number, sec: number, beat: number, pulse: number, c1: string, c3: string) {
    const cell = 48;
    const off = (sec * 40) % cell;
    ctx.strokeStyle = rgba(c1, 0.16);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -cell; x < w + cell; x += cell) {
      ctx.moveTo(x + off, 0);
      ctx.lineTo(x + off, h);
    }
    for (let y = -cell; y < h + cell; y += cell) {
      ctx.moveTo(0, y + off);
      ctx.lineTo(w, y + off);
    }
    ctx.stroke();
    const cols = Math.ceil(w / cell) + 2;
    const rows = Math.ceil(h / cell) + 2;
    const b = Math.floor(beat);
    for (let i = 0; i < 26; i++) {
      const cx = Math.floor(hash(i + b * 31) * cols) * cell + off - cell;
      const cy = Math.floor(hash(i + b * 17 + 5) * rows) * cell + off - cell;
      ctx.fillStyle = rgba(i % 4 === 0 ? c3 : c1, 0.25 + 0.5 * pulse);
      ctx.fillRect(cx - 3, cy - 3, 6, 6);
      ctx.strokeStyle = rgba(c1, 0.35 * (1 - fract(beat)));
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (hash(i + 9) > 0.5 ? cell * 2 : 0), cy + (hash(i + 9) > 0.5 ? 0 : cell * 2));
      ctx.stroke();
    }
    if (pulse > 0.6) {
      ctx.fillStyle = rgba(c1, 0.12 * pulse);
      const gy = hash(b) * h;
      ctx.fillRect(0, gy, w, 6 + hash(b + 1) * 30);
    }
  }

  private pixels(ctx: CanvasRenderingContext2D, w: number, h: number, beat: number, pulse: number, c1: string, c2: string, c3: string) {
    const cell = 22;
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    const b = Math.floor(beat * 2);
    const palette = [c1, c2, c3];
    for (let i = 0; i < 140; i++) {
      const cx = Math.floor(hash(i * 3 + b * 101) * cols);
      const cy = Math.floor(hash(i * 7 + b * 53) * rows);
      ctx.fillStyle = rgba(palette[i % 3], 0.18 + 0.3 * pulse * hash(i));
      ctx.fillRect(cx * cell + 2, cy * cell + 2, cell - 4, cell - 4);
    }
  }

  private rings(ctx: CanvasRenderingContext2D, w: number, h: number, beat: number, c1: string, c2: string) {
    const frac = fract(beat);
    for (let i = 0; i < 4; i++) {
      const r = (frac + i) * Math.max(w, h) * 0.18;
      ctx.strokeStyle = rgba(i % 2 ? c1 : c2, 0.35 * (1 - (frac + i) / 4));
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/** Fractional part that stays in [0, 1) for negative times (the lead-in). */
function fract(x: number): number {
  return x - Math.floor(x);
}
