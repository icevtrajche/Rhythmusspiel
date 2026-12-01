/**
 * The song library. Every track is an original composition that the synth
 * renders in the browser. Melodies use the mini-language from theory.ts
 * (`NOTE:steps`, default 2 steps = an eighth note, `r` rest, `|` bar line).
 */
import type { Layer, SongSpec } from './types';

const DROP_HC: Layer[] = ['kick4', 'clap', 'hatOff', 'hat16', 'bassOff', 'stabs', 'arp16', 'lead', 'crash', 'impact'];
const BUILD: Layer[] = ['roll', 'riser', 'arp16', 'pad', 'gapEnd'];

const STARFALL: SongSpec = {
  id: 'starfall-overdrive',
  title: 'Starfall Overdrive',
  artist: 'DJ Kirameki',
  genre: 'Happy Hardcore',
  bpm: 174,
  style: 'hardcore',
  isNew: true,
  theme: { colors: ['#ff3fa4', '#4b2bff', '#ffe14d'], pattern: 'stars' },
  progressions: {
    drop: ['D', 'E', 'C#m', 'F#m', 'Bm', 'E', 'A', 'A'],
    verse: ['F#m', 'D', 'A', 'E'],
    build: ['D', 'E', 'F#m', 'F#m', 'D', 'E', 'E', 'E'],
    end: ['D', 'E', 'A', 'A'],
  },
  melodies: {
    hook: `F#5 A5 B5 A5 F#5 E5 F#5:4 | E5 G#5 B5:4 A5 G#5 E5:4 |
           C#6:3 B5:3 G#5 E5 G#5 B5:4 | A5 G#5 F#5:4 r C#5 E5 F#5 |
           F#5 A5 B5 A5 F#5 E5 D5:4 | E5 G#5 B5 C#6 B5 G#5 E6:4 |
           E6:3 C#6:3 A5 B5 C#6 E6:4 | A5:12 r:4`,
    verse: `C#5:4 A4 C#5 E5:4 C#5:4 | D5:4 F#5 E5 D5:4 A4:4 |
            C#5:4 E5 A5 G#5:4 E5:4 | B4:6 C#5 B4:4 r:4 |
            C#5:4 A4 C#5 F#5:4 E5:4 | F#5:4 A5 F#5 E5:4 D5:4 |
            E5:4 C#5 E5 A5:4 B5:4 | G#5:8 r:4 B4 C#5`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['pad', 'arp16'], energy: 0.25 },
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['kick4', 'hatOff', 'pad', 'arp16', 'bassSus'], energy: 0.45 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'clap', 'hatOff', 'hat16', 'bassOff', 'pad', 'lead'],
      energy: 0.6,
    },
    { kind: 'build', bars: 8, prog: 'build', layers: [...BUILD, 'bassSus'], energy: 0.7 },
    { kind: 'drop', bars: 16, prog: 'drop', melody: 'hook', layers: DROP_HC, energy: 1 },
    { kind: 'break', bars: 8, prog: 'drop', melody: 'hook', transpose: -12, layers: ['pad', 'piano', 'bell'], energy: 0.3 },
    { kind: 'build', bars: 4, prog: 'build', layers: BUILD, energy: 0.75 },
    { kind: 'drop', bars: 16, prog: 'drop', melody: 'hook', layers: [...DROP_HC, 'leadOct'], energy: 1 },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kick4', 'hatOff', 'pad', 'arp16', 'crash'], energy: 0.4 },
  ],
  previewSection: 4,
};

