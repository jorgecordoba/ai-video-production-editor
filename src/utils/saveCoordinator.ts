/**
 * Saving a project reads every asset and writes files plus project.json (through one fixed
 * project.json.tmp). Two saves at once (manual + autosave, Save As + autosave, an agent's save)
 * race on that temp file and can pick the same new take file name for different takes, so all
 * saves go through one serial runner.
 */
export type SerialRunner = {
  /** Run `task` after every task queued before it has finished (whether it failed or not). */
  run: <T>(task: () => Promise<T>) => Promise<T>;
  /** True while a task runs or waits. */
  isBusy: () => boolean;
};

export const createSerialRunner = (): SerialRunner => {
  let tail: Promise<unknown> = Promise.resolve();
  let queued = 0;
  return {
    run: <T,>(task: () => Promise<T>) => {
      queued += 1;
      const result = tail.then(task);
      const settle = () => { queued -= 1; };
      tail = result.then(settle, settle);
      return result;
    },
    isBusy: () => queued > 0,
  };
};

/** The rest of the cloud link (dates, revision, remote ids) is written by the upload itself: it is not an unsaved change. */
const sameSyncSettings = (before: unknown, after: unknown) => {
  const [a, b] = [before, after].map((value) => (value || {}) as Record<string, unknown>);
  return ['provider', 'autoSync', 'rootPath'].every((key) => a[key] === b[key]);
};

/**
 * Which parts of the project state changed while a save ran: the save wrote what it read at the
 * start, so anything changed since (a Runway result, an edit while the take dialog was open)
 * still needs saving. Compares by identity, as React state is replaced, never mutated.
 */
export const changedSinceSnapshot = (before: Record<string, unknown>, after: Record<string, unknown>): string[] =>
  Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter((key) => before[key] !== after[key]
    && !(key === 'sync' && sameSyncSettings(before[key], after[key])));

/**
 * Uploads and pulls, one at a time and apart from the saves: a first push can take an hour, and a save must not wait
 * for it (#79). While one runs, only the last request of each project waits: it uploads what is on disk by then.
 */
export const createCloudQueue = () => {
  const waiting = new Map<string, () => Promise<void>>();
  let running = false;
  return {
    isBusy: () => running,
    /** Forgets a request that has not started. */
    drop: (key: string) => { waiting.delete(key); },
    run: async (key: string, task: () => Promise<void>): Promise<void> => {
      waiting.delete(key);
      waiting.set(key, task);
      if (running) return;
      running = true;
      try {
        for (let next = waiting.entries().next().value; next; next = waiting.entries().next().value) {
          waiting.delete(next[0]);
          await next[1]().catch((error) => console.error('[cloud]', error));
        }
      } finally {
        running = false;
      }
    },
  };
};
