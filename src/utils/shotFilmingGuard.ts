/**
 * Shots being filmed right now, held outside React state (review 6, M2). A shot's isFilming flag
 * is set through a state update, so a second click before the next render still saw it false and
 * started a second paid render. The check and the claim happen in the same synchronous step.
 */
export const createShotFilmingGuard = () => {
  const filming = new Set<number>();
  return {
    /** Claim the shot; false when it is already being filmed (by this guard or by its saved flag). */
    claim: (shotNumber: number, flaggedFilming = false) => {
      if (flaggedFilming || filming.has(shotNumber)) return false;
      filming.add(shotNumber);
      return true;
    },
    release: (shotNumber: number) => { filming.delete(shotNumber); },
    has: (shotNumber: number) => filming.has(shotNumber),
  };
};

export const shotAlreadyFilmingMessage = (label: string) =>
  `Shot ${label} is already being filmed. Wait for its take before filming it again; another render would be charged again.`;
