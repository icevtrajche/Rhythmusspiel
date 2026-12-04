/**
 * Small music-theory toolkit: note names, chords, voicings and the melody
 * mini-language used by the song definitions.
 */

const PITCH_CLASS: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

/** 'A4' → 69, 'C#5' → 73, 'Bb3' → 58 */
export function noteToMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name.trim());
  if (!m) throw new Error(`Bad note name: "${name}"`);
  const pc = PITCH_CLASS[m[1] + m[2]];
  return (Number(m[3]) + 1) * 12 + pc;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
};

export interface Chord {
  symbol: string;
  /** Pitch class of the root, 0–11. */
  root: number;
  /** Intervals above the root in semitones. */
  intervals: number[];
  /** Pitch class of the bass note (differs from root for slash chords). */
  bass: number;
}

/** Parses 'Am', 'F#m7', 'Bb', 'Gsus4', 'C/E' … */
export function parseChord(symbol: string): Chord {
  const m = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(symbol.trim());
  if (!m) throw new Error(`Bad chord: "${symbol}"`);
  const root = PITCH_CLASS[m[1]];
  const intervals = QUALITIES[m[2]];
  if (root === undefined || !intervals) throw new Error(`Unknown chord: "${symbol}"`);
  const bass = m[3] ? PITCH_CLASS[m[3]] : root;
  if (bass === undefined) throw new Error(`Bad slash bass in chord: "${symbol}"`);
  return { symbol, root, intervals, bass };
}

/** Places a pitch class in the octave window [low, low + 12). */
export function placePitchClass(pc: number, low: number): number {
  return low + ((((pc - low) % 12) + 12) % 12);
}

/**
 * Close voicing of a chord around `center`. Every chord tone is placed in the
 * window [center - 6, center + 6) so consecutive chords voice-lead smoothly.
 * Extra notes (when `size` exceeds the chord tones) double the lowest notes an
 * octave up.
 */
export function voiceChord(chord: Chord, center: number, size = 4): number[] {
  const low = center - 6;
  const pcs = [...new Set(chord.intervals.map((i) => (chord.root + i) % 12))];
  const notes = pcs.map((pc) => placePitchClass(pc, low)).sort((a, b) => a - b);
  let i = 0;
  while (notes.length < size) {
    notes.push(notes[i] + 12);
    i++;
  }
  return notes.slice(0, Math.max(size, 1)).sort((a, b) => a - b);
}

export interface MelodyNote {
  /** Start, in sixteenth-note steps from the start of the melody. */
  step: number;
  /** Length in steps. */
  len: number;
  midi: number;
}

export interface ParsedMelody {
  notes: MelodyNote[];
  totalSteps: number;
  /** Length of every bar that was closed with `|` (used for validation). */
  barLengths: number[];
}

/**
 * Melody mini-language. Whitespace separated tokens:
 *   `A5`      → A5 for an eighth note (2 steps)
 *   `C#6:3`   → C#6 for 3 sixteenth steps
 *   `r` / `r:4` → rest
 *   `~:4`     → extend the previous note by 4 steps (tie)
 *   `|`       → bar line (only used to validate that bars add up to 16)
 */
export function parseMelody(src: string): ParsedMelody {
  const notes: MelodyNote[] = [];
  const barLengths: number[] = [];
  let step = 0;
  let barStart = 0;
  for (const raw of src.split(/\s+/)) {
    const token = raw.trim();
    if (!token) continue;
    if (token === '|') {
      barLengths.push(step - barStart);
      barStart = step;
      continue;
    }
    const [name, lenStr] = token.split(':');
    const len = lenStr === undefined ? 2 : Number(lenStr);
    if (!Number.isFinite(len) || len <= 0) throw new Error(`Bad duration in "${token}"`);
    if (name === 'r') {
      step += len;
    } else if (name === '~') {
      const prev = notes[notes.length - 1];
      if (!prev) throw new Error('Tie without a previous note');
      prev.len += len;
      step += len;
    } else {
      notes.push({ step, len, midi: noteToMidi(name) });
      step += len;
    }
  }
  if (step > barStart) barLengths.push(step - barStart);
  return { notes, totalSteps: step, barLengths };
}
