/**
 * Procedural "CD jacket" art for each song, as an SVG string.
 */
import type { SongSpec } from './music/types';

let uid = 0;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function rand(seed: number): () => number {
  let a = seed | 0 || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return (a >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}

function patternLayer(spec: SongSpec, id: string): string {
  const [c1, c2, c3] = spec.theme.colors;
  const r = rand(hashString(spec.id));
  const parts: string[] = [];
  switch (spec.theme.pattern) {
    case 'stars':
      for (let i = 0; i < 26; i++) {
        const x = r() * 200;
        const y = r() * 200;
        const len = 10 + r() * 40;
        parts.push(
          `<line x1="${x}" y1="${y}" x2="${x - len * 0.4}" y2="${y - len}" stroke="${i % 3 ? '#fff' : c3}" stroke-width="${1 + r() * 2}" stroke-linecap="round" opacity="${0.4 + r() * 0.6}"/>`,
        );
      }
      parts.push(`<path d="M150 40 l6 16 17 1 -13 11 5 17 -15 -10 -15 10 5 -17 -13 -11 17 -1z" fill="${c3}" opacity="0.95"/>`);
      break;
    case 'hearts':
      for (let i = 0; i < 12; i++) {
        const x = r() * 200;
        const y = r() * 200;
        const s = 8 + r() * 22;
        const col = [c1, c2, c3][i % 3];
        parts.push(
          `<path transform="translate(${x} ${y}) scale(${s / 20})" d="M0 6 C0 0 -10 0 -10 6 C-10 12 0 16 0 20 C0 16 10 12 10 6 C10 0 0 0 0 6z" fill="${col}" opacity="${0.5 + r() * 0.5}"/>`,
        );
      }
      break;
    case 'prism':
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const col = [c1, c2, c3][i % 3];
        parts.push(
          `<polygon points="100,95 ${100 + Math.cos(a) * 160},${95 + Math.sin(a) * 160} ${100 + Math.cos(a + 0.35) * 160},${95 + Math.sin(a + 0.35) * 160}" fill="${col}" opacity="0.35"/>`,
        );
      }
      parts.push(`<polygon points="100,48 145,128 55,128" fill="none" stroke="#fff" stroke-width="4" opacity="0.9"/>`);
      parts.push(`<polygon points="100,62 132,120 68,120" fill="${c3}" opacity="0.35"/>`);
      break;
    case 'moon':
      parts.push(`<circle cx="140" cy="62" r="34" fill="url(#m${id})"/>`);
      for (let i = 0; i < 14; i++) {
        const y = 100 + r() * 90;
        const x = r() * 200;
        parts.push(`<line x1="${x}" y1="${y}" x2="${x + 30 + r() * 60}" y2="${y}" stroke="${i % 2 ? c2 : '#fff'}" stroke-width="${1 + r() * 2}" opacity="${0.4 + r() * 0.5}"/>`);
      }
      break;
    case 'circuit':
      for (let i = 0; i < 16; i++) {
        const x = Math.round(r() * 10) * 20;
        const y = Math.round(r() * 10) * 20;
        const horiz = r() > 0.5;
        const len = 20 + Math.round(r() * 3) * 20;
        parts.push(
          `<path d="M${x} ${y} ${horiz ? `h${len}` : `v${len}`}" stroke="${i % 4 ? c1 : c3}" stroke-width="2.5" fill="none" opacity="0.8"/><circle cx="${x}" cy="${y}" r="4" fill="${c3}"/>`,
        );
      }
      break;
    case 'pixels':
      for (let i = 0; i < 40; i++) {
        const x = Math.floor(r() * 12) * 16 + 4;
        const y = Math.floor(r() * 12) * 16 + 4;
        parts.push(`<rect x="${x}" y="${y}" width="12" height="12" fill="${[c1, c2, c3][i % 3]}" opacity="${0.35 + r() * 0.6}"/>`);
      }
      parts.push(`<polygon points="100,40 130,80 100,130 70,80" fill="${c3}" stroke="#fff" stroke-width="3" opacity="0.9"/>`);
      break;
    case 'grid':
    case 'sun': {
      parts.push(`<circle cx="100" cy="92" r="46" fill="url(#s${id})"/>`);
      for (let i = 0; i < 5; i++) parts.push(`<rect x="50" y="${96 + i * 9}" width="100" height="${2 + i}" fill="#120a24"/>`);
      parts.push(`<rect x="0" y="120" width="200" height="80" fill="#0b0618" opacity="0.85"/>`);
      for (let i = 0; i < 7; i++) {
        const y = 120 + Math.pow(i / 6, 2) * 80;
        parts.push(`<line x1="0" y1="${y}" x2="200" y2="${y}" stroke="${c2}" stroke-width="1.5" opacity="0.8"/>`);
      }
      for (let i = -6; i <= 6; i++) parts.push(`<line x1="${100 + i * 4}" y1="120" x2="${100 + i * 34}" y2="200" stroke="${c2}" stroke-width="1.5" opacity="0.8"/>`);
      break;
    }
    default:
      for (let i = 0; i < 5; i++) parts.push(`<circle cx="100" cy="100" r="${20 + i * 22}" fill="none" stroke="${i % 2 ? c1 : c2}" stroke-width="5" opacity="${0.8 - i * 0.12}"/>`);
  }
  return parts.join('');
}

/** Square jacket artwork. */
export function jacketSvg(spec: SongSpec, showTitle = true): string {
  const id = `j${++uid}`;
  const [c1, c2, c3] = spec.theme.colors;
  const title = esc(spec.title.toUpperCase());
  const size = title.length > 16 ? 14 : 17;
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(spec.title)} jacket">
<defs>
<linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset="0.55" stop-color="#0c0820"/><stop offset="1" stop-color="${c1}"/></linearGradient>
<radialGradient id="s${id}" cx="0.5" cy="0.2" r="0.9"><stop offset="0" stop-color="${c3}"/><stop offset="0.7" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>
<radialGradient id="m${id}" cx="0.35" cy="0.35" r="0.8"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="${c3}"/></radialGradient>
<linearGradient id="h${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.45"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.08"/><stop offset="0.46" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<rect width="200" height="200" fill="url(#g${id})"/>
${patternLayer(spec, id)}
<rect width="200" height="200" fill="url(#h${id})"/>
${
  showTitle
    ? `<rect x="0" y="152" width="200" height="48" fill="#06040f" opacity="0.72"/><text x="12" y="176" font-family="Arial Black, Arial, sans-serif" font-style="italic" font-weight="900" font-size="${size}" fill="#fff">${title}</text><text x="12" y="192" font-family="Trebuchet MS, sans-serif" font-size="10" fill="${c3}">${esc(spec.artist)}</text>`
    : ''
}
<rect x="1" y="1" width="198" height="198" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="2"/>
</svg>`;
}
