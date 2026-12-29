/**
 * Plays the start sound in the renderer (Web Audio). The samples are
 * synthesised in a Web Worker so the splash is not blocked; without workers it
 * falls back to the main thread. Never throws: when audio is blocked it stays
 * silent and resolves with `played: false`.
 */
import { splitChannels, synthStartSound } from './startSound.ts';
import type { SplashVariant } from './splashTimeline.ts';

type AudioCtxCtor = new (options?: { latencyHint?: string }) => AudioContext;

const pending = new Map<string, Promise<Float32Array>>();

/** Samples of an animation (worker first, main-thread fallback), made once per rate. */
export function prepareStartSound(variant: SplashVariant, sampleRate: number): Promise<Float32Array> {
  const key = `${variant} ${sampleRate}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const job = new Promise<Float32Array>((resolve) => {
    const fallback = () => resolve(synthStartSound(variant, sampleRate));
    try {
      if (typeof Worker === 'undefined') { fallback(); return; }
      const worker = new Worker(new URL('./startSound.worker.ts', import.meta.url), { type: 'module' });
      const timer = setTimeout(() => { worker.terminate(); fallback(); }, 3000);
      worker.onmessage = (event: MessageEvent<{ samples: Float32Array }>) => { clearTimeout(timer); worker.terminate(); resolve(event.data.samples); };
      worker.onerror = () => { clearTimeout(timer); worker.terminate(); fallback(); };
      worker.postMessage({ variant, sampleRate });
    } catch {
      fallback();
    }
  });
  pending.set(key, job);
  return job;
}

export type StartSoundHandle = { played: boolean; reason?: string; stop: () => void };

let warm: AudioContext | null = null;
/** One sound at a time. */
let current: StartSoundHandle | null = null;
let asked = 0;

/**
 * Call as soon as it is clear the start sound will play (before the first
 * animation frame): opens the audio context and synthesises the samples, so
 * playback can start on the animation's first frame instead of joining late.
 */
export function warmStartSound(variant: SplashVariant): void {
  if (warm) return;
  try {
    const g = globalThis as unknown as { AudioContext?: AudioCtxCtor; webkitAudioContext?: AudioCtxCtor };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    void prepareStartSound(variant, ctx.sampleRate);
    warm = ctx;
  } catch {
    warm = null;
  }
}

const SILENT = (reason: string): StartSoundHandle => ({ played: false, reason, stop: () => undefined });

/**
 * Plays the sound once.
 * @param startedAt performance.now() of the animation start: if the samples are
 *   ready late, playback joins in at the right offset (in sync with the picture).
 */
export async function playStartSound(options: { variant: SplashVariant; volume?: number; startedAt?: number }): Promise<StartSoundHandle> {
  const turn = ++asked;
  let ctx: AudioContext | null = null;
  try {
    const g = globalThis as unknown as { AudioContext?: AudioCtxCtor; webkitAudioContext?: AudioCtxCtor };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return SILENT('no Web Audio');
    const opened = warm ?? new Ctor({ latencyHint: 'interactive' });
    ctx = opened;
    warm = null;
    if (opened.state === 'suspended') {
      await Promise.race([opened.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 250))]);
    }
    if (opened.state !== 'running') {
      void opened.close().catch(() => undefined);
      return SILENT('audio blocked');
    }
    const samples = await prepareStartSound(options.variant, opened.sampleRate);
    if (turn !== asked) { void opened.close().catch(() => undefined); return SILENT('another one was asked for'); }
    const [l, r] = splitChannels(samples);
    const buffer = opened.createBuffer(2, l.length, opened.sampleRate);
    buffer.getChannelData(0).set(l);
    buffer.getChannelData(1).set(r);
    const offset = options.startedAt !== undefined ? Math.max(0, (performance.now() - options.startedAt) / 1000) : 0;
    if (offset > 1.0) { void opened.close().catch(() => undefined); return SILENT('too late to sync'); }
    const source = opened.createBufferSource();
    source.buffer = buffer;
    const gain = opened.createGain();
    const volume = Math.max(0, Math.min(1, options.volume ?? 0.6));
    const now = opened.currentTime;
    gain.gain.setValueAtTime(offset > 0 ? 0 : volume, now);
    if (offset > 0) gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    source.connect(gain).connect(opened.destination);
    source.onended = () => { void opened.close().catch(() => undefined); };
    current?.stop();
    source.start(now, offset);
    current = {
      played: true,
      stop: () => {
        try {
          gain.gain.setTargetAtTime(0, opened.currentTime, 0.04);
          source.stop(opened.currentTime + 0.25);
        } catch { /* already stopped */ }
      },
    };
    return current;
  } catch (error) {
    void ctx?.close().catch(() => undefined);
    return SILENT(error instanceof Error ? error.message : String(error));
  }
}
