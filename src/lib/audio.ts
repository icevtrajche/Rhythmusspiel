/**
 * Web Audio playback: music buffers on the audio clock, song previews, the
 * osu!-style fail slowdown, and little synthesized arcade UI sounds.
 */

export type SfxName = 'move' | 'select' | 'back' | 'toggle' | 'hit' | 'start' | 'fail' | 'clear' | 'multiplier';

export interface MusicHandle {
  /** AudioContext time at which buffer position `offset` is (scheduled to be) heard. */
  readonly startCtx: number;
  readonly offset: number;
  readonly rate: number;
  stop(fadeSec?: number): void;
  fadeTo(gain: number, seconds: number): void;
  /** Record-scratch style slowdown used when you fail. */
  slowDown(seconds: number): void;
}

export interface PlayOptions {
  /** Context time to start at (default: now). */
  when?: number;
  /** Offset into the buffer in seconds. */
  offset?: number;
  playbackRate?: number;
  loop?: { start: number; end: number };
  fadeIn?: number;
  gain?: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private sfx = new Map<SfxName, AudioBuffer>();
  private musicVolume = 0.8;
  private sfxVolume = 0.7;

  get context(): AudioContext | null {
    return this.ctx;
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture the first time. */
  async unlock(): Promise<AudioContext> {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.musicVolume;
      this.musicBus.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;
      this.sfxBus.connect(this.master);
      this.buildSfx(ctx);
    }
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* resumed later by the next gesture */
      }
    }
    return this.ctx;
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVolume = music;
    this.sfxVolume = sfx;
    const t = this.ctx?.currentTime ?? 0;
    this.musicBus?.gain.setTargetAtTime(music, t, 0.02);
    this.sfxBus?.gain.setTargetAtTime(sfx, t, 0.02);
  }

  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
  }

  createBuffer(left: Float32Array, right: Float32Array, sampleRate: number): AudioBuffer {
    const ctx = this.requireCtx();
    const buf = ctx.createBuffer(2, left.length, sampleRate);
    buf.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
    buf.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
    return buf;
  }

  /**
   * AudioContext time that is audible at the given performance.now() moment,
   * compensating for output latency where the browser tells us.
   */
  ctxTimeAt(perfMs: number): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
    if (ts && ts.contextTime && ts.performanceTime) {
      return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    }
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return ctx.currentTime - latency + (perfMs - performance.now()) / 1000;
  }

  playMusic(buffer: AudioBuffer, opts: PlayOptions = {}): MusicHandle {
    const ctx = this.requireCtx();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const rate = opts.playbackRate ?? 1;
    src.playbackRate.value = rate;
    if (opts.loop) {
      src.loop = true;
      src.loopStart = opts.loop.start;
      src.loopEnd = opts.loop.end;
    }
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 20000;
    const gain = ctx.createGain();
    const target = opts.gain ?? 1;
    const when = opts.when ?? ctx.currentTime + 0.02;
    if (opts.fadeIn && opts.fadeIn > 0) {
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(target, when + opts.fadeIn);
    } else {
      gain.gain.value = target;
    }
    src.connect(filter).connect(gain).connect(this.musicBus!);
    const offset = opts.offset ?? 0;
    src.start(when, offset);

    let stopped = false;
    const stopAt = (t: number) => {
      if (stopped) return;
      stopped = true;
      try {
        src.stop(t);
      } catch {
        /* already stopped */
      }
      src.onended = () => {
        src.disconnect();
        gain.disconnect();
      };
    };
    return {
      startCtx: when,
      offset,
      rate,
      stop(fadeSec = 0) {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        if (fadeSec > 0) gain.gain.linearRampToValueAtTime(0, now + fadeSec);
        stopAt(now + fadeSec + 0.02);
      },
      fadeTo(value: number, seconds: number) {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(value, now + seconds);
      },
      slowDown(seconds: number) {
        const now = ctx.currentTime;
        src.playbackRate.cancelScheduledValues(now);
        src.playbackRate.setValueAtTime(src.playbackRate.value, now);
        src.playbackRate.exponentialRampToValueAtTime(0.08, now + seconds);
        filter.frequency.setValueAtTime(18000, now);
        filter.frequency.exponentialRampToValueAtTime(250, now + seconds);
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + seconds);
        stopAt(now + seconds + 0.05);
      },
    };
  }

  playSfx(name: SfxName, volume = 1, when?: number): void {
    const ctx = this.ctx;
    const buf = this.sfx.get(name);
    if (!ctx || !buf || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(this.sfxBus!);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(when ?? ctx.currentTime);
  }

  private requireCtx(): AudioContext {
    if (!this.ctx) throw new Error('AudioEngine not unlocked yet');
    return this.ctx;
  }

  private buildSfx(ctx: AudioContext): void {
    const sr = ctx.sampleRate;
    for (const name of SFX_NAMES) {
      const data = synthSfx(name, sr);
      const buf = ctx.createBuffer(1, data.length, sr);
      buf.copyToChannel(data, 0);
      this.sfx.set(name, buf);
    }
  }
}

