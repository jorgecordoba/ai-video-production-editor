import { rememberSites, sitesOf } from '../../utils/projectSites.ts';
import type { TakeFailureDecision } from '../../utils/shotTakes';
import { changedSinceSnapshot, createSerialRunner } from '../../utils/saveCoordinator';
import {
    initializeProjectFolder,
    probeProjectFolder,
    ProjectSaveCancelledError,
    saveProjectToFolder,
    selectProjectFolder,
} from '../../services/projectService';
import { paidMedia } from '../../services/paidMedia.ts';
import { buildRunwayTaskJournal, unsavedDeliveries } from '../../utils/runwayTaskJournal';
import { readOnlyMessage } from '../../utils/projectVersion';
import { otherProjectInFolderMessage, sameProjectFolder } from '../../utils/projectFolder';
import { syncForSaveAsCopy } from '../../utils/projectGate';
import { describeSkippedTakes, removeShotTakes, takesToRetry } from '../../utils/shotTakes';
import { backend } from '../../backend/client.ts';
import { derived, latest } from '../../state/store.ts';
import {
    getHighestShotNumber,
    getProjectSession,
    getSequenceMarkers,
    getTimelineClips,
    getTimelineTracks,
    projectStore,
    setShotPromptsWithHistory,
    INITIAL_BIBLE,
} from '../session.ts';
import {
    app,
    setChangesAfterSave,
    setIsAutoSaving,
    setIsProjectSaving,
    setLastAutoSavedAt,
    setLastSavedAt,
    setPendingTakeCount,
    setProjectCollaboration,
    setProjectName,
    setProjectPath,
    setProjectSync,
    setProjectSyncStatus,
    setResaveRequest,
    setRetryTakeCount,
    setSaveIssue,
    setTakeFailurePrompt,
} from '../../app/appState.ts';
import { getProjectName } from '../../app/access.ts';
import { nameForFile, projectLabel } from '../../utils/projectName.ts';
import { buildCollaborationForSave, handleLoadProject, openRequestsRef, refreshProjectFileMtime, upsertRecentProject, isHydratingRef } from './open.ts';
import { askAboutOutsideFiles, unreadableIssue } from './questions.ts';
import { pushProjectToCloud } from './cloud.ts';
import { AUTOSAVE_META_KEY } from '../../app/appConfig.ts';

export const autosaveTimerRef: { current: number | null } = { current: null };

export const lastAutoSaveRef: { current: number } = { current: 0 };

/** What was paid and is only in this page is saved in seconds (#167), but a save that fails is not tried again that soon. */
const PAID_WAIT_MS = 3000;
const lastFailedSaveRef = { current: 0 };
const soonerIfPaid = (ms: number) => (paidMedia.isWaitingSince(lastFailedSaveRef.current) ? Math.min(ms, PAID_WAIT_MS) : ms);

// Every save (manual, Save As, autosave, agents) runs through one queue and reads the latest
// state when its turn comes: two saves at once raced on project.json.tmp and on new take names.
export const saveRunnerRef = { current: createSerialRunner() };

const saveState = derived(() => {
    const { storyBible, references, shotPrompts, mediaItems, videoRunwayPendingTasks } = projectStore.get();
    const { projectName, projectSync, mcpExtras, waveformCache, sceneWallState, keptFields, reviewData, namingTemplates, usageLedger, costSettings } = app.get();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    const sequenceMarkers = getSequenceMarkers();
    return {
        projectName,
        storyBible,
        sync: projectSync,
        references,
        shotPrompts,
        mediaItems,
        timelineClips,
        timelineTracks,
        sequenceMarkers,
        moduleExtras: mcpExtras,
        waveformCache,
        sceneWall: sceneWallState,
        keptFields,
        reviewData,
        namingTemplates,
        usageLedger,
        costSettings,
        videoRunwayPendingTasks,
    };
});

/** What a save writes: always the state of now, also when a long task asks for it. */
export const getSaveState = () => latest(saveState);

/** What the last save of the open project wrote. Null: nothing saved yet, or the last try failed. */
export const lastSavedStateRef: { current: Record<string, unknown> | null } = { current: null };

/** A project was just opened with nothing to write: its state is what the last save wrote. */
export const openedAsSavedRef = { current: false };

export const currentSaveState = () => {
    const { projectPath, projectCollaboration } = app.now();
    return ({ ...getSaveState(), projectPath, collaboration: projectCollaboration });
};

