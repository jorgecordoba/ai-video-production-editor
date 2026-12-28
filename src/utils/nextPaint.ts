/** After what was changed is on the screen, also when nobody is looking at it. */
export const nextPaint = () => new Promise<void>((resolve) => {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') { setTimeout(resolve, 0); return; }
  // A hidden or covered window gets no animation frames, and agents work in it. A browser also holds back the timers of a
  // hidden tab, up to a minute, but not messages, with which React does its work.
  if (typeof document !== 'undefined' && document.hidden) {
    const { port1, port2 } = new MessageChannel();
    let more = 2;
    port1.onmessage = () => { if (more) { more -= 1; port2.postMessage(0); } else { port1.close(); resolve(); } };
    port2.postMessage(0);
    return;
  }
  const fallback = window.setTimeout(resolve, 120);
  window.requestAnimationFrame(() => { window.clearTimeout(fallback); resolve(); });
});