const SUGAR_RUSH: SongSpec = {
  id: 'sugar-rush-satellite',
  title: 'Sugar Rush Satellite',
  artist: 'Pastel Voltage',
  genre: 'Kawaii Hardcore',
  bpm: 180,
  style: 'kawaii',
  isNew: true,
  theme: { colors: ['#ff7ad9', '#46e6ff', '#fff27a'], pattern: 'hearts' },
  progressions: {
    drop: ['D', 'A', 'Bm', 'G', 'D', 'A', 'G', 'A'],
    verse: ['Bm', 'G', 'D', 'A'],
    build: ['G', 'A', 'Bm', 'Bm', 'G', 'A', 'A', 'A'],
    end: ['G', 'A', 'D', 'D'],
  },
  melodies: {
    hook: `A5 A5 F#5 A5 B5 A5 F#5 D5 | E5 E5 C#5 E5 A5:4 E5:4 |
           F#5 F#5 D5 F#5 B5 C#6 D6:4 | B5:3 A5:3 G5 B5:4 D6:4 |
           A5 A5 F#5 A5 D6 C#6 A5:4 | C#6 C#6 A5 C#6 E6:4 C#6:4 |
           D6:3 B5:3 G5 A5 B5 D6 B5 | A5:4 C#6:4 E6:6 r`,
    verse: `D5 F#5 B5 F#5 D5 F#5 B5:4 | D5 G5 B5 G5 D5 G5 B5:4 |
            A5 F#5 D5 F#5 A5 B5 A5:4 | E5:4 C#5:4 E5:4 A5:4`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'drop', melody: 'hook', layers: ['bell', 'pad'], energy: 0.25 },
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['kick4', 'hatOff', 'arp16', 'pad', 'bassOff'], energy: 0.5 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'clap', 'hat8', 'bassOff', 'pad', 'lead'],
      energy: 0.6,
    },
    { kind: 'build', bars: 8, prog: 'build', layers: BUILD, energy: 0.7 },
    { kind: 'drop', bars: 16, prog: 'drop', melody: 'hook', layers: [...DROP_HC, 'leadOct'], energy: 1 },
    {
      kind: 'break',
      bars: 8,
      prog: 'drop',
      melody: 'hook',
      transpose: -12,
      layers: ['pad', 'bell', 'pianoArp'],
      energy: 0.3,
    },
    { kind: 'build', bars: 4, prog: 'build', layers: BUILD, energy: 0.75 },
    { kind: 'drop', bars: 16, prog: 'drop', melody: 'hook', layers: [...DROP_HC, 'leadOct', 'gate'], energy: 1 },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kick4', 'hatOff', 'pad', 'arp8', 'crash'], energy: 0.4 },
  ],
  previewSection: 4,
};

const PRISM_HEART: SongSpec = {
  id: 'prism-heart',
  title: 'Prism Heart',
  artist: 'Sakura Circuit',
  genre: 'J-Core Nightcore',
  bpm: 168,
  style: 'jpop',
  isNew: true,
  theme: { colors: ['#7b5cff', '#ff6ec7', '#9ffcff'], pattern: 'prism' },
  progressions: {
    drop: ['A', 'B', 'G#m', 'C#m', 'A', 'B', 'E', 'E'],
    intro: ['A', 'B', 'G#m', 'C#m'],
    verse: ['C#m', 'A', 'E', 'B'],
    build: ['A', 'B', 'C#m', 'C#m', 'A', 'B', 'B', 'B'],
    end: ['A', 'B', 'E', 'E'],
  },
  melodies: {
    hook: `C#6:3 B5:3 A5 B5 C#6 E6:4 | D#6:3 C#6:3 B5 F#5:4 B5:4 |
           B5:3 G#5:3 B5 D#6 C#6 B5:4 | C#6:6 B5 G#5:4 E5:4 |
           A5 B5 C#6 E6 F#6:3 E6:3 C#6 | D#6 E6 F#6:4 D#6:4 B5:4 |
           G#6:3 F#6:3 E6 D#6 E6 B5:4 | E6:12 r:4`,
    verse: `E5:4 G#5:4 C#5:4 E5 F#5 | E5:4 C#5:4 A4:4 B4 C#5 |
            B4:4 E5:4 G#5:4 F#5 E5 | D#5:8 F#5:4 r:4`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'intro', layers: ['piano'], energy: 0.2 },
    { kind: 'intro', bars: 4, prog: 'intro', melody: 'hook', layers: ['piano', 'pad', 'bell'], energy: 0.35 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snare', 'hat8', 'bassOff', 'pianoArp', 'lead'],
      energy: 0.55,
    },
    { kind: 'build', bars: 8, prog: 'build', layers: [...BUILD, 'bassSus'], energy: 0.7 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'drop',
      melody: 'hook',
      layers: ['kick4', 'snare', 'hatOff', 'hat16', 'bassOff', 'stabs', 'arp16', 'lead', 'crash', 'impact'],
      energy: 1,
    },
    { kind: 'break', bars: 8, prog: 'drop', melody: 'hook', transpose: -12, layers: ['piano', 'pad', 'bell'], energy: 0.3 },
    { kind: 'build', bars: 4, prog: 'build', layers: BUILD, energy: 0.75 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'drop',
      melody: 'hook',
      layers: ['kick4', 'snare', 'hatOff', 'hat16', 'bassOff', 'stabs', 'arp16', 'lead', 'leadOct', 'crash', 'impact'],
      energy: 1,
    },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['piano', 'pad', 'crash'], energy: 0.25 },
  ],
  previewSection: 4,
};