/** Waveforms do not count: they are only calculated again, so nothing is written because of them alone (#161). */
export const changedSinceSave = () => !lastSavedStateRef.current || changedSinceSnapshot(lastSavedStateRef.current, currentSaveState()).some((key) => key !== 'waveformCache');

/** Something of the open project waits for a save. A read-only project cannot have one. */
export const hasUnsavedWork = () => Boolean(app.now().projectPath) && app.now().readOnlyVersion === null && changedSinceSave();

/** Whether the browser asks before the page goes: also for what no save can keep, and for a paid result with no task to collect. */
export const losesWorkIfClosed = () => {
    if (paidMedia.runningCount()) return true;
    if (app.now().projectPath) return changedSinceSave();
    const { shotPrompts, mediaItems, references, storyBible } = projectStore.now();
    return shotPrompts.length + mediaItems.length + references.length > 0 || storyBible !== INITIAL_BIBLE; // an agent's project without a folder
};

/** Since when a change waits for an autosave. */
export const waitingSinceRef: { current: number | null } = { current: null };

/** A save was asked for even without changes: takes to try again, files to copy. */
export const resaveWantedRef = { current: false };

export const toSaveSnapshot = (state: ReturnType<typeof getSaveState>, collaboration: ReturnType<typeof buildCollaborationForSave>): Parameters<typeof saveProjectToFolder>[1] => {
    const { shotPrompts: shots, projectName: _name, ...rest } = state; // the name is given apart
    return { ...rest, collaboration, projectHub: { shotPrompts: shots, lastShotNumber: getHighestShotNumber() } };
};

export const getRunwayJournalSignature = derived(() => {
    const { shotPrompts, videoRunwayPendingTasks } = projectStore.get();
    const { unsavedResults } = app.get();
    return JSON.stringify(buildRunwayTaskJournal(shotPrompts, videoRunwayPendingTasks, unsavedResults));
});

export const runwayJournalWrittenRef: { current: { path: string | null; signature: string } } = { current: { path: null, signature: '' } };

export const requestResaveIfChanged = (state: ReturnType<typeof getSaveState>) => {
    const { autosaveSettings } = app.get();
    if (!changedSinceSnapshot(state, getSaveState()).length) return;
    if (autosaveSettings.enabled) {
        setResaveRequest((value) => value + 1);
        return;
    }
    // No autosave to pick them up: say so instead of letting the user think everything is saved.
    setChangesAfterSave(true);
};

export const handleSaveProject = () => saveProjectAt();

/** Save the project; a new project goes to targetFolder (agents) or a folder the user picks. */
export const saveProjectAt = (targetFolder?: string, opts?: { name?: string; throwOnError?: boolean; asNew?: boolean; request?: number }) => (opts?.asNew && !opts.request
        ? openRequestsRef.current.during((request) => saveProjectInFolder(targetFolder, { ...opts, request })) // it is reopened from the new folder
        : saveProjectInFolder(targetFolder, opts));

export const saveProjectInFolder = async (targetFolder?: string, opts?: { name?: string; throwOnError?: boolean; asNew?: boolean; request?: number }) => {
    const { projectPath } = app.get();
    if (app.now().readOnlyVersion !== null) {
        const message = readOnlyMessage(app.now().readOnlyVersion);
        if (opts?.throwOnError) throw new Error(message);
        alert(message);
        return null;
    }
    // asNew: "Save as" — write the current project into targetFolder and keep working there.
    // The folder is picked before queueing (the dialog must not wait for an autosave).
    let folderPath = opts?.asNew ? null : projectPath;
    const session = getProjectSession(); // of the project asked for: another one may open while the folder is chosen or checked
    const isNewFolder = !folderPath;
    if (!folderPath) {
        try {
            folderPath = targetFolder || await selectProjectFolder();
        } catch (e) {
            if (opts?.throwOnError) throw e;
            alert(`Project save failed: ${e instanceof Error ? e.message : String(e)}`);
            return null;
        }
        if (!folderPath) return null;
        // Another project already lives there (review 4, L8): saving would replace its
        // project.json and overwrite its files with the same names. Agents get an error; the
        // user is asked. Save As into the open project's own folder is not "another project".
        if (!sameProjectFolder(folderPath, projectPath)) {
            const probe = await probeProjectFolder(folderPath).catch(() => ({ exists: false }));
            if (probe?.exists) {
                const warning = otherProjectInFolderMessage(folderPath);
                if (opts?.throwOnError) throw new Error(`${warning} Choose an empty folder.`);
                if (!window.confirm(`${warning}\n\nSave here anyway?`)) return null;
            }
        }
    }
    const targetPath = folderPath;
    return saveRunnerRef.current.run(() => saveProjectNow(targetPath, isNewFolder, opts, session));
};

