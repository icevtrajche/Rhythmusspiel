/**
 * Turns a SongSpec (sections + layers + chord loops + melodies) into a flat,
 * sorted list of MusicEvents. The synth renders these events into audio and the
 * chart generator turns them into notes, so the charts always follow the music.
 */
import { parseChord, parseMelody, placePitchClass, voiceChord } from './theory';
import type { Chord, MelodyNote } from './theory';
import type {
  ComposedSection,
  ComposedSong,
  InstrumentId,
  Layer,
  MusicEvent,
  SectionKind,
  SongSpec,
  StyleName,
} from './types';

export const STEPS_PER_BAR = 16;

type ArpPattern = 'up' | 'updown' | 'trance' | 'pulse';

interface ComposeProfile {
  /** Lowest MIDI note of the bass window. */
  bassLow: number;
  padCenter: number;
  stabCenter: number;
  arpCenter: number;
  pianoCenter: number;
  arpPattern: ArpPattern;
}

const PROFILES: Record<StyleName, ComposeProfile> = {
  hardcore: { bassLow: 33, padCenter: 64, stabCenter: 69, arpCenter: 79, pianoCenter: 64, arpPattern: 'trance' },
  speedcore: { bassLow: 31, padCenter: 63, stabCenter: 67, arpCenter: 79, pianoCenter: 62, arpPattern: 'up' },
  kawaii: { bassLow: 38, padCenter: 66, stabCenter: 71, arpCenter: 81, pianoCenter: 67, arpPattern: 'pulse' },
  jpop: { bassLow: 35, padCenter: 64, stabCenter: 68, arpCenter: 78, pianoCenter: 64, arpPattern: 'updown' },
  eurobeat: { bassLow: 33, padCenter: 64, stabCenter: 67, arpCenter: 76, pianoCenter: 62, arpPattern: 'up' },
  synthwave: { bassLow: 33, padCenter: 62, stabCenter: 65, arpCenter: 74, pianoCenter: 60, arpPattern: 'updown' },
  chiptune: { bassLow: 40, padCenter: 64, stabCenter: 67, arpCenter: 76, pianoCenter: 64, arpPattern: 'up' },
  darksynth: { bassLow: 31, padCenter: 60, stabCenter: 63, arpCenter: 72, pianoCenter: 58, arpPattern: 'trance' },
  tutorial: { bassLow: 36, padCenter: 62, stabCenter: 67, arpCenter: 74, pianoCenter: 60, arpPattern: 'up' },
};

