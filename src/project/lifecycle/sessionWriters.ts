import type { ReplacedProject } from '../../utils/projectSessionGuard';
import type { RunwayTaskJournal } from '../../utils/runwayTaskJournal';
import type { MediaItem, ReferenceItem, RunwayPendingTask, ShotPrompt } from '../../types';
import { jobEventTarget, lateShotUpdate, lateVideoTaskUpdate, newTasksOf, replacedProject, unionTaskJournals } from '../../utils/projectSessionGuard';
import { deliveredMedia, restoreDeliveredResults, unsavedDeliveries, type DeliveredTake } from '../../utils/runwayTaskJournal';
import { isProviderMedia } from '../../utils/providerMedia.ts';
import { addRunwayPendingTask, removeRunwayPendingTask, runwayTasksInFlight, withoutPendingTask, withPendingTask } from '../../utils/runwayPendingTasks';
import React from 'react';
import { addToRunwayTaskJournal, collectMediaIntoProject } from '../../services/projectService';
import { paidMedia } from '../../services/paidMedia.ts';
import { sameProjectFolder } from '../../utils/projectFolder.ts';
import {
    getProjectSession,
    nextProjectSession,
    projectStore,
    setMediaItemsInWholeHistory,
    setReferences,
    setShotPrompts,
    setShotPromptsInWholeHistory,
    setShotPromptsWithoutHistory,
    setVideoRunwayPendingTasks,
    tellProjectChange,
} from '../session.ts';
import { app, setProjectNotice, setTakeFailurePrompt } from '../../app/appState.ts';
import { lastSavedStateRef, openedAsSavedRef, resaveWantedRef, waitingSinceRef } from './save.ts';
import { derived, latest } from '../../state/store.ts';

export const scriptScenesNow = () => {
    const { storyBible } = projectStore.now();
    return storyBible.scriptScenes || [];
};

export const replacedProjectsRef = { current: new Map<number, ReplacedProject>() };

export const latestProjectStateRef = {
    get current() {
        const { projectPath } = app.now();
        const { shotPrompts, videoRunwayPendingTasks } = projectStore.now();
        return { path: projectPath, shots: shotPrompts, videoTasks: videoRunwayPendingTasks };
    },
};

/** Another project replaces the open one: remember what the open one had, then move on. */
export const sessionFolderRef: { current: string | null } = { current: null };

export const startProjectSession = (folderPath: string | null = null) => {
    const sameFolder = folderPath !== null && folderPath === app.now().projectPath;
    sessionFolderRef.current = folderPath;
    lastSavedStateRef.current = null;
    openedAsSavedRef.current = false;
    resaveWantedRef.current = false;
    waitingSinceRef.current = null;
    app.now().sameNameQuestion?.resolve(null); // the cloud queue waits for it
    // And every later save waits for this one; the takes stay pending, as when the app saves alone.
    app.now().takeFailurePrompt?.resolve('keep');
    setTakeFailurePrompt(null);
    const latest = latestProjectStateRef.current;
    const session = getProjectSession();
    const delivered = unsavedDeliveries.current();
    const inJournal = new Set(delivered.media.map(({ id }) => id));
    // Paid, and it came after the last save: the project being left gets it in its folder (#123).
    const unsaved = paidMedia.takeUnsaved(session).filter(({ id }) => !inJournal.has(id));
    replacedProjectsRef.current.set(session, { ...replacedProject(latest.path, latest.shots, latest.videoTasks, delivered), isReadOnly: app.now().readOnlyVersion !== null });
    nextProjectSession();

    // What was delivered and not saved belongs to the project left (its journal keeps it).
    unsavedDeliveries.clear();
    tellProjectChange({ sameFolder });
    if (!latest.path || app.now().readOnlyVersion !== null) return;
    if (delivered.media.length || delivered.takes.length) {
        // The page writes no journal while a project is read, and that one may be this same project, read before these came.
        const folderPath = latest.path;
        lateTakes.push(...delivered.takes.map((take) => ({ folderPath, take })));
        lateMedia.push(...delivered.media.map((item) => ({ folderPath, item: item as MediaItem })));
        const none: RunwayTaskJournal = { version: 1, shots: [], video: [] };
        void addToRunwayTaskJournal(folderPath, none, { ...none, media: delivered.media, delivered: delivered.takes }).catch((error) => console.warn('[project] the journal of a project could not be written', error));
    }
    if (unsaved.length) void keepLateMedia(session, unsaved);
};