export const saveProjectNow = async (folderPath: string, isNewFolder: boolean, opts?: { name?: string; throwOnError?: boolean; asNew?: boolean; asNewAttempt?: number; request?: number }, session = getProjectSession()): Promise<{ folderPath: string; savedAt: string; name: string } | null> => {
    const { projectName, projectSync } = app.get();
    const { storyBible } = projectStore.get();
    // Queued for a project that has since been closed or replaced: the state now in memory
    // belongs to another project and must not be written into this folder.
    if (session !== getProjectSession()) {
        const message = `Save of ${folderPath} skipped: another project was opened before it started.`;
        if (opts?.throwOnError) throw new Error(message);
        console.warn('[project]', message);
        return null;
    }
    try {
        if (isNewFolder) await initializeProjectFolder(folderPath);
        // Creating the folder waited: the state read below must still be this project's.
        if (session !== getProjectSession()) {
            const message = `Save of ${folderPath} skipped: another project was opened before it started.`;
            if (opts?.throwOnError) throw new Error(message);
            console.warn('[project]', message);
            return null;
        }
        setIsProjectSaving(true);
        waitingSinceRef.current = null; // what changes from here on waits for a pause of its own
        const collaborationForSave = buildCollaborationForSave();
        const givenName = opts?.name || projectName;
        const label = projectLabel(givenName, storyBible.title, folderPath);
        // The latest state, not this render's: the save may have waited for another one.
        const stateAtStart = getSaveState();
        const deliveredMark = unsavedDeliveries.mark();
        const startedAt = Date.now();
        const { savedAt, skippedTakes, pendingTakes, removedTakes, unreadableAssets, outsideFiles } = await saveProjectToFolder(
            folderPath,
            // Save As: the copy is not linked to the original's cloud file (it would publish over it).
            opts?.asNew ? { ...toSaveSnapshot(stateAtStart, collaborationForSave), sync: syncForSaveAsCopy(stateAtStart.sync) } : toSaveSnapshot(stateAtStart, collaborationForSave),
            nameForFile(givenName),
            // Agents' saves (throwOnError) don't stop to ask; failed takes stay pending as in autosave.
            opts?.throwOnError ? {} : {
                onTakeFailures: async (failures) => (session !== getProjectSession()
                    ? 'keep' // another project is on the screen now: not asked over it, the takes stay pending
                    : new Promise<TakeFailureDecision>((resolve) => setTakeFailurePrompt({ failures, resolve }))),
            },
        );
        // Another project was opened while this one was being written: the files are saved, but
        // nothing here (folder, name, removed takes) applies to the project now open.
        if (session !== getProjectSession()) return { folderPath, savedAt, name: label };
        // Another one is about to open: the copy is complete, and the open project stays in its folder.
        if (opts?.asNew && opts.request && !openRequestsRef.current.isNewest(opts.request)) return { folderPath, savedAt, name: label };
        // Only now does the project live in the new folder (Save As / first save): a failed or
        // cancelled save leaves the app on its previous folder.
        if (isNewFolder) setProjectPath(folderPath);
        // The copy is not linked to the original's cloud files, also if it is not reopened below.
        if (opts?.asNew) setProjectSync((prev) => syncForSaveAsCopy(prev));
        // Delivered results recorded before the save started are in project.json now.
        unsavedDeliveries.clearThrough(deliveredMark);
        rememberSites(folderPath, sitesOf([stateAtStart.mediaItems, stateAtStart.shotPrompts, stateAtStart.references, stateAtStart.storyBible, stateAtStart.reviewData])); // they were on the screen here
        paidMedia.saved([stateAtStart.mediaItems, stateAtStart.shotPrompts, stateAtStart.references, stateAtStart.storyBible], startedAt);
        setChangesAfterSave(false);
        setSaveIssue(unreadableIssue(unreadableAssets));
        askAboutOutsideFiles(outsideFiles);
        if (removedTakes.length) setShotPromptsWithHistory((prev) => removeShotTakes(prev, removedTakes));
        setPendingTakeCount(pendingTakes.length);
        setRetryTakeCount(takesToRetry(pendingTakes));
        setLastSavedAt(savedAt);
        if (opts?.name) setProjectName(opts.name); // else it may have been renamed while it was saved
        const written = { ...stateAtStart, projectName: givenName };
        lastSavedStateRef.current = { ...written, projectPath: folderPath, collaboration: collaborationForSave };
        setLastAutoSavedAt(null);
        setProjectCollaboration(collaborationForSave);
        setProjectSyncStatus(prev => ({
            ...prev,
            state: projectSync.provider ? 'up-to-date' : prev.state,
            message: skippedTakes.length ? describeSkippedTakes(skippedTakes) : projectSync.provider ? 'Saved to disk.' : prev.message,
        }));
        refreshProjectFileMtime(folderPath);
        if (!opts?.asNew && projectSync.provider && projectSync.autoSync !== false && backend().project) {
            pushProjectToCloud(folderPath);
        }
        upsertRecentProject({
            path: folderPath,
            name: projectLabel(app.now().projectName, storyBible.title, folderPath), // with a name given meanwhile
            lastOpened: new Date().toISOString(),
            lastSavedAt: savedAt,
            projectGroup: storyBible.projectGroup,
            projectSubgroup: storyBible.projectSubgroup,
        });
        // Save As: the state in memory still points at the old folder's files (Save As may also
        // rename takes). Reopen the project from the new folder, unless something changed while
        // saving (a reload would drop it). Then save again first, so the changes are on disk too,
        // and reopen once a save finishes with nothing changed (review 5, R5-4); before, the
        // project kept using the old folder's files until it was reopened by hand.
        const changedDuringSave = changedSinceSnapshot(written, getSaveState()).length > 0;
        if (opts?.asNew && !changedDuringSave) {
            await handleLoadProject(folderPath, false, { request: opts.request });
        } else if (opts?.asNew && (opts.asNewAttempt ?? 0) < 2) {
            return await saveProjectNow(folderPath, false, { ...opts, asNewAttempt: (opts.asNewAttempt ?? 0) + 1 }, session);
        } else {
            requestResaveIfChanged(written);
        }
        return { folderPath, savedAt, name: label };
    } catch (e) {
        if (e instanceof ProjectSaveCancelledError) {
            setProjectSyncStatus(prev => ({ ...prev, message: 'Save cancelled.' }));
            return null;
        }
        const msg = e instanceof Error ? e.message : String(e);
        // The header said "Saved" after it.
        if (session === getProjectSession()) setSaveIssue({ label: 'Not saved', detail: `The last save failed: ${msg}` });
        if (opts?.throwOnError) throw e;
        alert(`Project save failed: ${msg}`);
        return null;
    } finally {
        setIsProjectSaving(false);
    }
};

