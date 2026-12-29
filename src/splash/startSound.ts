/**
 * The sound of each start animation, made from nothing (no samples) and always the same (#182): an opening of its own,
 * and one chord for all, C G D E, when the picture has become the logo. Silent when the interface is there. About −18
 * LUFS (BS.1770, gated) with the peak at or below −3 dBFS, and no click at either end.
 */
import { END_AFTER, LOGO_AT, type SplashVariant } from './splashTimeline.ts';

export const START_SOUND = { targetLufs: -18, peakCeilingDb: -3.2 } as const;
/** It ends a little before the picture. */
export const soundDuration = (variant: SplashVariant) => LOGO_AT[variant] + END_AFTER - 0.12;

// ------------------------------------------------------------------ dsp helpers

/** Deterministic PRNG (mulberry32). */
const rng = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };
const biquadRun = (x: Float64Array, c: Biquad): Float64Array => {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
};
const bandpass = (fs: number, f0: number, q: number): Biquad => {
  const w = (2 * Math.PI * f0) / fs, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - alpha) / a0 };
};
const highpass = (fs: number, f0: number, q = 0.707): Biquad => {
  const w = (2 * Math.PI * f0) / fs, alpha = Math.sin(w) / (2 * q), cw = Math.cos(w), a0 = 1 + alpha;
  return { b0: (1 + cw) / 2 / a0, b1: -(1 + cw) / a0, b2: (1 + cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
};

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const pan = (p: number): [number, number] => {
  const a = ((p + 1) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)];
};

// ------------------------------------------------------------------ voices

type Mix = { fs: number; left: Float64Array; right: Float64Array };
/** Adds `wave(seconds since from)` between two times, at a place from −1 (left) to 1. */
const add = ({ fs, left, right }: Mix, from: number, to: number, place: number, wave: (t: number) => number) => {
  const [l, r] = pan(place);
  for (let i = Math.max(0, Math.floor(from * fs)); i < Math.min(left.length, Math.ceil(to * fs)); i += 1) {
    // Rounding may give a hair less than 0, and a table has nothing there.
    const value = wave(Math.max(0, i / fs - from));
    left[i] += value * l;
    right[i] += value * r;
  }
};
const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
/** The first three partials of a triangle: soft, and heard on small speakers too. */
const reed = (hz: number, t: number) => sine(hz, t) - sine(hz * 3, t) / 9 + sine(hz * 5, t) / 25;
const swell = (t: number, attack: number, length: number, release: number) => smooth(t / attack) * smooth((length - t) / release);
/** Filtered noise as a table of samples. */
const noiseOf = ({ fs }: Mix, seconds: number, seed: number, filter: Biquad) => {
  const random = rng(seed);
  return biquadRun(Float64Array.from({ length: Math.ceil(seconds * fs) + 1 }, () => random() * 2 - 1), filter);
};
const click = (mix: Mix, at: number, seed: number, hz = 1800, level = 0.5) => {
  const noise = noiseOf(mix, 0.06, seed, bandpass(mix.fs, hz, 4));
  add(mix, at, at + 0.06, 0, (t) => noise[Math.floor(t * mix.fs)] * smooth(t / 0.002) * Math.exp(-t / 0.012) * level);
};

const OPENINGS: Record<SplashVariant, (mix: Mix) => void> = {
  // The two beats of the dot, and a hum that rises while it becomes the bars.
  rec: (mix) => {
    for (const [at, level] of [[0.14, 0.15], [0.62, 0.2]]) add(mix, at, at + 0.22, 0, (t) => (sine(440, t) + 0.25 * sine(880, t)) * swell(t, 0.04, 0.22, 0.16) * level);
    add(mix, 0.8, 2.6, 0, (t) => (reed(110, t) + 0.6 * sine(220, t)) * 0.16 * smooth(t / 1.5) ** 1.5 * smooth((1.8 - t) / 0.3));
    [0, 1, 2, 3, 4].forEach((index) => add(mix, 1.52 + index * 0.05, 1.9 + index * 0.05, -0.4 + index * 0.2, (t) => sine([392, 440, 523.25, 587.33, 659.25][index], t) * smooth(t / 0.01) * Math.exp(-t / 0.09) * 0.07));
  },
  // A step for each stage that lights up; the cards slide together and click.
  cut: (mix) => {
    add(mix, 0.06, 0.3, 0, (t) => Math.sin(2 * Math.PI * (70 * t - 1.6 * Math.exp(-t / 0.03))) * smooth(t / 0.004) * Math.exp(-t / 0.06) * 0.5);
    [523.25, 587.33, 659.25, 783.99, 880].forEach((hz, index) => add(mix, [0.3, 0.48, 0.61, 0.74, 0.9][index], 1.4, -0.6 + index * 0.3, (t) => (sine(hz, t) + 0.3 * sine(hz * 2, t)) * smooth(t / 0.004) * Math.exp(-t / 0.07) * 0.13));
    const slide = noiseOf(mix, 0.5, 7, bandpass(mix.fs, 700, 0.8));
    add(mix, 1.12, 1.6, 0, (t) => slide[Math.floor(t * mix.fs)] * Math.sin(Math.PI * clamp(t / 0.48)) ** 2 * 0.3);
    click(mix, 1.82, 9, 1500, 0.8);
  },
  // A low bowed note under the lamp, and film that slides on glass.
  gels: (mix) => {
    for (const [hz, level, place] of [[65.41, 0.2, 0], [98, 0.18, -0.3], [146.83, 0.13, 0.3], [196, 0.06, 0]]) add(mix, 0, 2.75, place, (t) => reed(hz * (1 + 0.0012 * Math.sin(5 * t)), t) * level * swell(t, 0.7, 2.75, 0.5));
    const film = noiseOf(mix, 2, 11, bandpass(mix.fs, 1300, 0.7));
    [-0.8, -0.4, 0, 0.4, 0.8].forEach((place, index) => add(mix, 0.14 + index * 0.06, 0.6 + index * 0.06, place, (t) => film[Math.floor((t + index * 0.2) * mix.fs)] * Math.sin(Math.PI * clamp(t / 0.46)) ** 2 * 0.12));
    add(mix, 1.15, 1.65, 0, (t) => film[Math.floor(t * mix.fs)] * Math.sin(Math.PI * clamp(t / 0.5)) ** 2 * 0.14);
    click(mix, 1.96, 13, 2600, 0.4);
  },
  // Air that gets higher as the ribbons gather, and a small bell when they stand.
  prism: (mix) => {
    const low = noiseOf(mix, 2.1, 17, bandpass(mix.fs, 320, 0.9)), high = noiseOf(mix, 2.1, 19, bandpass(mix.fs, 1150, 1.2));
    add(mix, 0, 2.05, 0, (t) => { const k = smooth(t / 1.4); return (low[Math.floor(t * mix.fs)] * (1 - k) * 0.6 + high[Math.floor(t * mix.fs)] * k * 0.3) * swell(t, 0.4, 2.05, 0.7); });
    add(mix, 0.4, 2.5, 0, (t) => sine(130.81, t) * 0.14 * swell(t, 1.1, 2.1, 0.4));
    [[659.25, -0.3], [987.77, 0.3], [1318.5, 0]].forEach(([hz, place], index) => add(mix, 1.42 + index * 0.06, 2.8, place, (t) => sine(hz, t) * smooth(t / 0.008) * Math.exp(-t / 0.3) * 0.06));
  },
};

/** The same in all, as the logo is. */
const chord = (mix: Mix, at: number) => {
  for (const [hz, level, place] of [[130.81, 0.34, 0], [196, 0.26, -0.3], [293.66, 0.2, 0.3], [329.63, 0.2, -0.1], [65.41, 0.12, 0]]) {
    add(mix, at - 0.03, at + END_AFTER, place, (t) => (0.75 * sine(hz, t) + 0.25 * reed(hz * 1.0015, t)) * smooth(t / 0.06) * Math.exp(-t / 0.55) * level);
  }
};

// ------------------------------------------------------------------ loudness (BS.1770-4)

const kWeighting = (fs: number): [Biquad, Biquad] => {
  // Coefficients for any sample rate (same design as the 48 kHz reference filters).
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / fs);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = { b0: (Vh + (Vb * K) / Q + K * K) / a0, b1: (2 * (K * K - Vh)) / a0, b2: (Vh - (Vb * K) / Q + K * K) / a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  f0 = 38.13547087602444; Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / fs);
  a0 = 1 + K / Q + K * K;
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
};