const MOONLIT: SongSpec = {
  id: 'moonlit-velocity',
  title: 'Moonlit Velocity',
  artist: 'Hoshizora Express',
  genre: 'Eurobeat Nightcore',
  bpm: 172,
  style: 'eurobeat',
  isNew: true,
  theme: { colors: ['#2546c9', '#22d3ee', '#e0e7ff'], pattern: 'moon' },
  progressions: {
    drop: ['Dm', 'Bb', 'C', 'A', 'Dm', 'Bb', 'Gm', 'A'],
    verse: ['Dm', 'C', 'Bb', 'A'],
    build: ['Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'A', 'A'],
    end: ['Bb', 'C', 'Dm', 'Dm'],
  },
  melodies: {
    hook: `A5 D6 C6 D6 F6:4 E6 D6 | D6 F6 D6 Bb5 F5:4 Bb5:4 |
           C6 E6 G6 E6 C6:4 G5:4 | A5:4 C#6:4 E6:4 C#6:4 |
           F6 E6 D6 A5 D6 E6 F6:4 | G6 F6 D6 Bb5 D6:4 F6:4 |
           G6:3 F6:3 E6 D6 Bb5 G5:4 | A5 C#6 E6 G6 A6:8`,
    verse: `D5:4 F5 A5 D5:4 r:4 | C5:4 E5 G5 C5:4 r:4 |
            Bb4:4 D5 F5 Bb5:4 A5 G5 | A5:6 E5 C#5:4 E5:4`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['arp16', 'pad'], energy: 0.3 },
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['kick4', 'hat16', 'bassOct', 'arp16', 'pad'], energy: 0.55 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snare', 'hat16', 'hatOff', 'bassOct', 'pad', 'lead'],
      energy: 0.65,
    },
    { kind: 'build', bars: 8, prog: 'build', layers: ['kick4', ...BUILD, 'bassOct'], energy: 0.75 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'drop',
      melody: 'hook',
      layers: ['kick4', 'snare', 'hat16', 'hatOff', 'bassOct', 'stabs', 'arp16', 'lead', 'crash', 'impact'],
      energy: 1,
    },
    { kind: 'break', bars: 8, prog: 'drop', melody: 'hook', transpose: -12, layers: ['pad', 'pianoArp', 'bell'], energy: 0.35 },
    { kind: 'build', bars: 4, prog: 'build', layers: BUILD, energy: 0.75 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'drop',
      melody: 'hook',
      layers: ['kick4', 'snare', 'hat16', 'hatOff', 'bassOct', 'stabs', 'arp16', 'lead', 'leadOct', 'crash', 'impact'],
      energy: 1,
    },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kick4', 'hatOff', 'bassOct', 'pad', 'crash'], energy: 0.45 },
  ],
  previewSection: 4,
};