export const runAutoSave = async () => {
    const { autosaveSettings, projectPath, isProjectSaving, isProjectLoading, isAutoSaving, projectSyncStatus, projectSync } = app.get();
    const { storyBible } = projectStore.get();
    if (!autosaveSettings.enabled || app.now().readOnlyVersion !== null) return;
    if (!projectPath || isProjectSaving || isProjectLoading || isAutoSaving) return;
    // Another save is running or queued: it re-requests an autosave if state changed meanwhile.
    if (saveRunnerRef.current.isBusy()) {
        // Not every one of them does (the link of an upload): look again later.
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = window.setTimeout(() => { void runAutoSave(); }, soonerIfPaid(autosaveSettings.debounceMs));
        return;
    }
    if (projectSyncStatus.state === 'incoming') return;
    // Saved by hand since this was scheduled: another save would only upload the same again.
    if (!resaveWantedRef.current && !changedSinceSave()) return;
    const now = Date.now();
    const sinceLast = now - lastAutoSaveRef.current;
    const interval = soonerIfPaid(autosaveSettings.minIntervalMs);
    if (sinceLast < interval) {
        // Too soon after the last autosave: try again when allowed instead of dropping the change.
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = window.setTimeout(() => { void runAutoSave(); }, interval - sinceLast);
        return;
    }
    const saveFolder = projectPath;
    const session = getProjectSession();
    await saveRunnerRef.current.run(async () => {
        if (session !== getProjectSession()) return; // the project was closed or replaced
        setIsAutoSaving(true);
        resaveWantedRef.current = false;
        waitingSinceRef.current = null; // also when it fails: the next try waits again
        try {
            const collaborationForSave = buildCollaborationForSave();
            const stateAtStart = getSaveState();
            const deliveredMark = unsavedDeliveries.mark();
            const startedAt = Date.now();
            const { savedAt, skippedTakes, pendingTakes, unreadableAssets, outsideFiles } = await saveProjectToFolder(
                saveFolder,
                toSaveSnapshot(stateAtStart, collaborationForSave),
                nameForFile(stateAtStart.projectName),
            );
            if (session !== getProjectSession()) return;
            unsavedDeliveries.clearThrough(deliveredMark);
            paidMedia.saved([stateAtStart.mediaItems, stateAtStart.shotPrompts, stateAtStart.references, stateAtStart.storyBible], startedAt);
            lastAutoSaveRef.current = Date.now();
            lastSavedStateRef.current = { ...stateAtStart, projectPath: saveFolder, collaboration: collaborationForSave };
            setChangesAfterSave(false);
            setSaveIssue(unreadableIssue(unreadableAssets));
            askAboutOutsideFiles(outsideFiles);
            setLastAutoSavedAt(savedAt);
            setPendingTakeCount(pendingTakes.length);
            setRetryTakeCount(takesToRetry(pendingTakes));
            setProjectCollaboration(collaborationForSave);
            setProjectSyncStatus(prev => ({
                ...prev,
                state: projectSync.provider ? 'up-to-date' : prev.state,
                message: skippedTakes.length ? describeSkippedTakes(skippedTakes) : projectSync.provider ? 'Auto-saved to disk.' : prev.message,
            }));
            refreshProjectFileMtime(projectPath);
            if (projectSync.provider && projectSync.autoSync !== false && backend().project) {
                pushProjectToCloud(projectPath);
            }
            localStorage.setItem(
                AUTOSAVE_META_KEY,
                JSON.stringify({
                    projectPath,
                    name: getProjectName(),
                    savedAt,
                }),
            );
            upsertRecentProject({
                path: projectPath,
                name: getProjectName(),
                lastOpened: new Date().toISOString(),
                lastSavedAt: savedAt,
                projectGroup: storyBible.projectGroup,
                projectSubgroup: storyBible.projectSubgroup,
            });
            requestResaveIfChanged(stateAtStart);
        } catch (e) {
            console.error('Auto-save failed', e);
            // Not only in the console: everything since the last good save is at risk.
            if (session === getProjectSession()) {
                lastSavedStateRef.current = null; // tried again
                lastFailedSaveRef.current = Date.now();
                lastAutoSaveRef.current = Date.now(); // but no sooner than after one that went well
                setSaveIssue({ label: 'Auto-save failed', detail: `Auto-save failed: ${e instanceof Error ? e.message : String(e)}. Save manually (Ctrl+S) to see the error.` });
            }
        } finally {
            setIsAutoSaving(false);
        }
    });
};