/** Integrated loudness (LUFS) and sample peak (dBFS) of interleaved stereo. */
export function measureLoudness(interleaved: Float32Array, sampleRate: number): { lufs: number; peakDb: number } {
  const n = interleaved.length / 2;
  const chans = [new Float64Array(n), new Float64Array(n)];
  let peak = 0;
  for (let i = 0; i < n; i += 1) {
    chans[0][i] = interleaved[2 * i];
    chans[1][i] = interleaved[2 * i + 1];
    peak = Math.max(peak, Math.abs(interleaved[2 * i]), Math.abs(interleaved[2 * i + 1]));
  }
  const [shelf, hp] = kWeighting(sampleRate);
  const weighted = chans.map((c) => biquadRun(biquadRun(c, shelf), hp));
  const block = Math.round(0.4 * sampleRate), step = Math.round(0.1 * sampleRate);
  const energy = new Float64Array(n + 1);
  for (let i = 0; i < n; i += 1) energy[i + 1] = energy[i] + weighted[0][i] * weighted[0][i] + weighted[1][i] * weighted[1][i];
  const z: number[] = [];
  for (let s = 0; s + block <= n; s += step) z.push((energy[s + block] - energy[s]) / block);
  const lk = (v: number) => -0.691 + 10 * Math.log10(v);
  const abs = z.filter((v) => lk(v) > -70);
  const rel = abs.length ? lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10 : -70;
  const gated = abs.filter((v) => lk(v) > rel);
  const lufs = gated.length ? lk(gated.reduce((a, b) => a + b, 0) / gated.length) : -Infinity;
  return { lufs, peakDb: 20 * Math.log10(peak || 1e-12) };
}