const SFX_NAMES: SfxName[] = ['move', 'select', 'back', 'toggle', 'hit', 'start', 'fail', 'clear', 'multiplier'];

function synthSfx(name: SfxName, sr: number): Float32Array<ArrayBuffer> {
  const len = (sec: number) => Math.max(1, Math.round(sec * sr));
  const out = new Float32Array(len(SFX_LENGTH[name]));
  let seed = 12345;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x3fffffff - 1;
  };
  /** Adds a tone gliding from f0 to f1 with an exponential decay. */
  const tone = (start: number, dur: number, f0: number, f1: number, amp: number, decay: number, shape: 'sine' | 'square' | 'tri' = 'sine') => {
    const s0 = len(start);
    const n = len(dur);
    let ph = 0;
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const p = i / n;
      const f = f0 * Math.pow(f1 / f0, p);
      ph += f / sr;
      const x = ph - Math.floor(ph);
      let v: number;
      if (shape === 'square') v = x < 0.5 ? 0.6 : -0.6;
      else if (shape === 'tri') v = 1 - 4 * Math.abs(x - 0.5);
      else v = Math.sin(2 * Math.PI * x);
      const atk = Math.min(1, i / (0.002 * sr));
      out[s0 + i] += v * amp * atk * Math.exp(-i / (decay * sr));
    }
  };
  switch (name) {
    case 'move':
      tone(0, 0.05, 1500, 1150, 0.35, 0.02, 'tri');
      break;
    case 'toggle':
      tone(0, 0.04, 1100, 1100, 0.3, 0.015, 'square');
      tone(0.045, 0.06, 1650, 1650, 0.3, 0.02, 'square');
      break;
    case 'select':
      tone(0, 0.08, 880, 880, 0.35, 0.05, 'tri');
      tone(0.07, 0.18, 1320, 1320, 0.35, 0.08, 'tri');
      tone(0.07, 0.18, 1760, 1760, 0.12, 0.06, 'sine');
      break;
    case 'back':
      tone(0, 0.07, 990, 990, 0.3, 0.04, 'tri');
      tone(0.06, 0.12, 660, 620, 0.3, 0.06, 'tri');
      break;
    case 'hit': {
      const n = len(0.03);
      for (let i = 0; i < n; i++) out[i] += noise() * 0.45 * Math.exp(-i / (0.004 * sr));
      tone(0, 0.03, 2400, 1800, 0.35, 0.006, 'sine');
      break;
    }
    case 'multiplier':
      [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(i * 0.045, 0.12, f, f, 0.25, 0.05, 'square'));
      break;
    case 'start': {
      const n = len(0.45);
      for (let i = 0; i < n; i++) {
        const p = i / n;
        out[i] += noise() * 0.25 * p * p;
      }
      [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(0.42, 0.6, f, f, 0.18, 0.25, 'tri'));
      tone(0.42, 0.6, 2093, 2093, 0.08, 0.15, 'sine');
      break;
    }
    case 'clear':
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(i * 0.09, 0.16, f, f, 0.25, 0.08, 'square'));
      [1046.5, 1318.5, 1568].forEach((f) => tone(0.4, 0.8, f, f, 0.15, 0.35, 'tri'));
      break;
    case 'fail':
      tone(0, 1.1, 440, 70, 0.4, 0.5, 'square');
      tone(0, 1.1, 446, 72, 0.25, 0.5, 'tri');
      break;
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.9) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / peak;
  return out;
}

const SFX_LENGTH: Record<SfxName, number> = {
  move: 0.06,
  toggle: 0.12,
  select: 0.3,
  back: 0.2,
  hit: 0.04,
  multiplier: 0.3,
  start: 1.1,
  clear: 1.3,
  fail: 1.2,
};

/** The app-wide audio engine. */
export const audio = new AudioEngine();