const OVERCLOCKED: SongSpec = {
  id: 'overclocked-dreams',
  title: 'Overclocked Dreams',
  artist: 'NEKO//OVERDRIVE',
  genre: 'Speedcore',
  bpm: 190,
  style: 'speedcore',
  isNew: true,
  theme: { colors: ['#ff2a4d', '#1a0033', '#ffb703'], pattern: 'circuit' },
  progressions: {
    drop: ['Em', 'C', 'G', 'D', 'Em', 'C', 'D', 'B'],
    verse: ['Em', 'C', 'G', 'D'],
    build: ['C', 'D', 'Em', 'Em', 'C', 'D', 'B', 'B'],
    end: ['C', 'D', 'Em', 'Em'],
  },
  melodies: {
    hook: `E6 B5 G5 B5 E6 F#6 G6:4 | E6 C6 G5 C6 E6 G6 E6:4 |
           D6 B5 G5 B5 D6 G6 F#6 D6 | F#6:1 E6:1 D6:1 C#6:1 D6:4 A5:4 F#5:4 |
           G6 F#6 E6 B5 G6 F#6 E6:4 | E6:1 F#6:1 G6:1 A6:1 G6 E6 C6:4 G5:4 |
           F#6 A6 F#6 D6 A5 D6 F#6:4 | D#6:1 E6:1 F#6:1 G6:1 F#6:4 D#6:4 B5:4`,
    verse: `E5 r E5 G5 B5 r A5 G5 | E5 r E5 G5 C6:4 B5:4 |
            D5 r D5 G5 B5 r A5 G5 | F#5:4 A5:4 D6:4 C6 A5`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['arp16', 'pad'], energy: 0.3 },
    { kind: 'intro', bars: 4, prog: 'drop', layers: ['kick4', 'hatOff', 'arp16', 'pad', 'bassRoll'], energy: 0.55 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'clap', 'hat16', 'bassRoll', 'pad', 'lead'],
      energy: 0.7,
    },
    { kind: 'build', bars: 8, prog: 'build', layers: [...BUILD, 'bassSus'], energy: 0.8 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'drop',
      melody: 'hook',
      layers: ['kick4', 'clap', 'hatOff', 'hat16', 'bassRoll', 'stabs', 'arp16', 'lead', 'crash', 'impact'],
      energy: 1,
    },
    { kind: 'break', bars: 8, prog: 'drop', melody: 'hook', transpose: -12, layers: ['pad', 'piano', 'bell'], energy: 0.35 },
    { kind: 'build', bars: 8, prog: 'build', layers: ['kick4', ...BUILD, 'bassSus'], energy: 0.85 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'drop',
      melody: 'hook',
      layers: ['kick4', 'clap', 'hatOff', 'hat16', 'bassRoll', 'stabs', 'arp16', 'lead', 'leadOct', 'crash', 'impact'],
      energy: 1,
    },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kick4', 'hatOff', 'pad', 'crash'], energy: 0.45 },
  ],
  previewSection: 4,
};

const NEON_PULSE: SongSpec = {
  id: 'neon-pulse',
  title: 'Neon Pulse',
  artist: 'Synthwave Engine',
  genre: 'Synthwave',
  bpm: 124,
  style: 'synthwave',
  theme: { colors: ['#ff2bd6', '#00e5ff', '#ffe600'], pattern: 'grid' },
  progressions: {
    chorus: ['Am', 'F', 'C', 'G'],
    verse: ['Am', 'Em', 'F', 'G'],
    build: ['F', 'G', 'Am', 'Am'],
    end: ['F', 'G', 'Am', 'Am'],
  },
  melodies: {
    chorus: `E5:4 A5:4 G5 E5 C5:4 | F5:4 A5:4 G5:4 F5 E5 |
             E5:4 G5:4 C6:6 B5 | B5:8 G5:4 D5:4 |
             E5:4 A5:4 B5 C6 B5 A5 | A5:4 C6:4 A5:4 F5:4 |
             G5:4 E5:4 G5 C6 E6:4 | D6:12 r:4`,
    verse: `A4:4 C5:4 E5:4 C5:4 | B4:4 E5:4 G5:4 E5:4 |
            C5:4 F5:4 A5:4 G5 F5 | D5:8 r:8`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'chorus', layers: ['pad', 'arp16'], energy: 0.25 },
    { kind: 'intro', bars: 4, prog: 'chorus', layers: ['kick4', 'hat8', 'bassPulse', 'pad', 'arp16'], energy: 0.45 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snare', 'hat8', 'bassPulse', 'pad', 'lead'],
      energy: 0.5,
    },
    {
      kind: 'drop',
      bars: 8,
      prog: 'chorus',
      melody: 'chorus',
      layers: ['kick4', 'snare', 'hat8', 'hatOff', 'bassPulse16', 'pad', 'arp16', 'lead', 'crash'],
      energy: 0.8,
    },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snare', 'hat8', 'bassPulse', 'pad', 'arp8', 'lead'],
      energy: 0.55,
    },
    { kind: 'build', bars: 4, prog: 'build', layers: [...BUILD, 'bassSus'], energy: 0.65 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'chorus',
      melody: 'chorus',
      layers: ['kick4', 'snare', 'hat16', 'hatOff', 'bassPulse16', 'pad', 'arp16', 'lead', 'leadOct', 'crash', 'impact'],
      energy: 0.9,
    },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kick4', 'hat8', 'pad', 'arp16', 'crash'], energy: 0.35 },
  ],
  previewSection: 3,
};