const whereItGoes = (tasks: number, media: number) => {
    if (!app.now().projectPath) return 'this project was never saved, so what they make is lost. Save it first to keep it.';
    const collect = tasks > 0 && `${tasks === 1 ? 'the task stays' : 'the tasks stay'} in this project's task list, so you can collect ${tasks === 1 ? 'it' : 'them'} when you reopen it`;
    const added = media > 0 && `${tasks ? `what the other${media === 1 ? ' makes' : 's make'}` : 'what arrives'} is added to this project's Library`;
    return `${[collect, added].filter(Boolean).join(', and ')}.`;
};

/**
 * Paid work still running (provider jobs the app waits for). Opening, creating or closing a
 * project asks first: results that arrive later are not added to the next one. Tasks stay in this
 * project's list to collect when it is reopened, and what has no task goes to its Library (#118).
 */
export const confirmLeavingRunningWork = () => {
    const tasks = runwayTasksInFlight.count();
    const media = paidMedia.runningCount();
    const running = tasks + media;
    if (!running) return true;
    return window.confirm(`${running} paid generation${running === 1 ? ' is' : 's are'} still running for this project. If you continue, ${running === 1 ? 'its result is' : 'their results are'} not added to the project you open; ${whereItGoes(tasks, media)} Continue?`);
};

/** Who works for a project writes with these: to the open one while it is that one, and to its task journal after. */
export const writersFor = (session: number) => {
    // One set per session: paid work going on is counted by it.
    let made = writersMade.get(session);
    if (!made) writersMade.set(session, made = makeWriters(session));
    return made;
};

/**
 * Where the tasks that a provider took are listed while they run, and after if the app stopped waiting: on the shot they
 * film (#174), or in the list of the project. `isLeft`: the project of `scope` is not the open one.
 */
export const taskListOf = (session: number, isLeft: boolean) => {
    const writers = writersFor(isLeft ? session : getProjectSession());
    const shots = () => (isLeft ? leftProject(session)?.shots : projectStore.now().shotPrompts) ?? [];
    return {
        add: (task: RunwayPendingTask) => {
            const shot = task.kind === 'video' ? task.shot : undefined;
            if (shot !== undefined && shots().some((entry) => entry.shot === shot)) writers.setShotPromptsWithoutHistory((prev) => addRunwayPendingTask(prev, shot, task));
            else writers.setVideoRunwayPendingTasks((prev) => withPendingTask(prev, task));
        },
        remove: (taskId: string) => {
            const isOnShot = shots().some((entry) => entry.runwayPendingTasks?.some((task) => task.taskId === taskId));
            // Also when its shot was deleted: an Undo would bring it back.
            if (isOnShot || !isLeft) writers.setShotPromptsInWholeHistory((prev) => (prev.some((entry) => entry.runwayPendingTasks?.some((task) => task.taskId === taskId)) ? removeRunwayPendingTask(prev, taskId) : prev));
            if (!isOnShot) writers.setVideoRunwayPendingTasks((prev) => withoutPendingTask(prev, taskId));
        },
    };
};

/** A project left more than once has one journal: the one of the last time. */
const leftProject = (session: number) => {
    const project = replacedProjectsRef.current.get(session);
    return project?.folderPath ? [...replacedProjectsRef.current.values()].filter(({ folderPath }) => sameProjectFolder(folderPath, project.folderPath)).pop() : project;
};

