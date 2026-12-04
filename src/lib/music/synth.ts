/**
 * Offline software synthesizer. Renders a ComposedSong into stereo PCM in
 * blocks, voice by voice, with sidechain pumping, reverb, ping-pong delay and a
 * soft limiter. Pure TypeScript so it runs in a Web Worker (and in Node for
 * tests), deterministic for a given song.
 */
import { midiToFreq } from './theory';
import type { ComposedSong, InstrumentId, MusicEvent } from './types';

export const RENDER_SAMPLE_RATE = 44100;
const SR = RENDER_SAMPLE_RATE;
const BLOCK = 512;
const SUB = 32;
const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------- patches --

export interface Adsr {
  /** Attack time (s, linear). */
  a: number;
  /** Decay time constant (s) towards sustain. */
  d: number;
  /** Sustain level 0..1. */
  s: number;
  /** Release time constant (s). */
  r: number;
}

export type Wave = 'saw' | 'square' | 'tri' | 'sine';

export interface OscSpec {
  wave: Wave;
  semis?: number;
  cents?: number;
  level?: number;
  /** Pulse width for square waves (0..1). */
  pw?: number;
  /** Number of detuned copies (supersaw style). */
  unison?: number;
  /** Detune amount 0..1 for unison copies (1 ≈ ±11%). */
  detune?: number;
  /** Stereo spread 0..1 for unison copies. */
  spread?: number;
}

export interface FilterSpec {
  type: 'lp' | 'hp' | 'bp';
  cutoff: number;
  q: number;
  /** Extra cutoff (Hz) at the peak of the filter envelope. */
  env?: number;
  /** Filter envelope decay time constant (s). */
  decay?: number;
  /** Keyboard tracking 0..1. */
  track?: number;
}

export interface SynthPatch {
  kind: 'synth';
  osc: OscSpec[];
  filter?: FilterSpec;
  amp: Adsr;
  vibrato?: { rate: number; depth: number; delay: number };
  drive?: number;
  gain: number;
  rev?: number;
  dly?: number;
}

export interface FmPatch {
  kind: 'fm';
  ratio: number;
  /** Modulation index (radians). */
  index: number;
  indexDecay: number;
  ratio2?: number;
  index2?: number;
  index2Decay?: number;
  attack?: number;
  decay: number;
  sustain?: number;
  release: number;
  gain: number;
  rev?: number;
  dly?: number;
}

export interface KickPatch {
  f0: number;
  f1: number;
  pitchDecay: number;
  decay: number;
  click: number;
  drive: number;
  gain: number;
  wave?: 'sine' | 'tri';
}

export interface SnarePatch {
  tone: number;
  toneDecay: number;
  noiseDecay: number;
  noiseFreq: number;
  noiseQ: number;
  /** 0 = all noise, 1 = all tone. */
  toneMix: number;
  gain: number;
  rev?: number;
  /** Sample-and-hold rate (Hz) for crunchy chiptune noise. */
  crush?: number;
}

export interface ClapPatch {
  freq: number;
  decay: number;
  gain: number;
  rev?: number;
}

export interface HatPatch {
  decay: number;
  cutoff: number;
  gain: number;
  crush?: number;
  rev?: number;
}

export interface CrashPatch {
  decay: number;
  cutoff: number;
  gain: number;
  rev?: number;
}

export interface FxPatch {
  gain: number;
  rev?: number;
}

export interface StyleSound {
  kick: KickPatch;
  snare: SnarePatch;
  clap: ClapPatch;
  hat: HatPatch;
  openhat: HatPatch;
  crash: CrashPatch;
  riser: FxPatch;
  impact: FxPatch;
  bass: SynthPatch;
  pad: SynthPatch;
  stab: SynthPatch;
  arp: SynthPatch;
  lead: SynthPatch;
  lead2: SynthPatch;
  piano: FmPatch;
  bell: FmPatch;
  /** Depth 0..1 and release in beats. */
  sidechain: { depth: number; release: number };
  reverb: { room: number; damp: number; wet: number };
  /** Delay time in sixteenth steps. */
  delay: { steps: number; feedback: number; wet: number };
  master: number;
}

// ------------------------------------------------------------- utilities --

class Noise {
  private s: number;
  constructor(seed: number) {
    this.s = seed | 0 || 0x2545f491;
  }
  /** Uniform in [-1, 1). */
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x;
    return (x | 0) / 2147483648;
  }
}

/** Topology-preserving-transform state variable filter. */
class Svf {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;