const CRYSTAL_VISION: SongSpec = {
  id: 'crystal-vision',
  title: 'Crystal Vision',
  artist: 'Chiptune Orchestra',
  genre: 'Chiptune',
  bpm: 150,
  style: 'chiptune',
  theme: { colors: ['#38bdf8', '#a78bfa', '#f0fdfa'], pattern: 'pixels' },
  progressions: {
    chorus: ['C', 'D', 'Bm', 'Em', 'C', 'D', 'G', 'G'],
    verse: ['G', 'Em', 'C', 'D'],
    bridge: ['Em', 'C', 'D', 'D'],
    end: ['C', 'D', 'G', 'G'],
  },
  melodies: {
    chorus: `G5 E5 G5 C6 B5 C6 E6:4 | F#5 D5 F#5 A5 D6 C6 A5:4 |
             B5 A5 F#5 D5 F#5 A5 B5:4 | G5:4 E5:4 B4:4 E5:4 |
             E6 D6 C6 G5 C6 D6 E6:4 | F#6 E6 D6 A5 D6 E6 F#6:4 |
             G6:3 F#6:3 D6 B5 D6 G6:4 | G6:12 r:4`,
    verse: `B4 D5 G5 D5 B4 D5 G5:4 | B4 E5 G5 E5 B4 E5 G5:4 |
            C5 E5 G5 E5 C6:4 B5:4 | A5:4 F#5:4 D5:4 F#5:4`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'verse', layers: ['arpChip', 'bassChip'], energy: 0.35 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snare', 'hat8', 'bassChip', 'arpChip', 'lead'],
      energy: 0.55,
    },
    {
      kind: 'drop',
      bars: 8,
      prog: 'chorus',
      melody: 'chorus',
      layers: ['kick4', 'snare', 'hat8', 'hatOff', 'bassChip', 'arpChip', 'lead', 'leadOct', 'crash'],
      energy: 0.85,
    },
    { kind: 'break', bars: 8, prog: 'bridge', layers: ['arpChip', 'bassSus', 'hat8'], energy: 0.35 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snare', 'hat16', 'bassChip', 'arpChip', 'lead'],
      energy: 0.6,
    },
    { kind: 'build', bars: 4, prog: 'bridge', layers: ['roll', 'arpChip', 'bassChip', 'gapEnd'], energy: 0.7 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'chorus',
      melody: 'chorus',
      layers: ['kick4', 'snare', 'hat16', 'hatOff', 'bassChip', 'arpChip', 'lead', 'leadOct', 'crash'],
      energy: 1,
    },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kick4', 'hat8', 'bassChip', 'arpChip', 'crash'], energy: 0.4 },
  ],
  previewSection: 2,
};