const ARP_SEQUENCES: Record<ArpPattern, [number, number][]> = {
  // [tone index, octave]
  up: [
    [0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1],
  ],
  updown: [
    [0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [3, 0], [2, 0], [1, 0],
  ],
  trance: [
    [0, 0], [3, 0], [2, 0], [3, 0], [1, 0], [3, 0], [2, 0], [3, 0],
  ],
  pulse: [
    [0, 0], [0, 1], [1, 0], [0, 1], [2, 0], [0, 1], [1, 0], [0, 1],
  ],
};

interface ChordSlot {
  step: number;
  len: number;
  chord: Chord;
}

interface SectionCtx {
  start: number;
  bars: number;
  steps: number;
  kind: SectionKind;
  energy: number;
  slots: ChordSlot[];
  melody: MelodyNote[] | null;
  /** Loop length of the melody in steps (whole bars). */
  melodyLoop: number;
  transpose: number;
  profile: ComposeProfile;
  add: (inst: InstrumentId, step: number, len: number, midi: number, vel: number) => void;
}

function chordAt(c: SectionCtx, step: number): ChordSlot {
  for (let i = c.slots.length - 1; i >= 0; i--) {
    if (c.slots[i].step <= step + 1e-6) return c.slots[i];
  }
  return c.slots[0];
}

function bassMidi(c: SectionCtx, chord: Chord): number {
  return placePitchClass(chord.bass, c.profile.bassLow);
}

function eachBar(c: SectionCtx, fn: (barStart: number, barIndex: number) => void): void {
  for (let i = 0; i < c.bars; i++) fn(c.start + i * STEPS_PER_BAR, i);
}

function drumPattern(c: SectionCtx, inst: InstrumentId, steps: number[], vel: (s: number) => number): void {
  eachBar(c, (b) => {
    for (const s of steps) c.add(inst, b + s, 1, 0, vel(s));
  });
}

function bassPattern(
  c: SectionCtx,
  steps: number[],
  len: number,
  vel: (s: number, i: number) => number,
  offset: (i: number) => number = () => 0,
): void {
  eachBar(c, (b) => {
    steps.forEach((s, i) => {
      const slot = chordAt(c, b + s);
      c.add('bass', b + s, len, bassMidi(c, slot.chord) + offset(i), vel(s, i));
    });
  });
}

function arpLayer(c: SectionCtx, every: number, len: number, pattern: ArpPattern, size: number): void {
  const seq = ARP_SEQUENCES[pattern];
  for (let s = 0; s < c.steps; s += every) {
    const abs = c.start + s;
    const slot = chordAt(c, abs);
    const tones = voiceChord(slot.chord, c.profile.arpCenter, size);
    const idx = Math.round((abs - slot.step) / every) % seq.length;
    const [t, oct] = seq[idx];
    const midi = tones[t % tones.length] + 12 * oct;
    const onBeat = Math.abs(s % 4) < 1e-6;
    c.add('arp', abs, len, midi, onBeat ? 0.85 : 0.62);
  }
}

function melodyLayer(c: SectionCtx, inst: InstrumentId, shift: number, vel: number): void {
  if (!c.melody || c.melody.length === 0) return;
  for (let off = 0; off < c.steps; off += c.melodyLoop) {
    for (const n of c.melody) {
      const s = n.step + off;
      if (s >= c.steps) break;
      const len = Math.min(n.len, c.steps - s);
      c.add(inst, c.start + s, len, n.midi + c.transpose + shift, vel);
    }
  }
}

const GATE_MASK = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1];

