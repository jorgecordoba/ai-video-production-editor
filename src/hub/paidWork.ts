import { createShotFilmingGuard } from '../utils/shotFilmingGuard';

// Module level: shared by every page while a shot is filmed (review 6, M2).
export const shotFilmingGuard = createShotFilmingGuard();

/**
 * Throws before anything is sent when an image model cannot run with the saved keys and routes
 * (the same check the pickers show as "⚠ no key" / "⚠ cannot run").
 */
/** Paid image work going on, by key, per project session. Kept outside the component: leaving Project Hub and coming back does not allow a second run (#38). */
export const paidImageRuns = new WeakMap<object, Set<string>>();

export const noProjectSession = {};

export const paidImageRunsOf = (session: object | undefined) => {
    const owner = session || noProjectSession;
    const runs = paidImageRuns.get(owner) || new Set<string>();
    paidImageRuns.set(owner, runs);
    return runs;
};
