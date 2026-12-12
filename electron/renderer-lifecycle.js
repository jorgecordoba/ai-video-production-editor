// Work a renderer started in the main process (agent turns) must not outlive that page: after a
// reload nothing is listening for the result any more, a permission request can never be
// answered, and the turn keeps an agent slot busy (review 4, L7).
//
// whileRendererLives(sender, onReset) calls onReset once if the page reloads or navigates away
// (a full main-frame navigation), its renderer process dies, or the window closes. It returns a
// function that stops watching; call it when the work ends.

const RESET_EVENTS = ['did-navigate', 'render-process-gone', 'destroyed'];

const whileRendererLives = (sender, onReset) => {
  if (!sender || typeof sender.on !== 'function') return () => {};
  let active = true;
  const handler = () => {
    if (!active) return;
    stop();
    try { onReset(); } catch { /* the work is ending anyway */ }
  };
  const stop = () => {
    active = false;
    for (const name of RESET_EVENTS) {
      try { sender.removeListener(name, handler); } catch { /* destroyed */ }
    }
  };
  for (const name of RESET_EVENTS) sender.on(name, handler);
  return stop;
};

/** Run `work()` and call `onReset` if the requesting page goes away before it ends. */
const untilRendererResets = async (sender, onReset, work) => {
  const stop = whileRendererLives(sender, onReset);
  try {
    return await work();
  } finally {
    stop();
  }
};

module.exports = { whileRendererLives, untilRendererResets };
