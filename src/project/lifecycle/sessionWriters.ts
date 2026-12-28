import type { ReplacedProject } from '../../utils/projectSessionGuard';
import type { RunwayTaskJournal } from '../../utils/runwayTaskJournal';
import type { MediaItem, ReferenceItem, RunwayPendingTask, ShotPrompt } from '../../types';
import { lateShotUpdate, lateVideoTaskUpdate, replacedProject } from '../../utils/projectSessionGuard';
import { unsavedDeliveries } from '../../utils/runwayTaskJournal';
import { runwayTasksInFlight } from '../../utils/runwayPendingTasks';
import React from 'react';
import { writeRunwayTaskJournal } from '../../services/projectService';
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
import { app, setTakeFailurePrompt } from '../../app/appState.ts';
import { lastSavedStateRef, openedAsSavedRef, resaveWantedRef } from './save.ts';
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
    app.now().sameNameQuestion?.resolve(null); // the cloud queue waits for it
    // And every later save waits for this one; the takes stay pending, as when the app saves alone.
    app.now().takeFailurePrompt?.resolve('keep');
    setTakeFailurePrompt(null);
    const latest = latestProjectStateRef.current;
    replacedProjectsRef.current.set(getProjectSession(), replacedProject(latest.path, latest.shots, latest.videoTasks));
    nextProjectSession();

    // What was delivered and not saved belongs to the project left (its journal keeps it).
    unsavedDeliveries.clear();
    tellProjectChange({ sameFolder });
};

/**
 * Paid work still running (provider jobs the app waits for). Opening, creating or closing a
 * project asks first: results that arrive later go to no project, though tasks stay in this
 * project's task list to collect when it is reopened.
 */
export const confirmLeavingRunningWork = () => {
    const running = runwayTasksInFlight.count();
    if (!running) return true;
    return window.confirm(`${running} paid generation${running === 1 ? ' is' : 's are'} still running for this project. If you continue, ${running === 1 ? 'its result is' : 'their results are'} not added to the project you open; ${running === 1 ? 'the task stays' : 'the tasks stay'} in this project's task list, so you can collect ${running === 1 ? 'it' : 'them'} when you reopen it. Continue?`);
};

/** Who works for a project writes with these: to the open one while it is that one, and to its task journal after. */
export const writersFor = (session: number) => {
    // One set per session: paid work going on is counted by it.
    let made = writersMade.get(session);
    if (!made) writersMade.set(session, made = makeWriters(session));
    return made;
};

const writersMade = new Map<number, ReturnType<typeof makeWriters>>();

const makeWriters = (session: number) => {
    const isCurrent = () => session === getProjectSession();
    const asUpdate = <T,>(value: React.SetStateAction<T>) => (typeof value === 'function' ? value as (prev: T) => T : () => value);
    const keepTasks = (journal: RunwayTaskJournal | null) => {
        const project = replacedProjectsRef.current.get(session);
        if (!project || !journal) return;
        project.journal = journal;
        if (!project.folderPath) {
            console.warn('[project] a task for a project that is no longer open could not be recorded: that project was never saved');
            return;
        }
        void writeRunwayTaskJournal(project.folderPath, journal).catch((error) => {
            console.warn('[project] a task for a project that is no longer open could not be recorded', error);
        });
    };
    const lateShots = (value: React.SetStateAction<ShotPrompt[]>) => {
        const project = replacedProjectsRef.current.get(session);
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
            const project = replacedProjectsRef.current.get(session);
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
