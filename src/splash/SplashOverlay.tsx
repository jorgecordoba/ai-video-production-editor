/**
 * Full-window start animation on a canvas. Renders immediately, does not block
 * the app (it mounts above it while the app loads underneath), DPR-sharp,
 * skippable with a click or any key. With prefers-reduced-motion the finished
 * logo comes and goes instead.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { renderSplashFrame, splashDuration, type SplashVariant } from './renderSplashFrame.ts';
import { playStartSound, type StartSoundHandle } from './startSoundPlayer.ts';

export type SplashOverlayProps = {
  variant: SplashVariant;
  sound: boolean;
  volume: number;
  /** Force reduced motion (otherwise read from the media query). */
  reducedMotion?: boolean;
  /** Resolved background: 'dark' or 'light'. */
  background?: 'dark' | 'light';
  onDone: () => void;
};

/** Not keys by themselves. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn']);
const LEAVE_MS = 240;
/** It stays, unseen, for the second press of a slow double click: that one is not for the button behind. */
const GONE_MS = 500;
/** What the browser itself does with Ctrl, Alt or the command key, and must go on doing. */
const OF_THE_BROWSER = /^(r|w|t|n|l|q|tab|[-+=0-9]|arrowleft|arrowright)$/i;

const swallow = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
/** The key that skipped, until it is let go: held down, or going up, it would press the button that has the focus behind. */
const swallowUntilReleased = (code: string) => {
  const onKey = (event: KeyboardEvent) => {
    const isHeld = event.code === code && (event.type === 'keyup' || event.repeat);
    if (isHeld) swallow(event);
    if (!isHeld || event.type === 'keyup') for (const type of ['keydown', 'keyup'] as const) window.removeEventListener(type, onKey, true);
  };
  for (const type of ['keydown', 'keyup'] as const) window.addEventListener(type, onKey, true);
};

export const prefersReducedMotion = (): boolean => {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

export default function SplashOverlay({ variant, sound, volume, reducedMotion, background, onDone }: SplashOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(onDone);
  const skipRef = useRef<() => void>(() => undefined);
  doneRef.current = onDone;
  const reduced = reducedMotion ?? prefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) { doneRef.current(); return undefined; }
    // Preferred: draw in a worker on an OffscreenCanvas, so the app's first render cannot stall it.
    let worker: Worker | null = null;
    if (typeof canvas.transferControlToOffscreen === 'function' && typeof Worker !== 'undefined') {
      try {
        worker = new Worker(new URL('./splashFrame.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        worker = null;
      }
    }
    let ctx: CanvasRenderingContext2D | null = null;
    try { ctx = worker ? null : canvas.getContext('2d'); } catch { /* the same as none */ }
    if (!worker && !ctx) { doneRef.current(); return undefined; }
    let raf = 0;
    let finished = false;
    let leaveTimer = 0;
    let soundHandle: StartSoundHandle | null = null;
    // Start the clock with the first frame the user can see (set again when the overlay has painted).
    let start = performance.now();
    let size = { w: 0, h: 0, dpr: 1 };

    const resize = () => {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const w = window.innerWidth, h = window.innerHeight;
      if (w === size.w && h === size.h && dpr === size.dpr) return;
      size = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };

    const finish = (skipped: boolean) => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      worker?.postMessage({ type: 'stop' });
      if (!skipped) worker?.terminate();
      if (skipped) {
        soundHandle?.stop();
        setLeaving(true);
        leaveTimer = window.setTimeout(() => doneRef.current(), GONE_MS);
      } else {
        doneRef.current();
      }
    };

    const frame = () => {
      if (!ctx) return;
      resize();
      const t = (performance.now() - start) / 1000;
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      const isOver = renderSplashFrame(ctx, t, { width: size.w, height: size.h, variant, reducedMotion: reduced, background });
      if (isOver) { finish(false); return; }
      raf = requestAnimationFrame(frame);
    };
    skipRef.current = () => finish(true);
    const onResize = () => {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      worker?.postMessage({ type: 'resize', size: { w: window.innerWidth, h: window.innerHeight, dpr } });
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    const begin = () => {
      if (finished) return;
      start = performance.now();
      // An animation that cannot be drawn must not stop the app.
      try { if (worker) startWorker(); else frame(); } catch { finish(false); return; }
      if (sound && !reduced) {
        void playStartSound({ variant, volume, startedAt: start }).then((handle) => {
          if (finished && handle.played) handle.stop();
          soundHandle = handle;
        });
      }
    };
    const startWorker = () => {
      if (!worker) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const offscreen = canvas.transferControlToOffscreen();
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      worker.onmessage = (event: MessageEvent<{ type: string }>) => { if (event.data?.type === 'done' || event.data?.type === 'error') finish(false); };
      worker.onerror = () => finish(false);
      worker.postMessage({
        type: 'init',
        canvas: offscreen,
        startEpoch: performance.timeOrigin + start,
        size: { w: window.innerWidth, h: window.innerHeight, dpr },
        options: { variant, reducedMotion: reduced, background },
      }, [offscreen]);
      window.addEventListener('resize', onResize);
    };
    // Two frames: the overlay is on screen before the animation clock runs.
    raf = requestAnimationFrame(() => { raf = requestAnimationFrame(begin); });

    const onKey = (event: KeyboardEvent) => {
      // A question of the app is drawn above and takes the keys.
      if (MODIFIERS.has(event.key) || document.querySelector('[data-testid="backend-question"]')) return;
      // Nothing behind gets it, also while it fades. What is the browser's (reload, close the tab) still works.
      event.stopImmediatePropagation();
      const isOfBrowser = /^F\d+$/.test(event.key) || ((event.ctrlKey || event.metaKey || event.altKey) && OF_THE_BROWSER.test(event.key));
      if (!isOfBrowser) event.preventDefault();
      if (!isOfBrowser && (!finished || !event.repeat)) swallowUntilReleased(event.code);
      finish(true);
    };
    window.addEventListener('keydown', onKey, true);
    const safety = window.setTimeout(() => finish(false), (splashDuration(variant, reduced) + 2) * 1000);
    return () => {
      finished = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(leaveTimer);
      soundHandle?.stop();
      worker?.terminate();
      window.removeEventListener('resize', onResize);
      window.clearTimeout(safety);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [variant, sound, volume, reduced, background]);

  const skip = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    skipRef.current();
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      role="presentation"
      aria-hidden="true"
      onMouseDown={skip}
      style={{
        position: 'fixed', inset: 0, zIndex: 2147483000, cursor: 'default',
        opacity: leaving ? 0 : 1, transition: `opacity ${LEAVE_MS}ms ease-out`,
      }}
    >
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
    </div>,
    document.body,
  );
}
