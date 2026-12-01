/**
 * Results-screen graph: every hit's timing error plotted across the song
 * (early above the centre line, late below), the judgement windows as bands,
 * misses as red ticks and the life gauge as a line on top.
 */
import type { Windows } from './mods';
import { FONT_UI, JUDGE_COLORS } from './skin';
import type { PlayResult } from './types';

export function drawResultsGraph(canvas: HTMLCanvasElement, r: PlayResult, win: Windows): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const padL = 44;
  const padR = 10;
  const padT = 10;
  const padB = 18;
  const gw = w - padL - padR;
  const gh = h - padT - padB;
  const mid = padT + gh / 2;
  const scale = (gh / 2) * 0.92 / win.good;
  const length = Math.max(1, r.lengthMs);
  const xAt = (t: number) => padL + Math.max(0, Math.min(1, t / length)) * gw;

  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(padL, padT, gw, gh);

  const bands: [number, string][] = [
    [win.good, 'rgba(59,156,255,0.10)'],
    [win.great, 'rgba(53,211,93,0.12)'],
    [win.perfect, 'rgba(255,184,28,0.14)'],
    [win.marvelous, 'rgba(255,255,255,0.14)'],
  ];
  for (const [ms, col] of bands) {
    ctx.fillStyle = col;
    ctx.fillRect(padL, mid - ms * scale, gw, ms * scale * 2);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, mid + 0.5);
  ctx.lineTo(padL + gw, mid + 0.5);
  ctx.stroke();

  // misses
  ctx.strokeStyle = 'rgba(255,51,85,0.55)';
  ctx.beginPath();
  for (const hit of r.hits) {
    if (hit.judgement !== 'miss') continue;
    const x = Math.round(xAt(hit.t)) + 0.5;
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + gh);
  }
  ctx.stroke();

  // hits
  for (const hit of r.hits) {
    if (hit.judgement === 'miss') continue;
    const x = xAt(hit.t);
    const y = mid + Math.max(-win.good, Math.min(win.good, hit.offset)) * scale;
    ctx.fillStyle = JUDGE_COLORS[hit.judgement][1];
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }

  // life line
  if (r.life.length > 1) {
    ctx.beginPath();
    r.life.forEach(([t, life], i) => {
      const x = xAt(t);
      const y = padT + (1 - life) * gh;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = r.failed ? 'rgba(255,80,110,0.9)' : 'rgba(47,230,255,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.font = `700 10px ${FONT_UI}`;
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('EARLY', padL - 6, padT + 8);
  ctx.fillText('0ms', padL - 6, mid);
  ctx.fillText('LATE', padL - 6, padT + gh - 8);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(47,230,255,0.85)';
  ctx.fillText('— LIFE', padL, h - 4);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillText(`±${Math.round(win.good)}ms window`, padL + 60, h - 4);
}
