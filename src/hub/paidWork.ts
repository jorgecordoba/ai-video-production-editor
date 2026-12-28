import { app } from '../app/appState.ts';
import { projectStore } from '../project/session.ts';
import { replacedProjectsRef } from '../project/lifecycle/sessionWriters.ts';
import { sameProjectFolder } from '../utils/projectFolder.ts';
import { createProjectLocks } from '../utils/projectLocks.ts';

/** The project open now, or the one the work was started in (asStarted). */
const projectOfTheWork = () => projectStore.get().projectSession;

/**
 * Filming and sending to the timeline: the work goes on after its project is closed (a paid take is kept for it), so
 * opening that project again finds it held. Kept outside the pages: leaving one does not allow a second run.
 */
const projectLocks = createProjectLocks({
    current: projectOfTheWork,
    isOpen: (session) => {
        if (session === projectOfTheWork()) return true;
        const folder = replacedProjectsRef.current.get(session)?.folderPath;
        return Boolean(folder) && sameProjectFolder(folder, app.get().projectPath);
    },
});

const filming = (shotNumber: number) => `film:${shotNumber}`;
export const isShotBeingFilmed = (shotNumber: number) => projectLocks.has(filming(shotNumber));
export const claimShotFilming = (shotNumber: number) => projectLocks.claim(filming(shotNumber));
/** One batch at a time: a second Film all while one runs or waits for its review would pay twice. */
export const claimFilmBatch = () => projectLocks.claim('film-batch');
/** One send at a time: two sends of one take would each name a new Library item (review #29). */
export const claimTimelineSend = () => projectLocks.claim('timeline-send');

/**
 * Images (#38) are of one opening of the project: what is still being made when it is closed goes nowhere, so after
 * opening it again the same image can be made.
 */
const imageLocks = createProjectLocks({ current: projectOfTheWork, isOpen: (session) => session === projectOfTheWork() });
export const isImageBeingMade = (key: string) => imageLocks.has(key);
/** Takes all the keys or none. */
export const claimPaidImages = (keys: string | string[]): (() => void) | null => {
    const wanted = [...new Set(Array.isArray(keys) ? keys : [keys])];
    if (wanted.some(isImageBeingMade)) return null;
    const releases = wanted.map((key) => imageLocks.claim(key));
    return () => releases.forEach((release) => release?.());
};
