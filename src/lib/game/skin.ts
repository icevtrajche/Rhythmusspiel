/**
 * The "old school" note skin: chunky DDR-style arrows coloured by rhythm
 * (StepMania NOTE colours), grey step-zone receptors and freeze arrows,
 * pre-rendered into sprites so a frame is just a handful of drawImage calls.
 */
import type { Difficulty, JudgementName } from './types';

export const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  Easy: '#22d3ee',
  Normal: '#facc15',
  Hard: '#f43f5e',
  Expert: '#a855f7',
};

export const FONT_DISPLAY = '"Arial Black", "Arial Bold", "Segoe UI Black", "Helvetica Neue", Arial, sans-serif';
export const FONT_UI = '"Trebuchet MS", "Segoe UI", "Lucida Grande", Tahoma, system-ui, sans-serif';
export const FONT_MONO = '"Consolas", "Lucida Console", "Menlo", "Courier New", monospace';

/** Rhythm colours: 4th, 8th, 12th, 16th, 24th, 32nd, other. */
export const QUANT_COLORS = ['#ff2d55', '#2f7bff', '#b24bff', '#ffd12f', '#ff6ad5', '#ff8a1f', '#22d38a'];
export const QUANT_LABELS = ['4th', '8th', '12th', '16th', '24th', '32nd', '64th+'];

/** "Vivid" lane colours (the original BeatDrop palette). */
export const LANE_COLORS = ['#4ade80', '#60a5fa', '#fb923c', '#ef4444'];

export const JUDGE_COLORS: Record<JudgementName, [string, string]> = {
  marvelous: ['#ffffff', '#7df9ff'],
  perfect: ['#fff3a0', '#ffb81c'],
  great: ['#c8ffb0', '#35d35d'],
  good: ['#bfe6ff', '#3b9cff'],
  miss: ['#ffb3b3', '#e0263b'],
};

export const JUDGE_LABEL: Record<JudgementName, string> = {
  marvelous: 'MARVELOUS',
  perfect: 'PERFECT',
  great: 'GREAT',
  good: 'GOOD',
  miss: 'MISS',
};

export function quantIndex(beat: number): number {
  const frac = beat - Math.floor(beat);
  const is = (den: number) => Math.abs(frac * den - Math.round(frac * den)) < 0.01;
  if (is(1)) return 0;
  if (is(2)) return 1;
  if (is(3)) return 2;
  if (is(4)) return 3;
  if (is(6)) return 4;
  if (is(8)) return 5;
  return 6;
}

/** Lane 0 ◀, 1 ▼, 2 ▲, 3 ▶ — rotation of an up-pointing arrow. */
export const LANE_ROTATION = [-Math.PI / 2, Math.PI, 0, Math.PI / 2];

/** DDR arrow outline pointing up, unit size, centred on the origin. */
const ARROW: [number, number][] = [
  [0, -0.48],
  [0.48, 0],
  [0.48, 0.17],
  [0.17, -0.13],
  [0.17, 0.47],
  [-0.17, 0.47],
  [-0.17, -0.13],
  [-0.48, 0.17],
  [-0.48, 0],
];