// ------------------------------------------------------------------ synth

const cache = new Map<string, Float32Array>();

/** The sound of an animation as interleaved stereo samples. */
export function synthStartSound(variant: SplashVariant, sampleRate: number): Float32Array {
  const key = `${variant} ${sampleRate}`;
  const cached = cache.get(key);
  if (cached) return cached.slice();
  const fs = sampleRate;
  const n = Math.round(soundDuration(variant) * fs);
  const L = new Float64Array(n), R = new Float64Array(n);
  OPENINGS[variant]({ fs, left: L, right: R });
  chord({ fs, left: L, right: R }, LOGO_AT[variant]);

  // Remove sub-audio rumble.
  const dc = highpass(fs, 30, 0.6);
  const l2 = biquadRun(L, dc), r2 = biquadRun(R, dc);

  // Click-free fades (raised cosine): 12 ms in, 300 ms out.
  const fadeIn = Math.round(0.012 * fs), fadeOut = Math.round(0.3 * fs);
  for (let i = 0; i < n; i += 1) {
    let g = 1;
    if (i < fadeIn) g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn);
    if (i >= n - fadeOut) g *= 0.5 - 0.5 * Math.cos((Math.PI * (n - 1 - i)) / fadeOut);
    l2[i] *= g; r2[i] *= g;
  }

  // Loudness normalisation: exact gain from the linear mix, then the soft
  // ceiling, then one correction pass for what the ceiling took away.
  const ceiling = 10 ** (START_SOUND.peakCeilingDb / 20);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 1) { out[2 * i] = l2[i]; out[2 * i + 1] = r2[i]; }
  let gain = 10 ** ((START_SOUND.targetLufs - measureLoudness(out, fs).lufs) / 20);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < n; i += 1) {
      out[2 * i] = softLimit(l2[i] * gain, ceiling);
      out[2 * i + 1] = softLimit(r2[i] * gain, ceiling);
    }
    if (pass === 0) gain *= 10 ** ((START_SOUND.targetLufs - measureLoudness(out, fs).lufs) / 20);
  }
  cache.set(key, out);
  return out.slice();
}

/** Transparent below 70 % of the ceiling, smooth knee above, never exceeds it. */
function softLimit(x: number, ceiling: number): number {
  const knee = ceiling * 0.7;
  const a = Math.abs(x);
  if (a <= knee) return x;
  const over = (a - knee) / (ceiling - knee);
  return Math.sign(x) * (knee + (ceiling - knee) * Math.tanh(over));
}

/** De-interleave into two channels (Web Audio buffers). */
export function splitChannels(interleaved: Float32Array): [Float32Array, Float32Array] {
  const n = interleaved.length / 2;
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i += 1) { l[i] = interleaved[2 * i]; r[i] = interleaved[2 * i + 1]; }
  return [l, r];
}

/** PCM WAV (stereo, 16 or 24 bit) for the preview file. */
export function encodeWav(interleaved: Float32Array, sampleRate: number, bits: 16 | 24 = 24): Uint8Array {
  const bytes = bits / 8;
  const dataLen = interleaved.length * bytes;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + dataLen, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2 * bytes, true); v.setUint16(32, 2 * bytes, true); v.setUint16(34, bits, true);
  str(36, 'data'); v.setUint32(40, dataLen, true);
  let o = 44;
  const max = bits === 16 ? 32767 : 8388607;
  for (let i = 0; i < interleaved.length; i += 1) {
    const s = Math.round(Math.max(-1, Math.min(1, interleaved[i])) * max);
    if (bits === 16) { v.setInt16(o, s, true); o += 2; } else { v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255); o += 3; }
  }
  return new Uint8Array(buf);
}