const LAYERS: Record<Layer, (c: SectionCtx) => void> = {
  kick4: (c) => drumPattern(c, 'kick', [0, 4, 8, 12], (s) => (s === 0 ? 1 : 0.93)),
  kickHalf: (c) => drumPattern(c, 'kick', [0, 8], (s) => (s === 0 ? 1 : 0.9)),
  kickBreak: (c) =>
    eachBar(c, (b, i) => {
      const steps = i % 2 === 0 ? [0, 10] : [0, 6, 10];
      for (const s of steps) c.add('kick', b + s, 1, 0, s === 0 ? 1 : 0.88);
    }),
  clap: (c) => drumPattern(c, 'clap', [4, 12], () => 0.9),
  snare: (c) => drumPattern(c, 'snare', [4, 12], () => 0.92),
  snareHalf: (c) => drumPattern(c, 'snare', [8], () => 0.95),
  hat8: (c) =>
    drumPattern(c, 'hat', [0, 2, 4, 6, 8, 10, 12, 14], (s) => (s % 4 === 2 ? 0.8 : 0.5)),
  hat16: (c) =>
    drumPattern(
      c,
      'hat',
      Array.from({ length: 16 }, (_, i) => i),
      (s) => (s % 4 === 2 ? 0.7 : s % 2 === 0 ? 0.5 : 0.32),
    ),
  hatOff: (c) => drumPattern(c, 'openhat', [2, 6, 10, 14], () => 0.8),
  roll: (c) => {
    for (let bi = 0; bi < c.bars; bi++) {
      const rem = c.bars - bi;
      const b = c.start + bi * STEPS_PER_BAR;
      const steps: number[] = [];
      if (c.bars >= 4 && rem > c.bars / 2) {
        for (let s = 0; s < 16; s += 4) steps.push(s);
      } else if (rem > 2) {
        for (let s = 0; s < 16; s += 2) steps.push(s);
      } else if (rem === 2) {
        for (let s = 0; s < 16; s += 1) steps.push(s);
      } else {
        for (let s = 0; s < 12; s += 1) steps.push(s);
        for (let s = 12; s < 16; s += 0.5) steps.push(s);
      }
      for (const s of steps) {
        const p = (bi * 16 + s) / c.steps;
        c.add('snare', b + s, 0.5, 0, 0.3 + 0.65 * p);
      }
    }
  },
  crash: (c) => c.add('crash', c.start, 32, 0, 0.9),
  riser: (c) => c.add('riser', c.start, c.steps, 0, 0.85),
  impact: (c) => c.add('impact', c.start, 16, 0, 1),
  fill: (c) => {
    const end = c.start + c.steps;
    [4, 3, 2, 1].forEach((k, i) => c.add('snare', end - k, 1, 0, 0.55 + i * 0.13));
  },
  gapEnd: () => {
    /* handled after all layers are placed */
  },

  bassOff: (c) => bassPattern(c, [2, 6, 10, 14], 1.75, () => 0.92),
  bassRoll: (c) =>
    bassPattern(c, [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15], 0.9, (s) => (s % 4 === 2 ? 0.9 : 0.72)),
  bassOct: (c) =>
    bassPattern(
      c,
      [0, 2, 4, 6, 8, 10, 12, 14],
      1.7,
      (_s, i) => (i % 2 === 0 ? 0.95 : 0.82),
      (i) => (i % 2 === 1 ? 12 : 0),
    ),
  bassPulse: (c) => bassPattern(c, [0, 2, 4, 6, 8, 10, 12, 14], 1.6, (s) => (s % 4 === 0 ? 0.95 : 0.8)),
  bassPulse16: (c) =>
    bassPattern(
      c,
      Array.from({ length: 16 }, (_, i) => i),
      0.85,
      (s) => (s % 4 === 0 ? 0.95 : 0.72),
    ),
  bassSus: (c) => {
    for (const slot of c.slots) {
      c.add('bass', slot.step, slot.len - 0.25, bassMidi(c, slot.chord), 0.9);
    }
  },
  bassChip: (c) => {
    const offs = [0, 12, 7, 12, 0, 12, 7, 12];
    bassPattern(c, [0, 2, 4, 6, 8, 10, 12, 14], 1.7, (s) => (s % 4 === 0 ? 0.95 : 0.8), (i) => offs[i]);
  },

  pad: (c) => {
    for (const slot of c.slots) {
      for (const n of voiceChord(slot.chord, c.profile.padCenter, 4)) {
        c.add('pad', slot.step, slot.len, n, 0.7);
      }
    }
  },
  stabs: (c) =>
    eachBar(c, (b) => {
      for (const s of [2, 6, 10, 14]) {
        const slot = chordAt(c, b + s);
        for (const n of voiceChord(slot.chord, c.profile.stabCenter, 4)) c.add('stab', b + s, 1.5, n, 0.8);
      }
    }),
  gate: (c) =>
    eachBar(c, (b) => {
      GATE_MASK.forEach((on, s) => {
        if (!on) return;
        const slot = chordAt(c, b + s);
        for (const n of voiceChord(slot.chord, c.profile.stabCenter, 3)) c.add('stab', b + s, 0.8, n, 0.62);
      });
    }),
  piano: (c) => {
    for (const slot of c.slots) {
      const tones = voiceChord(slot.chord, c.profile.pianoCenter, 4);
      const bass = placePitchClass(slot.chord.bass, c.profile.pianoCenter - 21);
      const hits = slot.len >= 16 ? [0, 8] : [0];
      hits.forEach((h, i) => {
        const len = Math.min(8, slot.len - h);
        const vel = i === 0 ? 0.8 : 0.6;
        c.add('piano', slot.step + h, len, bass, vel);
        for (const n of tones) c.add('piano', slot.step + h, len, n, vel * 0.85);
      });
    }
  },
  pianoArp: (c) => {
    for (const slot of c.slots) {
      const t = voiceChord(slot.chord, c.profile.pianoCenter, 3);
      const bass = placePitchClass(slot.chord.bass, c.profile.pianoCenter - 21);
      const pattern = [bass, t[0], t[1], t[2], t[1] + 12, t[2], t[1], t[0]];
      for (let s = 0; s < slot.len; s += 2) {
        c.add('piano', slot.step + s, 2.5, pattern[(s / 2) % pattern.length], s === 0 ? 0.8 : 0.6);
      }
    }
  },

  arp16: (c) => arpLayer(c, 1, 0.9, c.profile.arpPattern, 4),
  arp8: (c) => arpLayer(c, 2, 1.8, c.profile.arpPattern, 4),
  arpChip: (c) => {
    for (let s = 0; s < c.steps; s += 0.5) {
      const abs = c.start + s;
      const slot = chordAt(c, abs);
      const tones = voiceChord(slot.chord, c.profile.arpCenter, 3);
      c.add('arp', abs, 0.5, tones[Math.round(s * 2) % 3], 0.55);
    }
  },

  lead: (c) => melodyLayer(c, 'lead', 0, 0.9),
  leadOct: (c) => melodyLayer(c, 'lead2', 12, 0.62),
  bell: (c) => melodyLayer(c, 'bell', 0, 0.75),
};