  set(fc: number, q: number): void {
    const f = fc < 20 ? 20 : fc > SR * 0.45 ? SR * 0.45 : fc;
    const g = Math.tan((Math.PI * f) / SR);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  /** Returns lowpass; `bp`/`hp` read the last band/high outputs. */
  process(x: number, mode: number): number {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    if (mode === 0) return v2;
    if (mode === 2) return v1;
    return x - this.k * v1 - v2;
  }
}

const FILTER_MODE = { lp: 0, hp: 1, bp: 2 } as const;
const WAVE_ID: Record<Wave, number> = { saw: 0, square: 1, tri: 2, sine: 3 };

function blep(t: number, dt: number): number {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

/** tanh-like soft clipper. */
function softclip(x: number): number {
  if (x <= -3) return -1;
  if (x >= 3) return 1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Voices stop once their envelope falls below this (≈ -60 dB). */
const SILENCE = 2e-3;

const SINE_SIZE = 4096;
const SINE = new Float32Array(SINE_SIZE + 1);
for (let i = 0; i <= SINE_SIZE; i++) SINE[i] = Math.sin((i / SINE_SIZE) * TWO_PI);

/** sin(2π·x) for any x, via table lookup with linear interpolation. */
function sin01(x: number): number {
  const p = (x - Math.floor(x)) * SINE_SIZE;
  const i = p | 0;
  const a = SINE[i];
  return a + (SINE[i + 1] - a) * (p - i);
}

function decayMul(seconds: number): number {
  return seconds <= 0 ? 0 : Math.exp(-1 / (seconds * SR));
}

// ---------------------------------------------------------------- voices --

/** Output buses. */
const BUS_DRY = 0; // drums & fx, not ducked
const BUS_DUCK = 1; // music, sidechained to the kick

const INSTRUMENTS: InstrumentId[] = [
  'kick', 'snare', 'clap', 'hat', 'openhat', 'crash', 'riser', 'impact',
  'bass', 'pad', 'stab', 'arp', 'lead', 'lead2', 'piano', 'bell',
];
const INST_INDEX = new Map<InstrumentId, number>(INSTRUMENTS.map((id, i) => [id, i]));

interface Voice {
  alive: boolean;
  /** Adds samples [from, to) into l/r. */
  render(l: Float32Array, r: Float32Array, from: number, to: number): void;
}

/** Scratch buffers for oscillator sums (rendering is single-threaded). */
const OSC_L = new Float32Array(SUB);
const OSC_R = new Float32Array(SUB);

class SynthVoice implements Voice {
  alive = true;

  private readonly cnt: number;
  private readonly phase: Float64Array;
  private readonly inc: Float64Array;
  private readonly wave: Int8Array;
  private readonly pw: Float64Array;
  private readonly gl: Float64Array;
  private readonly gr: Float64Array;
  private readonly stereo: boolean;

  private n = 0;
  private env = 0;
  private readonly gate: number;
  private readonly atk: number;
  private readonly dMul: number;
  private readonly sus: number;
  private readonly rMul: number;
  private readonly gain: number;
  private readonly drive: number;

  private readonly filterMode: number;
  private readonly fBase: number;
  private readonly fEnvAmt: number;
  private readonly fSubMul: number;
  private readonly fq: number;
  private fEnv = 1;
  private ic1L = 0;
  private ic2L = 0;
  private ic1R = 0;
  private ic2R = 0;

  private readonly vibRate: number;
  private readonly vibDepth: number;
  private readonly vibDelay: number;

  constructor(p: SynthPatch, e: MusicEvent, sps: number, seed: number) {
    const f = midiToFreq(e.midi);
    const rng = new Noise(seed);

    const inc: number[] = [];
    const wave: number[] = [];
    const pw: number[] = [];
    const gl: number[] = [];
    const gr: number[] = [];
    const phase: number[] = [];
    let stereo = false;
    for (const o of p.osc) {
      const u = Math.max(1, o.unison ?? 1);
      const det = o.detune ?? 0;
      const spread = o.spread ?? 0;
      const level = (o.level ?? 1) / Math.sqrt(u);
      const of = f * Math.pow(2, ((o.semis ?? 0) + (o.cents ?? 0) / 100) / 12);
      for (let i = 0; i < u; i++) {
        const x = u === 1 ? 0 : (i / (u - 1)) * 2 - 1;
        const off = Math.sign(x) * Math.pow(Math.abs(x), 1.4) * 0.11 * det;
        inc.push((of * (1 + off)) / SR);
        wave.push(WAVE_ID[o.wave]);
        pw.push(o.pw ?? 0.5);
        const pan = x * spread;
        if (pan !== 0) stereo = true;
        const ang = ((pan + 1) * Math.PI) / 4;
        const lv = (u > 1 && x !== 0 ? 0.85 : 1) * level * Math.SQRT2;
        gl.push(Math.cos(ang) * lv);
        gr.push(Math.sin(ang) * lv);
        phase.push(u > 1 ? (rng.next() + 1) / 2 : 0);
      }
    }
    this.cnt = inc.length;
    this.inc = Float64Array.from(inc);
    this.wave = Int8Array.from(wave);
    this.pw = Float64Array.from(pw);
    this.gl = Float64Array.from(gl);
    this.gr = Float64Array.from(gr);
    this.phase = Float64Array.from(phase);
    this.stereo = stereo;

    this.gate = Math.max(1, Math.round(e.len * sps));
    this.atk = Math.max(1, Math.round(p.amp.a * SR));
    this.dMul = decayMul(p.amp.d);
    this.sus = p.amp.s;
    this.rMul = decayMul(Math.max(0.004, p.amp.r));
    this.gain = p.gain * Math.pow(e.vel, 1.3);
    this.drive = p.drive ?? 0;

    if (p.filter) {
      const fl = p.filter;
      this.filterMode = FILTER_MODE[fl.type];
      const key = Math.pow(f / 261.63, fl.track ?? 0);
      const bright = Math.pow(2, (e.bright - 1) * 4);
      this.fBase = fl.cutoff * key * bright;
      this.fEnvAmt = (fl.env ?? 0) * bright;
      this.fSubMul = Math.pow(decayMul(fl.decay ?? 0.2), SUB);
      this.fq = fl.q;
    } else {
      this.filterMode = -1;
      this.fBase = 0;
      this.fEnvAmt = 0;
      this.fSubMul = 1;
      this.fq = 0.7;
    }

    this.vibRate = p.vibrato?.rate ?? 0;
    this.vibDepth = p.vibrato?.depth ?? 0;
    this.vibDelay = p.vibrato?.delay ?? 0;
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    const { cnt, phase, inc, wave, pw, gl, gr, stereo, gain, drive, filterMode, gate, atk, sus, dMul, rMul } = this;
    const oL = OSC_L;
    const oR = OSC_R;
    let n = this.n;
    let env = this.env;
    let ic1L = this.ic1L;
    let ic2L = this.ic2L;
    let ic1R = this.ic1R;
    let ic2R = this.ic2R;

    for (let s0 = from; s0 < to; s0 += SUB) {
      const m = Math.min(SUB, to - s0);
      let vib = 1;
      if (this.vibDepth > 0) {
        const t = n / SR;
        if (t > this.vibDelay) {
          const fade = Math.min(1, (t - this.vibDelay) / 0.3);
          vib = Math.pow(2, (this.vibDepth * fade * sin01(this.vibRate * t)) / 12);
        }
      }
      let a1 = 0;
      let a2 = 0;
      let a3 = 0;
      let k = 1;
      if (filterMode >= 0) {
        let fc = this.fBase + this.fEnvAmt * this.fEnv;
        fc = fc < 20 ? 20 : fc > SR * 0.45 ? SR * 0.45 : fc;
        const g = Math.tan((Math.PI * fc) / SR);
        k = 1 / this.fq;
        a1 = 1 / (1 + g * (g + k));
        a2 = g * a1;
        a3 = g * a2;
        this.fEnv *= this.fSubMul;
      }

      // Oscillators, one at a time over the sub-block (keeps the loops tight).
      for (let j = 0; j < m; j++) {
        oL[j] = 0;
        oR[j] = 0;
      }
      for (let o = 0; o < cnt; o++) {
        const dt = inc[o] * vib;
        const gL = gl[o];
        const gR = gr[o];
        let ph = phase[o];
        switch (wave[o]) {
          case 0:
            for (let j = 0; j < m; j++) {
              ph += dt;
              if (ph >= 1) ph -= 1;
              let v = 2 * ph - 1;
              if (ph < dt) {
                const t = ph / dt;
                v -= t + t - t * t - 1;
              } else if (ph > 1 - dt) {
                const t = (ph - 1) / dt;
                v -= t * t + t + t + 1;
              }
              oL[j] += v * gL;
              oR[j] += v * gR;
            }
            break;
          case 1: {
            const w = pw[o];
            for (let j = 0; j < m; j++) {
              ph += dt;
              if (ph >= 1) ph -= 1;
              let v = ph < w ? 1 : -1;
              v += blep(ph, dt);
              let t2 = ph - w;
              if (t2 < 0) t2 += 1;
              v -= blep(t2, dt);
              oL[j] += v * gL;
              oR[j] += v * gR;
            }
            break;
          }
          case 2:
            for (let j = 0; j < m; j++) {
              ph += dt;
              if (ph >= 1) ph -= 1;
              const v = 1 - 4 * Math.abs(ph - 0.5);
              oL[j] += v * gL;
              oR[j] += v * gR;
            }
            break;
          default:
            for (let j = 0; j < m; j++) {
              ph += dt;
              if (ph >= 1) ph -= 1;
              const v = sin01(ph);
              oL[j] += v * gL;
              oR[j] += v * gR;
            }
        }
        phase[o] = ph;
      }

      // Envelope, drive, filter → add into the output.
      for (let j = 0; j < m; j++) {
        if (n >= gate) env *= rMul;
        else if (n < atk) env = (n + 1) / atk;
        else env = sus + (env - sus) * dMul;
        n++;
        let xl = oL[j];
        let xr = stereo ? oR[j] : xl;
        if (drive > 0) {
          xl = softclip(xl * drive);
          if (stereo) xr = softclip(xr * drive);
          else xr = xl;
        }
        if (filterMode >= 0) {
          let v3 = xl - ic2L;
          let v1 = a1 * ic1L + a2 * v3;
          let v2 = ic2L + a2 * ic1L + a3 * v3;
          ic1L = 2 * v1 - ic1L;
          ic2L = 2 * v2 - ic2L;
          xl = filterMode === 0 ? v2 : filterMode === 2 ? v1 : xl - k * v1 - v2;
          if (stereo) {
            v3 = xr - ic2R;
            v1 = a1 * ic1R + a2 * v3;
            v2 = ic2R + a2 * ic1R + a3 * v3;
            ic1R = 2 * v1 - ic1R;
            ic2R = 2 * v2 - ic2R;
            xr = filterMode === 0 ? v2 : filterMode === 2 ? v1 : xr - k * v1 - v2;
          } else {
            xr = xl;
          }
        }
        const g = env * gain;
        L[s0 + j] += xl * g;
        R[s0 + j] += xr * g;
      }
    }

    this.n = n;
    this.env = env;
    this.ic1L = ic1L;
    this.ic2L = ic2L;
    this.ic1R = ic1R;
    this.ic2R = ic2R;
    if (n >= gate && env < SILENCE) this.alive = false;
  }
}

class FmVoice implements Voice {
  alive = true;
  private pc = 0;
  private pm = 0;
  private pm2 = 0;
  private readonly incC: number;
  private readonly incM: number;
  private readonly incM2: number;
  private idx: number;
  private idx2: number;
  private readonly idxMul: number;
  private readonly idx2Mul: number;
  private n = 0;
  private env = 0;
  private readonly gate: number;
  private readonly atk: number;
  private readonly dMul: number;
  private readonly sus: number;
  private readonly rMul: number;
  private readonly gl: number;
  private readonly gr: number;

  constructor(p: FmPatch, e: MusicEvent, sps: number) {
    const f = midiToFreq(e.midi);
    this.incC = f / SR;
    this.incM = (f * p.ratio) / SR;
    this.incM2 = (f * (p.ratio2 ?? 1)) / SR;
    const bright = 0.4 + 0.6 * e.bright;
    this.idx = (p.index * bright) / TWO_PI;
    this.idx2 = ((p.index2 ?? 0) * bright) / TWO_PI;
    this.idxMul = decayMul(p.indexDecay);
    this.idx2Mul = decayMul(p.index2Decay ?? 0.05);
    this.gate = Math.max(1, Math.round(e.len * sps));
    this.atk = Math.max(1, Math.round((p.attack ?? 0.002) * SR));
    this.dMul = decayMul(p.decay);
    this.sus = p.sustain ?? 0;
    this.rMul = decayMul(p.release);
    const pan = Math.max(-0.45, Math.min(0.45, (e.midi - 64) / 40));
    const ang = ((pan + 1) * Math.PI) / 4;
    const gain = p.gain * Math.pow(e.vel, 1.3) * Math.SQRT2;
    this.gl = Math.cos(ang) * gain;
    this.gr = Math.sin(ang) * gain;
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    const { incC, incM, incM2, idxMul, idx2Mul, gate, atk, sus, dMul, rMul, gl, gr } = this;
    let { pc, pm, pm2, idx, idx2, n, env } = this;
    for (let i = from; i < to; i++) {
      if (n >= gate) env *= rMul;
      else if (n < atk) env = (n + 1) / atk;
      else env = sus + (env - sus) * dMul;
      n++;
      let mod = sin01(pm) * idx;
      if (idx2 > 1e-4) {
        mod += sin01(pm2) * idx2;
        idx2 *= idx2Mul;
      }
      const y = sin01(pc + mod) * env;
      pc += incC;
      if (pc >= 1) pc -= 1;
      pm += incM;
      if (pm >= 1) pm -= 1;
      pm2 += incM2;
      if (pm2 >= 1) pm2 -= 1;
      idx *= idxMul;
      L[i] += y * gl;
      R[i] += y * gr;
    }
    this.pc = pc;
    this.pm = pm;
    this.pm2 = pm2;
    this.idx = idx;
    this.idx2 = idx2;
    this.n = n;
    this.env = env;
    if ((n >= gate || sus === 0) && env < SILENCE && n > atk) this.alive = false;
  }
}

class KickVoice implements Voice {
  alive = true;
  private n = 0;
  private phase = 0;
  private pe = 1;
  private ae = 1;
  private ce = 1;
  private readonly p: KickPatch;
  private readonly pMul: number;
  private readonly aMul: number;
  private readonly cMul: number;
  private readonly atk = Math.round(0.0012 * SR);
  private readonly gain: number;
  private readonly noise: Noise;
  private readonly lp = new Svf();
  private readonly tri: boolean;

  constructor(p: KickPatch, e: MusicEvent, seed: number) {
    this.p = p;
    this.pMul = decayMul(p.pitchDecay);
    this.aMul = decayMul(p.decay);
    this.cMul = decayMul(0.004);
    this.gain = p.gain * Math.pow(e.vel, 1.2);
    this.noise = new Noise(seed);
    this.lp.set(p.drive > 2 ? 6500 : 12000, 0.7);
    this.tri = p.wave === 'tri';
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    const { f0, f1, click, drive } = this.p;
    for (let i = from; i < to; i++) {
      const freq = f1 + (f0 - f1) * this.pe;
      this.pe *= this.pMul;
      this.phase += freq / SR;
      if (this.phase >= 1) this.phase -= 1;
      const v = this.tri ? 1 - 4 * Math.abs(this.phase - 0.5) : sin01(this.phase);
      let amp: number;
      if (this.n < this.atk) amp = this.n / this.atk;
      else {
        amp = this.ae;
        this.ae *= this.aMul;
      }
      this.n++;
      let x = v * amp;
      if (this.ce > 1e-4) {
        x += click * this.ce * this.noise.next();
        this.ce *= this.cMul;
      }
      if (drive > 1) x = softclip(x * drive) * (1 + 0.15 / drive);
      x = this.lp.process(x, 0) * this.gain;
      L[i] += x;
      R[i] += x;
    }
    if (this.n > this.atk && this.ae < SILENCE) this.alive = false;
  }
}

class SnareVoice implements Voice {
  alive = true;
  private n = 0;
  private phase = 0;
  private te = 1;
  private ne = 1;
  private pe = 0.6;
  private readonly peMul = decayMul(0.008);
  private held = 0;
  private readonly p: SnarePatch;
  private readonly teMul: number;
  private readonly neMul: number;
  private readonly tone: number;
  private readonly hold: number;
  private readonly gain: number;
  private readonly noise: Noise;
  private readonly bp = new Svf();

  constructor(p: SnarePatch, e: MusicEvent, seed: number) {
    this.p = p;
    const pf = Math.pow(2, (e.bright - 1) * 0.6);
    this.tone = p.tone * pf;
    this.teMul = decayMul(p.toneDecay);
    this.neMul = decayMul(p.noiseDecay);
    this.hold = p.crush ? Math.max(1, Math.round(SR / p.crush)) : 1;
    this.gain = p.gain * Math.pow(e.vel, 1.2);
    this.noise = new Noise(seed);
    this.bp.set(p.noiseFreq * pf, p.noiseQ);
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    const mix = this.p.toneMix;
    const hold = this.hold;
    for (let i = from; i < to; i++) {
      const f = this.tone * (1 + this.pe);
      this.pe *= this.peMul;
      this.phase += f / SR;
      if (this.phase >= 1) this.phase -= 1;
      if (hold === 1 || this.n % hold === 0) this.held = this.noise.next();
      const tone = sin01(this.phase) * this.te;
      const nz = this.bp.process(this.held, 2) * this.ne * 2.2;
      this.te *= this.teMul;
      this.ne *= this.neMul;
      const atk = this.n < 40 ? this.n / 40 : 1;
      this.n++;
      const x = (tone * mix + nz * (1 - mix)) * this.gain * atk;
      L[i] += x;
      R[i] += x;
    }
    if (this.te < SILENCE && this.ne < SILENCE) this.alive = false;
  }
}

class ClapVoice implements Voice {
  alive = true;
  private n = 0;
  private readonly gain: number;
  private readonly tailMul: number;
  private tail = 0.7;
  private readonly nl: Noise;
  private readonly nr: Noise;
  private readonly bl = new Svf();
  private readonly br = new Svf();

  constructor(p: ClapPatch, e: MusicEvent, seed: number) {
    this.gain = p.gain * Math.pow(e.vel, 1.2) * 2.5;
    this.tailMul = decayMul(p.decay);
    this.nl = new Noise(seed);
    this.nr = new Noise(seed * 7 + 13);
    this.bl.set(p.freq, 1.3);
    this.br.set(p.freq * 1.07, 1.3);
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    for (let i = from; i < to; i++) {
      const t = this.n / SR;
      let env = 0;
      if (t < 0.03) {
        env = Math.exp(-t / 0.0055);
        if (t >= 0.011) env = Math.max(env, Math.exp(-(t - 0.011) / 0.0055));
        if (t >= 0.022) env = Math.max(env, Math.exp(-(t - 0.022) / 0.0055));
      }
      if (t >= 0.022) {
        env = Math.max(env, this.tail);
        this.tail *= this.tailMul;
      }
      this.n++;
      const g = env * this.gain;
      L[i] += this.bl.process(this.nl.next(), 2) * g;
      R[i] += this.br.process(this.nr.next(), 2) * g;
    }
    if (this.n / SR > 0.03 && this.tail < SILENCE) this.alive = false;
  }
}

class HatVoice implements Voice {
  alive = true;
  private n = 0;
  private env = 1;
  private held = 0;
  private readonly mul: number;
  private readonly gain: number;
  private readonly hold: number;
  private readonly noise: Noise;
  private readonly hp = new Svf();
  private readonly pan: number;

  constructor(p: HatPatch, e: MusicEvent, seed: number, pan: number) {
    this.mul = decayMul(p.decay);
    this.gain = p.gain * Math.pow(e.vel, 1.4);
    this.hold = p.crush ? Math.max(1, Math.round(SR / p.crush)) : 1;
    this.noise = new Noise(seed);
    this.hp.set(p.cutoff, 0.9);
    this.pan = pan;
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    const gl = this.gain * (1 - this.pan);
    const gr = this.gain * (1 + this.pan);
    const hold = this.hold;
    for (let i = from; i < to; i++) {
      if (hold === 1 || this.n % hold === 0) this.held = this.noise.next();
      const atk = this.n < 20 ? this.n / 20 : 1;
      const x = this.hp.process(this.held, 1) * this.env * atk;
      this.env *= this.mul;
      this.n++;
      L[i] += x * gl;
      R[i] += x * gr;
    }
    if (this.env < SILENCE) this.alive = false;
  }
}

class CrashVoice implements Voice {
  alive = true;
  private n = 0;
  private env = 1;
  private readonly mul: number;
  private readonly gain: number;
  private readonly nl: Noise;
  private readonly nr: Noise;
  private readonly hl = new Svf();
  private readonly hr = new Svf();

  constructor(p: CrashPatch, e: MusicEvent, seed: number) {
    this.mul = decayMul(p.decay);
    this.gain = p.gain * e.vel;
    this.nl = new Noise(seed);
    this.nr = new Noise(seed * 3 + 7);
    this.hl.set(p.cutoff, 0.8);
    this.hr.set(p.cutoff * 1.1, 0.8);
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    for (let i = from; i < to; i++) {
      const atk = this.n < 80 ? this.n / 80 : 1;
      const g = this.env * atk * this.gain;
      this.env *= this.mul;
      this.n++;
      L[i] += this.hl.process(this.nl.next(), 1) * g;
      R[i] += this.hr.process(this.nr.next(), 1) * g;
    }
    if (this.env < SILENCE) this.alive = false;
  }
}

class RiserVoice implements Voice {
  alive = true;
  private n = 0;
  private readonly len: number;
  private readonly gain: number;
  private readonly nl: Noise;
  private readonly nr: Noise;
  private readonly bl = new Svf();
  private readonly br = new Svf();

  constructor(p: FxPatch, e: MusicEvent, sps: number, seed: number) {
    this.len = Math.max(1, Math.round(e.len * sps));
    this.gain = p.gain * e.vel;
    this.nl = new Noise(seed);
    this.nr = new Noise(seed * 5 + 1);
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    for (let s0 = from; s0 < to; s0 += SUB) {
      const s1 = Math.min(to, s0 + SUB);
      const p = Math.min(1, this.n / this.len);
      const fc = 350 * Math.pow(9000 / 350, p);
      this.bl.set(fc, 1.6);
      this.br.set(fc * 1.04, 1.6);
      for (let i = s0; i < s1; i++) {
        const q = this.n / this.len;
        let amp = q * q;
        if (this.n >= this.len) amp = 0;
        else if (this.len - this.n < 900) amp *= (this.len - this.n) / 900;
        this.n++;
        const g = amp * this.gain;
        L[i] += this.bl.process(this.nl.next(), 2) * g;
        R[i] += this.br.process(this.nr.next(), 2) * g;
      }
    }
    if (this.n >= this.len) this.alive = false;
  }
}

class ImpactVoice implements Voice {
  alive = true;
  private n = 0;
  private phase = 0;
  private pe = 1;
  private ae = 1;
  private ne = 1;
  private readonly pMul = decayMul(0.18);
  private readonly aMul = decayMul(0.7);
  private readonly nMul = decayMul(0.12);
  private readonly gain: number;
  private readonly noise: Noise;
  private readonly lp = new Svf();

  constructor(p: FxPatch, e: MusicEvent, seed: number) {
    this.gain = p.gain * e.vel;
    this.noise = new Noise(seed);
    this.lp.set(500, 0.7);
  }

  render(L: Float32Array, R: Float32Array, from: number, to: number): void {
    for (let i = from; i < to; i++) {
      const f = 34 + 56 * this.pe;
      this.pe *= this.pMul;
      this.phase += f / SR;
      if (this.phase >= 1) this.phase -= 1;
      const atk = this.n < 60 ? this.n / 60 : 1;
      this.n++;
      const body = sin01(this.phase) * this.ae;
      const nz = this.lp.process(this.noise.next(), 0) * this.ne * 1.5;
      this.ae *= this.aMul;
      this.ne *= this.nMul;
      const x = softclip((body + nz) * 1.4) * this.gain * atk;
      L[i] += x;
      R[i] += x;
    }
    if (this.ae < SILENCE) this.alive = false;
  }
}

function createVoice(e: MusicEvent, sound: StyleSound, sps: number, seed: number): Voice {
  const inst: InstrumentId = e.inst;
  switch (inst) {
    case 'kick':
      return new KickVoice(sound.kick, e, seed);
    case 'snare':
      return new SnareVoice(sound.snare, e, seed);
    case 'clap':
      return new ClapVoice(sound.clap, e, seed);
    case 'hat':
      return new HatVoice(sound.hat, e, seed, 0.12);
    case 'openhat':
      return new HatVoice(sound.openhat, e, seed, -0.1);
    case 'crash':
      return new CrashVoice(sound.crash, e, seed);
    case 'riser':
      return new RiserVoice(sound.riser, e, sps, seed);
    case 'impact':
      return new ImpactVoice(sound.impact, e, seed);
    case 'piano':
      return new FmVoice(sound.piano, e, sps);
    case 'bell':
      return new FmVoice(sound.bell, e, sps);
    default:
      return new SynthVoice(sound[inst], e, sps, seed);
  }
}

interface GroupSpec {
  bus: number;
  rev: number;
  dly: number;
}

function groupSpecs(sound: StyleSound): GroupSpec[] {
  return INSTRUMENTS.map((id) => {
    const patch = sound[id];
    const rev = 'rev' in patch ? (patch.rev ?? 0) : 0;
    const dly = 'dly' in patch ? (patch.dly ?? 0) : 0;
    const drums = id === 'kick' || id === 'snare' || id === 'clap' || id === 'hat' || id === 'openhat' ||
      id === 'crash' || id === 'riser' || id === 'impact';
    return { bus: drums ? BUS_DRY : BUS_DUCK, rev, dly };
  });
}

// --------------------------------------------------------------- effects --

const COMB_TUNING = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASS_TUNING = [556, 441, 341, 225];

interface CombState {
  buf: Float32Array;
  idx: number;
  store: number;
}

interface AllpassState {
  buf: Float32Array;
  idx: number;
}

/**
 * Freeverb-style stereo reverb, processed filter-by-filter per block. Runs at
 * half the sample rate (the damped tail has little energy up there), which
 * halves its cost.
 */
class Reverb {
  private readonly cl: CombState[];
  private readonly cr: CombState[];
  private readonly al: AllpassState[];
  private readonly ar: AllpassState[];
  private readonly fb: number;
  private readonly damp: number;
  private readonly input = new Float32Array(BLOCK / 2);
  private readonly hl = new Float32Array(BLOCK / 2);
  private readonly hr = new Float32Array(BLOCK / 2);
  private prevL = 0;
  private prevR = 0;

  constructor(room: number, damp: number) {
    this.fb = 0.7 + 0.28 * room;
    this.damp = 0.4 * damp;
    const comb = (len: number): CombState => ({ buf: new Float32Array(len), idx: 0, store: 0 });
    const ap = (len: number): AllpassState => ({ buf: new Float32Array(len), idx: 0 });
    const half = (t: number) => Math.max(1, Math.round(t / 2));
    this.cl = COMB_TUNING.map((t) => comb(half(t)));
    this.cr = COMB_TUNING.map((t) => comb(half(t + 23)));
    this.al = ALLPASS_TUNING.map((t) => ap(half(t)));
    this.ar = ALLPASS_TUNING.map((t) => ap(half(t + 23)));
  }

  private combs(list: CombState[], out: Float32Array, n: number): void {
    const x = this.input;
    const fb = this.fb;
    const d = this.damp;
    const d1 = 1 - d;
    out.fill(0, 0, n);
    for (const c of list) {
      const buf = c.buf;
      const len = buf.length;
      let idx = c.idx;
      let store = c.store;
      for (let i = 0; i < n; i++) {
        const o = buf[idx];
        store = o * d1 + store * d;
        buf[idx] = x[i] + store * fb;
        if (++idx >= len) idx = 0;
        out[i] += o;
      }
      c.idx = idx;
      c.store = store;
    }
  }

  private allpasses(list: AllpassState[], io: Float32Array, n: number): void {
    for (const a of list) {
      const buf = a.buf;
      const len = buf.length;
      let idx = a.idx;
      for (let i = 0; i < n; i++) {
        const b = buf[idx];
        const x = io[i];
        buf[idx] = x + b * 0.5;
        if (++idx >= len) idx = 0;
        io[i] = b - x;
      }
      a.idx = idx;
    }
  }

  /** `n` must be even (blocks are, except possibly the very last one). */
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number, wet: number): void {
    const h = n >> 1;
    const x = this.input;
    for (let i = 0; i < h; i++) {
      const a = 2 * i;
      x[i] = (inL[a] + inR[a] + inL[a + 1] + inR[a + 1]) * 0.0075;
    }
    this.combs(this.cl, this.hl, h);
    this.combs(this.cr, this.hr, h);
    this.allpasses(this.al, this.hl, h);
    this.allpasses(this.ar, this.hr, h);
    const g = wet * 3;
    let pl = this.prevL;
    let pr = this.prevR;
    for (let i = 0; i < h; i++) {
      const l = this.hl[i] * g;
      const r = this.hr[i] * g;
      outL[2 * i] = (pl + l) * 0.5;
      outR[2 * i] = (pr + r) * 0.5;
      outL[2 * i + 1] = l;
      outR[2 * i + 1] = r;
      pl = l;
      pr = r;
    }
    this.prevL = pl;
    this.prevR = pr;
    if (n & 1) {
      outL[n - 1] = pl;
      outR[n - 1] = pr;
    }
  }
}

/** Ping-pong delay with damped feedback. */
class PingPong {
  private readonly bl: Float32Array;
  private readonly br: Float32Array;
  private idx = 0;
  private readonly feedback: number;
  private lpL = 0;
  private lpR = 0;
  constructor(len: number, feedback: number) {
    this.bl = new Float32Array(Math.max(1, len));
    this.br = new Float32Array(Math.max(1, len));
    this.feedback = feedback;
  }
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number, wet: number): void {
    const a = 0.35;
    for (let i = 0; i < n; i++) {
      const dl = this.bl[this.idx];
      const dr = this.br[this.idx];
      this.lpL += (dl - this.lpL) * a;
      this.lpR += (dr - this.lpR) * a;
      this.bl[this.idx] = (inL[i] + inR[i]) * 0.5 + this.lpR * this.feedback;
      this.br[this.idx] = this.lpL * this.feedback;
      if (++this.idx >= this.bl.length) this.idx = 0;
      outL[i] = dl * wet;
      outR[i] = dr * wet;
    }
  }
}

// ---------------------------------------------------------------- render --

export interface RenderOptions {
  /** Tempo multiplier (DT = 1.5, HT = 0.75). Pitch is unchanged. */
  tempoScale?: number;
  /** Render only from this step (song-select previews). */
  fromStep?: number;
  toStep?: number;
  /** Seconds rendered after `toStep` for reverb tails. */
  tailSec?: number;
  onProgress?: (fraction: number) => void;
}

export interface RenderResult {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  /** Song step at sample 0. */
  startStep: number;
  /** Seconds per step at the rendered tempo. */
  stepSec: number;
}

export function renderSong(song: ComposedSong, sound: StyleSound, opts: RenderOptions = {}): RenderResult {
  const tempo = opts.tempoScale ?? 1;
  const sps = (SR * 60) / (song.bpm * tempo) / 4;
  const from = opts.fromStep ?? 0;
  const to = Math.min(opts.toStep ?? song.totalSteps, song.totalSteps);
  const preroll = from > 0 ? Math.min(16, from) : 0;
  const tailSec = opts.tailSec ?? 2.5;

  const renderStart = Math.round((from - preroll) * sps);
  const outStart = Math.round(from * sps);
  const renderEnd = Math.round(to * sps + tailSec * SR);
  const left = new Float32Array(renderEnd - outStart);
  const right = new Float32Array(renderEnd - outStart);

  const events = song.events.filter((e) => e.step >= from - preroll && e.step < to);
  const starts = events.map((e) => Math.round(e.step * sps));
  const kicks = events.filter((e) => e.inst === 'kick').map((e) => Math.round(e.step * sps));

  const busL = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const busR = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const revL = new Float32Array(BLOCK);
  const revR = new Float32Array(BLOCK);
  const dlyL = new Float32Array(BLOCK);
  const dlyR = new Float32Array(BLOCK);
  const wetRL = new Float32Array(BLOCK);
  const wetRR = new Float32Array(BLOCK);
  const wetDL = new Float32Array(BLOCK);
  const wetDR = new Float32Array(BLOCK);
  const specs = groupSpecs(sound);
  const groupL = specs.map(() => new Float32Array(BLOCK));
  const groupR = specs.map(() => new Float32Array(BLOCK));
  const groupUsed = new Uint8Array(specs.length);

  const reverb = new Reverb(sound.reverb.room, sound.reverb.damp);
  const delay = new PingPong(Math.round(sound.delay.steps * sps), sound.delay.feedback);
  const scDepth = sound.sidechain.depth;
  const scLen = Math.max(1, sound.sidechain.release * 4 * sps);
  const scAtk = 0.004 * SR;
  const master = sound.master;

  const active: { v: Voice; group: number; offset: number }[] = [];
  let ei = 0;
  let kp = 0;
  let lastKick = -1e12;
  let dcInL = 0;
  let dcOutL = 0;
  let dcInR = 0;
  let dcOutR = 0;
  const totalBlocks = Math.ceil((renderEnd - renderStart) / BLOCK);
  let blockNo = 0;

  for (let b0 = renderStart; b0 < renderEnd; b0 += BLOCK) {
    const n = Math.min(BLOCK, renderEnd - b0);

    while (ei < events.length && starts[ei] < b0 + n) {
      if (starts[ei] >= b0) {
        const e = events[ei];
        active.push({
          v: createVoice(e, sound, sps, ei * 7919 + 17),
          group: INST_INDEX.get(e.inst) ?? 0,
          offset: starts[ei] - b0,
        });
      }
      ei++;
    }

    groupUsed.fill(0);
    for (let k = active.length - 1; k >= 0; k--) {
      const a = active[k];
      const g = a.group;
      if (!groupUsed[g]) {
        groupUsed[g] = 1;
        groupL[g].fill(0, 0, n);
        groupR[g].fill(0, 0, n);
      }
      a.v.render(groupL[g], groupR[g], a.offset, n);
      a.offset = 0;
      if (!a.v.alive) active.splice(k, 1);
    }

    busL[0].fill(0, 0, n);
    busR[0].fill(0, 0, n);
    busL[1].fill(0, 0, n);
    busR[1].fill(0, 0, n);
    revL.fill(0, 0, n);
    revR.fill(0, 0, n);
    dlyL.fill(0, 0, n);
    dlyR.fill(0, 0, n);
    for (let g = 0; g < specs.length; g++) {
      if (!groupUsed[g]) continue;
      const { bus, rev, dly } = specs[g];
      const gl = groupL[g];
      const gr = groupR[g];
      const bl = busL[bus];
      const br = busR[bus];
      for (let i = 0; i < n; i++) {
        bl[i] += gl[i];
        br[i] += gr[i];
      }
      if (rev > 0) {
        for (let i = 0; i < n; i++) {
          revL[i] += gl[i] * rev;
          revR[i] += gr[i] * rev;
        }
      }
      if (dly > 0) {
        for (let i = 0; i < n; i++) {
          dlyL[i] += gl[i] * dly;
          dlyR[i] += gr[i] * dly;
        }
      }
    }

    reverb.process(revL, revR, wetRL, wetRR, n, sound.reverb.wet);
    delay.process(dlyL, dlyR, wetDL, wetDR, n, sound.delay.wet);

    for (let i = 0; i < n; i++) {
      const a = b0 + i;
      while (kp < kicks.length && kicks[kp] <= a) lastKick = kicks[kp++];
      const since = a - lastKick;
      let sc = 1;
      if (since < scLen) {
        const rec = 1 - since / scLen;
        sc = 1 - scDepth * Math.min(1, since / scAtk) * rec * rec;
      }
      let l = busL[0][i] + busL[1][i] * sc + wetRL[i] + wetDL[i];
      let r = busR[0][i] + busR[1][i] * sc + wetRR[i] + wetDR[i];
      // DC blocker
      dcOutL = l - dcInL + 0.9995 * dcOutL;
      dcInL = l;
      dcOutR = r - dcInR + 0.9995 * dcOutR;
      dcInR = r;
      l = dcOutL * master;
      r = dcOutR * master;
      // soft knee limiter: linear to 0.8, saturates towards 1.0
      const al = Math.abs(l);
      if (al > 0.8) l = Math.sign(l) * (0.8 + 0.2 * softclip((al - 0.8) / 0.2));
      const ar = Math.abs(r);
      if (ar > 0.8) r = Math.sign(r) * (0.8 + 0.2 * softclip((ar - 0.8) / 0.2));
      const o = a - outStart;
      if (o >= 0) {
        left[o] = l;
        right[o] = r;
      }
    }

    blockNo++;
    if (opts.onProgress && blockNo % 256 === 0) opts.onProgress(blockNo / totalBlocks);
  }
  opts.onProgress?.(1);

  return { left, right, sampleRate: SR, startStep: from, stepSec: sps / SR };
}