export const getCloudHasChanges = derived(() => app.get().projectSyncStatus.state === 'incoming');

export const scheduleAutoSave = () => {
    const { autosaveSettings, projectPath, isProjectSaving, isProjectLoading, isAutoSaving } = app.get();
    if (!autosaveSettings.enabled) {
        waitingSinceRef.current = null;
        if (autosaveTimerRef.current) {
            window.clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = null;
        }
        return;
    }
    if (!projectPath || isProjectSaving || isProjectLoading || isAutoSaving) return;
    if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
    }
    if (getCloudHasChanges()) {
        // Another computer's version is on disk. When the user has decided, the wait starts again: a failed pull says so for a moment.
        waitingSinceRef.current = null;
        return;
    }
    // Each change waits for a pause, but not for ever: images that arrive one after another would never be saved.
    const { debounceMs, minIntervalMs } = autosaveSettings;
    waitingSinceRef.current ??= Date.now();
    const left = waitingSinceRef.current + Math.max(debounceMs, minIntervalMs) - Date.now();
    // The settings when it runs, not when it was scheduled: auto-sync may have been turned off meanwhile.
    autosaveTimerRef.current = window.setTimeout(() => { void runAutoSave(); }, Math.max(0, Math.min(soonerIfPaid(debounceMs), left)));
};

/** After any change of the project or of what can hold a save: the first look at an opened project is what was saved. */
export const saveSoonIfChanged = () => {
    if (openedAsSavedRef.current) {
        openedAsSavedRef.current = false;
        lastSavedStateRef.current = currentSaveState();
    }
    if (isHydratingRef.current || !app.now().projectPath) return;
    // This also runs when a save or an upload ends and when the cloud status changes. Without a
    // change since the last save, saving again would upload the project every few seconds.
    if (changedSinceSave()) scheduleAutoSave();
    else waitingSinceRef.current = null;
    setChangesAfterSave(hasUnsavedWork());
};

// Takes a save could not copy yet (its limits, a slow host): tried again without waiting for an
// edit, as their links expire. Slowly, because each save of a synced project is uploaded.
// Given up after some tries in a row that copied none (the next edit's save still tries them).
export const takeRetriesRef = { current: { session: 0, count: 0, tries: 0 } };