export function arrowPath(ctx: CanvasRenderingContext2D, size: number, scale = 1): void {
  ctx.beginPath();
  ARROW.forEach(([x, y], i) => {
    const px = x * size * scale;
    const py = y * size * scale;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amount >= 0) {
    r += (255 - r) * amount;
    g += (255 - g) * amount;
    b += (255 - b) * amount;
  } else {
    r *= 1 + amount;
    g *= 1 + amount;
    b *= 1 + amount;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export type Sprite = HTMLCanvasElement;

function makeCanvas(px: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/** Sprites are drawn at 1.5× the note size to leave room for glow. */
export const SPRITE_PAD = 1.5;

function drawNoteArrow(ctx: CanvasRenderingContext2D, size: number, color: string): void {
  // dark outline
  arrowPath(ctx, size, 1.0);
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.11;
  ctx.strokeStyle = '#07070d';
  ctx.stroke();
  // body gradient
  const g = ctx.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
  g.addColorStop(0, shade(color, 0.55));
  g.addColorStop(0.45, color);
  g.addColorStop(1, shade(color, -0.45));
  arrowPath(ctx, size, 1.0);
  ctx.fillStyle = g;
  ctx.fill();
  // inner chevron band
  arrowPath(ctx, size, 0.62);
  ctx.lineWidth = size * 0.045;
  ctx.strokeStyle = shade(color, -0.35);
  ctx.stroke();
  // gloss
  ctx.save();
  arrowPath(ctx, size, 1.0);
  ctx.clip();
  const gl = ctx.createLinearGradient(-size * 0.5, -size * 0.5, size * 0.3, size * 0.2);
  gl.addColorStop(0, 'rgba(255,255,255,0.75)');
  gl.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  gl.addColorStop(0.46, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(-size, -size, size * 2, size * 2);
  ctx.restore();
  // crisp rim
  arrowPath(ctx, size, 1.0);
  ctx.lineWidth = size * 0.025;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.stroke();
}

/** Coloured arrow sprite for a lane rotation. */
export function noteSprite(size: number, dpr: number, color: string, rotation: number): Sprite {
  const px = Math.ceil(size * SPRITE_PAD * dpr);
  const [c, ctx] = makeCanvas(px);
  ctx.translate(px / 2, px / 2);
  ctx.scale(dpr, dpr);
  ctx.rotate(rotation);
  drawNoteArrow(ctx, size, color);
  return c;
}

export type ReceptorState = 'idle' | 'flash' | 'pressed';

/** Grey step-zone receptor (idle), beat-flash overlay (white) or pressed glow. */
export function receptorSprite(size: number, dpr: number, rotation: number, state: ReceptorState, glow = '#ffffff'): Sprite {
  const px = Math.ceil(size * SPRITE_PAD * dpr);
  const [c, ctx] = makeCanvas(px);
  ctx.translate(px / 2, px / 2);
  ctx.scale(dpr, dpr);
  ctx.rotate(rotation);
  ctx.lineJoin = 'round';
  if (state === 'idle') {
    arrowPath(ctx, size, 1);
    ctx.lineWidth = size * 0.12;
    ctx.strokeStyle = '#05050a';
    ctx.stroke();
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    g.addColorStop(0, '#4a4f63');
    g.addColorStop(1, '#1b1d27');
    ctx.fillStyle = g;
    ctx.fill();
    arrowPath(ctx, size, 0.66);
    ctx.lineWidth = size * 0.05;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.stroke();
    arrowPath(ctx, size, 1);
    ctx.lineWidth = size * 0.05;
    const rim = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    rim.addColorStop(0, '#e8ecff');
    rim.addColorStop(1, '#8a90a8');
    ctx.strokeStyle = rim;
    ctx.stroke();
  } else if (state === 'flash') {
    arrowPath(ctx, size, 1);
    ctx.lineWidth = size * 0.06;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
  } else {
    ctx.shadowColor = glow;
    ctx.shadowBlur = size * 0.35;
    arrowPath(ctx, size, 1);
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, glow);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = size * 0.05;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  return c;
}

/** A darkened grey copy used for missed / dropped notes. */
export function greySprite(src: Sprite): Sprite {
  const [c, ctx] = makeCanvas(src.width);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(52,54,66,0.82)';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Soft radial glow used by hit explosions. */
export function glowSprite(size: number, dpr: number, color: string): Sprite {
  const px = Math.ceil(size * 2 * dpr);
  const [c, ctx] = makeCanvas(px);
  const r = px / 2;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.25, rgba(color, 0.8));
  g.addColorStop(0.6, rgba(color, 0.25));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  return c;
}