function brightFor(kind: SectionKind, energy: number, progress: number): number {
  switch (kind) {
    case 'build':
      return 0.3 + 0.7 * progress;
    case 'intro':
      return energy < 0.5 ? 0.55 : 0.85;
    case 'break':
      return 0.75;
    case 'outro':
      return 0.7;
    default:
      return 1;
  }
}

/** Steps silenced at the end of a section flagged with `gapEnd`. */
const GAP_STEPS = 4;
const GAP_KEEP: ReadonlySet<InstrumentId> = new Set(['riser', 'crash']);

export function composeSong(spec: SongSpec): ComposedSong {
  const profile = PROFILES[spec.style];
  const events: MusicEvent[] = [];
  const sections: ComposedSection[] = [];
  const gaps: [number, number][] = [];
  const melodies = new Map<string, { notes: MelodyNote[]; loop: number }>();
  for (const [name, src] of Object.entries(spec.melodies)) {
    const parsed = parseMelody(src);
    const loop = Math.max(STEPS_PER_BAR, Math.ceil(parsed.totalSteps / STEPS_PER_BAR) * STEPS_PER_BAR);
    melodies.set(name, { notes: parsed.notes, loop });
  }

  let start = 0;
  for (const sec of spec.sections) {
    const prog = spec.progressions[sec.prog];
    if (!prog) throw new Error(`${spec.id}: unknown progression "${sec.prog}"`);
    const steps = sec.bars * STEPS_PER_BAR;

    const slots: ChordSlot[] = [];
    for (let i = 0; i < sec.bars; i++) {
      const parts = prog[i % prog.length].split(/\s+/).filter(Boolean);
      const each = STEPS_PER_BAR / parts.length;
      parts.forEach((sym, k) => {
        slots.push({ step: start + i * STEPS_PER_BAR + k * each, len: each, chord: parseChord(sym) });
      });
    }

    let melody: MelodyNote[] | null = null;
    let melodyLoop = STEPS_PER_BAR;
    if (sec.melody) {
      const m = melodies.get(sec.melody);
      if (!m) throw new Error(`${spec.id}: unknown melody "${sec.melody}"`);
      melody = m.notes;
      melodyLoop = m.loop;
    }

    const sectionStart = start;
    const ctx: SectionCtx = {
      start,
      bars: sec.bars,
      steps,
      kind: sec.kind,
      energy: sec.energy,
      slots,
      melody,
      melodyLoop,
      transpose: sec.transpose ?? 0,
      profile,
      add: (inst, step, len, midi, vel) => {
        const progress = (step - sectionStart) / steps;
        events.push({ inst, step, len, midi, vel, bright: brightFor(sec.kind, sec.energy, progress) });
      },
    };

    for (const layer of sec.layers) LAYERS[layer](ctx);
    if (sec.layers.includes('gapEnd')) gaps.push([start + steps - GAP_STEPS, start + steps]);

    sections.push({ kind: sec.kind, startStep: start, endStep: start + steps, energy: sec.energy });
    start += steps;
  }

  let out = events;
  for (const [g0, g1] of gaps) {
    out = out.filter((e) => GAP_KEEP.has(e.inst) || e.step < g0 || e.step >= g1);
    for (const e of out) {
      if (!GAP_KEEP.has(e.inst) && e.step < g0 && e.step + e.len > g0) e.len = Math.max(0.25, g0 - e.step);
    }
  }
  out.sort((a, b) => a.step - b.step);

  return { id: spec.id, bpm: spec.bpm, style: spec.style, totalSteps: start, events: out, sections };
}

/** Seconds per sixteenth step at a tempo. */
export function stepSeconds(bpm: number): number {
  return 60 / bpm / 4;
}
