/**
 * Paid work going on right now, held outside React state (review 6, M2): a flag set through a state update is still
 * false for a second click before the next render, which paid twice. The check and the claim are one synchronous step.
 *
 * Each lock is of the project it was made in (#113). The same shot number of another project is free; after going back
 * to the first project while its work is still going on, it is held.
 */
export const createProjectLocks = (projects: { /** The project open now. */ current: () => number; /** Whether that one is open now, also when it was closed and opened again. */ isOpen: (project: number) => boolean }) => {
  const held = new Set<{ key: string; project: number }>();
  const has = (key: string) => [...held].some((lock) => lock.key === key && projects.isOpen(lock.project));
  return {
    has,
    /** Takes the lock; null when it is held. The answer lets it go, whatever project is open then. */
    claim: (key: string): (() => void) | null => {
      if (has(key)) return null;
      const lock = { key, project: projects.current() };
      held.add(lock);
      return () => { held.delete(lock); };
    },
  };
};

export const shotAlreadyFilmingMessage = (label: string) =>
  `Shot ${label} is already being filmed. Wait for its take before filming it again; another render would be charged again.`;