/** Added to projects that were left, until those are opened again: one being read then may have been read before. */
let lateMedia: Array<{ folderPath: string; item: MediaItem }> = [];
let lateTakes: Array<{ folderPath: string; take: DeliveredTake }> = [];
/** Says whether it added any to the project just opened. */
export const addLateMedia = (folderPath: string): boolean => {
    const isOf = (late: { folderPath: string }) => sameProjectFolder(late.folderPath, folderPath);
    const known = new Set(projectStore.now().mediaItems.map(({ id }) => id));
    const mine = lateMedia.filter((late) => isOf(late) && !known.has(late.item.id));
    lateMedia = lateMedia.filter((late) => !isOf(late));
    mine.forEach(({ item }) => writersFor(getProjectSession()).addGeneratedMedia(item));
    const takes = lateTakes.filter(isOf).map(({ take }) => take);
    lateTakes = lateTakes.filter((late) => !isOf(late));
    if (!takes.length) return mine.length > 0;
    const { shotPrompts, videoRunwayPendingTasks, mediaItems } = projectStore.now();
    const back = restoreDeliveredResults(shotPrompts, videoRunwayPendingTasks, mediaItems, { version: 1, shots: [], video: [], delivered: takes });
    if (!back.restored) return mine.length > 0;
    setShotPromptsInWholeHistory(() => back.shots);
    setVideoRunwayPendingTasks(back.videoTasks ?? []);
    setMediaItemsInWholeHistory(() => back.mediaItems);
    unsavedDeliveries.adopt(back.unsaved);
    return true;
};

/** A paid result with no task to collect, for a project that was left (#118): its file and its place in the Library. False when one has none. */
export const keepLateMedia = async (session: number, items: MediaItem[]): Promise<boolean> => {
    let isAllKept = true;
    const isOpenAgain = () => jobEventTarget(session, getProjectSession(), replacedProjectsRef.current, app.now().projectPath) === 'open';
    const addToOpen = (item: MediaItem) => {
        openedAsSavedRef.current = false; // also when it was opened a moment ago
        writersFor(getProjectSession()).addGeneratedMedia(item);
    };
    const said: string[] = [];
    for (const item of items) {
        const folderPath = leftProject(session)?.folderPath;
        if (!folderPath) { said.push(`"${item.name}" was made for a project that was closed and never saved, so it was not kept. It was charged.`); isAllKept = false; continue; }
        // Nobody looks at it before it is written: an answer must not name a file or a service of this computer.
        if (!/^(blob:|data:(image|video|audio)\/)/i.test(item.url) && !isProviderMedia(item.url)) {
            said.push(`"${item.name}" was not added to the project in ${folderPath}: its address is not one of a provider. It was charged.`);
            isAllKept = false;
            continue;
        }
        const words = (error: unknown) => (error instanceof Error ? error.message : String(error));
        let kept = item;
        try {
            // Its file also when the project is open again: until a save, a picture in memory would be nowhere else.
            kept = { ...item, url: (await collectMediaIntoProject({ folderPath, item })).url };
        } catch (error) {
            console.warn('[project] a paid result could not be written into its project', error);
            if (!isProviderMedia(item.url) && !isOpenAgain()) {
                said.push(`"${item.name}" was made for the project in ${folderPath}, but could not be written there (${words(error)}). It was charged.`);
                isAllKept = false;
                continue;
            }
            // An address at a provider lasts for some hours, and a save asks for it again.
            said.push(`The file of "${item.name}" could not be written into the project in ${folderPath} (${words(error)}). Open and save that project today: later it may be gone. It was charged.`);
        }
        if (isOpenAgain()) { addToOpen(kept); continue; }
        lateMedia.push({ folderPath, item: kept });
        const left = leftProject(session)!;
        const extra: RunwayTaskJournal = { version: 1, shots: [], video: [], media: [deliveredMedia(kept)] };
        const known = left.journal;
        left.journal = unionTaskJournals(known, extra);
        await addToRunwayTaskJournal(folderPath, known, extra).catch((error) => {
            console.warn('[project] the journal of a project could not be written', error);
            said.push(`"${item.name}" is in the media folder of the project in ${folderPath}, but not yet in its Library (${words(error)}). Open and save that project before you close the app.`);
        });
    }
    if (!said.length) return isAllKept;
    const shown = app.now().projectNotice;
    setProjectNotice({ title: [shown?.title, 'Check a paid result'].filter(Boolean).join('. '), text: [shown?.text, ...said].filter(Boolean).join(' ') });
    return isAllKept;
};

