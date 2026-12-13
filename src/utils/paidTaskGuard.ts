/**
 * Paid jobs in flight, one entry per job, held outside React state. A single "busy" value let one
 * job's end clear another's flag, and re-enabled the first job's button while a second one ran, so
 * the same sample could be paid twice (review 6, L15). The check and the claim are one synchronous
 * step, so a double click before the next render cannot start the job twice.
 */
export const createPaidTaskGuard = <K>() => {
  const running = new Set<K>();
  return {
    /** Claim the job; false when it is already running. */
    claim: (key: K) => {
      if (running.has(key)) return false;
      running.add(key);
      return true;
    },
    release: (key: K) => { running.delete(key); },
    has: (key: K) => running.has(key),
    list: () => Array.from(running),
  };
};
