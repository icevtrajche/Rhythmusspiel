export type SectionKind = 'intro' | 'verse' | 'build' | 'drop' | 'break' | 'outro';

export type InstrumentId =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'hat'
  | 'openhat'
  | 'crash'
  | 'riser'
  | 'impact'
  | 'bass'
  | 'pad'
  | 'stab'
  | 'arp'
  | 'lead'
  | 'lead2'
  | 'piano'
  | 'bell';

export interface MusicEvent {
  inst: InstrumentId;
  /** Start in sixteenth-note steps from the start of the song (may be fractional). */
  step: number;
  /** Gate length in steps. */
  len: number;
  /** MIDI pitch; 0 for unpitched drums. */
  midi: number;
  /** Velocity 0..1. */
  vel: number;
  /** Filter brightness 0..1 (used for build-up sweeps). */
  bright: number;
}

/** Arrangement building blocks a section can switch on. */
export type Layer =
  // drums
  | 'kick4'
  | 'kickHalf'
  | 'kickBreak'
  | 'clap'
  | 'snare'
  | 'snareHalf'
  | 'hat8'
  | 'hat16'
  | 'hatOff'
  | 'roll'
  | 'crash'
  | 'riser'
  | 'impact'
  | 'fill'
  | 'gapEnd'
  // bass
  | 'bassOff'
  | 'bassRoll'
  | 'bassOct'
  | 'bassPulse'
  | 'bassPulse16'
  | 'bassSus'
  | 'bassChip'
  // harmony
  | 'pad'
  | 'stabs'
  | 'gate'
  | 'piano'
  | 'pianoArp'
  // arps
  | 'arp16'
  | 'arp8'
  | 'arpChip'
  // melody
  | 'lead'
  | 'leadOct'
  | 'bell';

export interface SectionSpec {
  kind: SectionKind;
  bars: number;
  /** Key into SongSpec.progressions. */
  prog: string;
  /** Key into SongSpec.melodies. */
  melody?: string;
  /** Semitones added to the melody (e.g. -12 for a lower break). */
  transpose?: number;
  layers: Layer[];
  /** 0..1, used by the mixer and the chart generator. */
  energy: number;
}

export type StyleName =
  | 'hardcore'
  | 'kawaii'
  | 'jpop'
  | 'eurobeat'
  | 'speedcore'
  | 'synthwave'
  | 'chiptune'
  | 'darksynth'
  | 'tutorial';

export type JacketPattern =
  | 'stars'
  | 'hearts'
  | 'prism'
  | 'moon'
  | 'circuit'
  | 'grid'
  | 'pixels'
  | 'sun'
  | 'rings';

export interface SongSpec {
  id: string;
  title: string;
  artist: string;
  genre: string;
  bpm: number;
  style: StyleName;
  isNew?: boolean;
  /** Not shown in the song wheel (tutorial backing tracks). */
  hidden?: boolean;
  theme: {
    /** [primary, secondary, accent] */
    colors: [string, string, string];
    pattern: JacketPattern;
  };
  /** Named chord loops, one entry per bar ('C G' splits a bar in two). */
  progressions: Record<string, string[]>;
  /** Named melodies in the theory.ts mini-language. */
  melodies: Record<string, string>;
  sections: SectionSpec[];
  /** Index of the section the song-select preview starts from. */
  previewSection: number;
}

export interface ComposedSection {
  kind: SectionKind;
  startStep: number;
  endStep: number;
  energy: number;
}

export interface ComposedSong {
  id: string;
  bpm: number;
  style: StyleName;
  totalSteps: number;
  events: MusicEvent[];
  sections: ComposedSection[];
}
