import type { Lane } from './game/types';

export interface KeyBinding {
  /** KeyboardEvent.code (layout independent). */
  code: string;
  label: string;
}

export type NoteColorMode = 'rhythm' | 'lane';

export interface Settings {
  keys: [KeyBinding, KeyBinding, KeyBinding, KeyBinding];
  /** 1.0 (slow) … 8.0 (fast). */
  scrollSpeed: number;
  /** Positive values make notes arrive later (use if you hit late). */
  offsetMs: number;
  musicVolume: number;
  sfxVolume: number;
  hitSounds: boolean;
  noteColors: NoteColorMode;
  /** Background darkness 0..1. */
  bgDim: number;
  showUrBar: boolean;
  showFastSlow: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  keys: [
    { code: 'KeyD', label: 'D' },
    { code: 'KeyF', label: 'F' },
    { code: 'KeyJ', label: 'J' },
    { code: 'KeyK', label: 'K' },
  ],
  scrollSpeed: 2.5,
  offsetMs: 0,
  musicVolume: 0.8,
  sfxVolume: 0.7,
  hitSounds: true,
  noteColors: 'rhythm',
  bgDim: 0.35,
  showUrBar: true,
  showFastSlow: true,
};

/** Arrow keys always work too, DDR style. */
export const ARROW_CODES = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'] as const;

const SETTINGS_KEY = 'beatdrop.settings.v2';

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

export function loadSettings(): Settings {
  const d = DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return structuredClone(d);
    const s = JSON.parse(raw) as Partial<Settings>;
    const keys =
      Array.isArray(s.keys) &&
      s.keys.length === 4 &&
      s.keys.every((k) => k && typeof k.code === 'string' && typeof k.label === 'string')
        ? (s.keys as Settings['keys'])
        : structuredClone(d.keys);
    return {
      keys,
      scrollSpeed: clamp(s.scrollSpeed, 1, 8, d.scrollSpeed),
      offsetMs: Math.round(clamp(s.offsetMs, -200, 200, d.offsetMs)),
      musicVolume: clamp(s.musicVolume, 0, 1, d.musicVolume),
      sfxVolume: clamp(s.sfxVolume, 0, 1, d.sfxVolume),
      hitSounds: typeof s.hitSounds === 'boolean' ? s.hitSounds : d.hitSounds,
      noteColors: s.noteColors === 'lane' || s.noteColors === 'rhythm' ? s.noteColors : d.noteColors,
      bgDim: clamp(s.bgDim, 0, 0.9, d.bgDim),
      showUrBar: typeof s.showUrBar === 'boolean' ? s.showUrBar : d.showUrBar,
      showFastSlow: typeof s.showFastSlow === 'boolean' ? s.showFastSlow : d.showFastSlow,
    };
  } catch {
    return structuredClone(d);
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable (private mode) — settings just won't persist */
  }
}

export function laneForCode(settings: Settings, code: string): Lane | null {
  const i = settings.keys.findIndex((k) => k.code === code);
  if (i >= 0) return i as Lane;
  const a = (ARROW_CODES as readonly string[]).indexOf(code);
  return a >= 0 ? (a as Lane) : null;
}

/** Readable label for a key press while rebinding. */
export function keyLabel(code: string, key: string): string {
  const named: Record<string, string> = {
    Space: 'SPC',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ShiftLeft: 'LSHF',
    ShiftRight: 'RSHF',
    Semicolon: ';',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
  };
  if (named[code]) return named[code];
  if (/^Key[A-Z]$/.test(code)) return key.length === 1 ? key.toUpperCase() : code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `N${code.slice(6)}`;
  return key.length === 1 ? key.toUpperCase() : code.slice(0, 4).toUpperCase();
}

/** Keys that can't be bound (they drive the menus). */
export const RESERVED_CODES = new Set(['Escape', 'Enter', 'Tab', 'Backspace']);