const MIDNIGHT_DRIVE: SongSpec = {
  id: 'midnight-drive',
  title: 'Midnight Drive',
  artist: 'Bass Theory',
  genre: 'Darksynth',
  bpm: 108,
  style: 'darksynth',
  theme: { colors: ['#7c3aed', '#f43f5e', '#fde68a'], pattern: 'sun' },
  progressions: {
    main: ['Cm', 'Ab', 'Eb', 'Bb'],
    verse: ['Cm', 'Cm', 'Ab', 'Bb'],
    end: ['Ab', 'Bb', 'Cm', 'Cm'],
  },
  melodies: {
    hook: `G5:6 Eb5 C5:4 D5 Eb5 | C6:6 Ab5 Eb5:4 F5 G5 |
           Bb5:6 G5 Eb5:4 F5 G5 | F5:8 D5:4 Bb4:4 |
           G5:4 C6:4 D6 Eb6 D6:4 | C6:4 Ab5:4 C6 Eb6 C6:4 |
           Bb5:4 G5:4 Bb5 Eb6 F6:4 | D6:12 r:4`,
    verse: `C5:8 Eb5:4 G5:4 | G5:8 F5:4 Eb5:4 | Eb5:8 C5:4 Ab4:4 | Bb4:16`,
  },
  sections: [
    { kind: 'intro', bars: 4, prog: 'main', layers: ['pad'], energy: 0.2 },
    { kind: 'intro', bars: 4, prog: 'main', layers: ['kickHalf', 'pad', 'arp16', 'bassSus'], energy: 0.35 },
    {
      kind: 'verse',
      bars: 8,
      prog: 'verse',
      melody: 'verse',
      layers: ['kick4', 'snareHalf', 'hat16', 'bassPulse', 'pad', 'lead'],
      energy: 0.5,
    },
    {
      kind: 'drop',
      bars: 8,
      prog: 'main',
      melody: 'hook',
      layers: ['kick4', 'snare', 'hat16', 'bassPulse16', 'pad', 'arp16', 'lead', 'crash'],
      energy: 0.8,
    },
    { kind: 'break', bars: 4, prog: 'main', layers: ['pad', 'arp8', 'bassSus'], energy: 0.3 },
    { kind: 'build', bars: 4, prog: 'main', layers: ['roll', 'riser', 'pad', 'arp16', 'gapEnd'], energy: 0.6 },
    {
      kind: 'drop',
      bars: 16,
      prog: 'main',
      melody: 'hook',
      layers: ['kick4', 'snare', 'clap', 'hat16', 'hatOff', 'bassPulse16', 'pad', 'arp16', 'lead', 'leadOct', 'crash', 'impact'],
      energy: 0.95,
    },
    { kind: 'outro', bars: 4, prog: 'end', layers: ['kickHalf', 'pad', 'arp8', 'crash'], energy: 0.3 },
  ],
  previewSection: 3,
};

/** 9-bar backing loop for the tutorial; bars 1–9 loop seamlessly. */
export const TUTORIAL_BEAT: SongSpec = {
  id: 'tutorial-beat',
  title: 'Tutorial Beat',
  artist: 'BeatDrop',
  genre: 'Practice',
  bpm: 100,
  style: 'tutorial',
  hidden: true,
  theme: { colors: ['#22d3ee', '#6366f1', '#f0abfc'], pattern: 'rings' },
  progressions: { main: ['Am', 'F', 'C', 'G'] },
  melodies: {},
  sections: [{ kind: 'verse', bars: 9, prog: 'main', layers: ['kick4', 'hat8', 'clap', 'bassOff', 'pad'], energy: 0.5 }],
  previewSection: 0,
};

/** Song-wheel order: slow to fast. */
export const SONG_SPECS: SongSpec[] = [
  MIDNIGHT_DRIVE,
  NEON_PULSE,
  CRYSTAL_VISION,
  PRISM_HEART,
  MOONLIT,
  STARFALL,
  SUGAR_RUSH,
  OVERCLOCKED,
];

export const ALL_SPECS: SongSpec[] = [...SONG_SPECS, TUTORIAL_BEAT];

export function findSpec(id: string): SongSpec | undefined {
  return ALL_SPECS.find((s) => s.id === id);
}