const writersMade = new Map<number, ReturnType<typeof makeWriters>>();

const makeWriters = (session: number) => {
    const isCurrent = () => session === getProjectSession();
    const asUpdate = <T,>(value: React.SetStateAction<T>) => (typeof value === 'function' ? value as (prev: T) => T : () => value);
    const keepTasks = (journal: RunwayTaskJournal | null) => {
        const project = leftProject(session);
        if (!project || !journal) return;
        const fresh = newTasksOf(project.journal, journal);
        const known = project.journal;
        project.journal = journal;
        if (!project.folderPath) {
            console.warn('[project] a task for a project that is no longer open could not be recorded: that project was never saved');
            return;
        }
        void addToRunwayTaskJournal(project.folderPath, known, fresh).catch((error) => {
            console.warn('[project] a task for a project that is no longer open could not be recorded', error);
        });
    };
    const lateShots = (value: React.SetStateAction<ShotPrompt[]>) => {
        const project = leftProject(session);
        if (project) keepTasks(lateShotUpdate(project, asUpdate(value)));
    };
    return {
        /** Still the project these writers were made for (also seen after a workspace unmounted). */
        isCurrent,
        getLiveShots: () => (isCurrent() ? projectStore.now().shotPrompts : null),
        getScriptScenes: () => (isCurrent() ? scriptScenesNow() : []),
        /** A result for a project that is no longer open is not written into this one (copies share ids, #38). */
        setReferences: ((value) => {
            if (isCurrent()) setReferences(value);
            else console.warn('[project] a reference change for a project that is no longer open was not added here');
        }) as React.Dispatch<React.SetStateAction<ReferenceItem[]>>,
        setShotPrompts: ((value) => (isCurrent() ? setShotPrompts(value) : lateShots(value))) as React.Dispatch<React.SetStateAction<ShotPrompt[]>>,
        setShotPromptsWithoutHistory: ((value) => (isCurrent() ? setShotPromptsWithoutHistory(value) : lateShots(value))) as React.Dispatch<React.SetStateAction<ShotPrompt[]>>,
        setShotPromptsInWholeHistory: (update: (prev: ShotPrompt[]) => ShotPrompt[]) => (isCurrent() ? setShotPromptsInWholeHistory(update) : lateShots(update)),
        setVideoRunwayPendingTasks: ((value) => {
            if (isCurrent()) { setVideoRunwayPendingTasks(value); return; }
            const project = leftProject(session);
            if (project) keepTasks(lateVideoTaskUpdate(project, asUpdate(value)));
        }) as React.Dispatch<React.SetStateAction<RunwayPendingTask[]>>,
        /** Library changes undo must not take back (frames and takes of deleted shots, #42); dropped after a project switch. */
        setMediaItemsInWholeHistory: (update: (prev: MediaItem[]) => MediaItem[]) => {
            if (isCurrent()) setMediaItemsInWholeHistory(update);
            else console.warn('[project] media for a project that is no longer open was not added here');
        },
        addGeneratedMedia: (item: MediaItem) => {
            if (isCurrent()) {
                // In every undo state: Undo right after a paid generation must not remove it (review 6, L9).
                setMediaItemsInWholeHistory((prev) => (prev.some((entry) => entry.id === item.id) ? prev : [...prev, item]));
                // Paid, and only in memory until the next save (review 6, M1).
                unsavedDeliveries.recordMedia(item);
            }
            else console.warn(`[project] "${item.name}" was made for a project that is no longer open, so it was not added here`);
        },
    };
};

export const getSessionWriters = derived(() => {
    const { projectSession } = projectStore.get();
    return writersFor(projectSession);
});

/**
 * For work that reads something slowly and then writes it into the open project:
 * `const inProject = keepToProject(); const script = await inProject(read(file));`
 * throws when another project was opened while it waited.
 */
export const keepToProject = () => {
    const { isCurrent } = getSessionWriters();
    return async <T,>(work: Promise<T>): Promise<T> => {
        const value = await work;
        if (!isCurrent()) throw new Error('Another project was opened meanwhile, so the result was not added to it.');
        return value;
    };
};
