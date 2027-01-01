import { latest } from '../../state/store.ts';
import { offered } from '../../config/offered.ts';
import type { ProjectSyncConfig, RecentProject } from '../../types';
import { createOpenRequests, prepareOpenedProject } from '../../utils/openedProject';
import {
    createProjectInFolder,
    forgetOutsideFiles,
    initializeProjectFolder,
    loadProjectFromFolder,
    openProjectFolder,
    probeProjectFolder,
    selectProjectFolder,
    statProjectFile,
} from '../../services/projectService';
import { isKnownCloudLink } from '../../utils/cloudLink';
import { unsavedDeliveries } from '../../utils/runwayTaskJournal';
import { readOnlyMessage, recoveredMessage } from '../../utils/projectVersion';
import { allowSites } from '../../utils/projectSites.ts';
import { unopenedMessage } from '../../utils/unopenedPaths.ts';
import { otherProjectInFolderMessage } from '../../utils/projectFolder';
import { NO_KEPT_FIELDS } from '../../utils/unknownFields';
import { changedSinceSnapshot } from '../../utils/saveCoordinator';
import { cleanName } from '../../utils/projectName.ts';
import { joinProjectFolder, newProjectFolderProblem, projectFolderName, TAB_PROJECT_KEY } from '../../utils/projectGate';
import {
    app,
    setActiveTrackId,
    setActiveWorkspace,
    setChangesAfterSave,
    setCloudIssue,
    setCostSettings,
    setIsPlaying,
    setIsProjectLoading,
    setKeptFields,
    setLastAutoSavedAt,
    setLastSavedAt,
    setLatestAgentActivity,
    setMcpExtras,
    setNamingTemplates,
    setOpenedCloudLink,
    setPendingTakeCount,
    setPlayheadPosition,
    setProjectCollaboration,
    setProjectDialog,
    setProjectGateBusy,
    setProjectGateError,
    setProjectHubActivePhase,
    setProjectHubActiveShotNumber,
    setProjectHubRequestedPhase,
    setProjectName,
    setProjectNotice,
    setProjectPath,
    setProjectSync,
    setProjectSyncStatus,
    setReadOnlyVersion,
    setRecentProjects,
    setRetryTakeCount,
    setReviewData,
    setSaveIssue,
    setSceneWallState,
    setSelectedClipId,
    setStartupResolved,
    setUsageLedger,
    setVideoGenSeed,
    setWaveformCache,
} from '../../app/appState.ts';
import { getActiveProfile, getProjectName, getProjectPath } from '../../app/access.ts';
import {
    getProjectSession,
    INITIAL_BIBLE,
    INITIAL_TRACKS,
    resetHighestShotNumber,
    resetMediaItems,
    resetReferences,
    resetShotPrompts,
    resetTimeline,
    setStoryBible,
    setVideoRunwayPendingTasks,
} from '../session.ts';
import { addLateMedia, confirmLeavingRunningWork, sessionFolderRef, startProjectSession } from './sessionWriters.ts';
import { askAboutOutsideFiles, clearOpenedQuestions } from './questions.ts';
import { autosaveTimerRef, changedSinceSave, getSaveState, openedAsSavedRef, resaveWantedRef, saveProjectAt, saveRunnerRef } from './save.ts';
import { DEFAULT_PROJECT_COLLABORATION, DEFAULT_PROJECT_SYNC, INITIAL_REVIEW_DATA, nextPaint } from '../../app/appConfig.ts';
import { DEFAULT_COST_SETTINGS, INITIAL_USAGE_LEDGER } from '../../app/costRates.ts';

export const isHydratingRef = { current: false };

/** The load that shows the project as loading, and which project was asked for last (#80). */
export const loadShownRef = { current: 0 };

export const openRequestsRef = { current: createOpenRequests() };

export const projectFileMtimeRef: { current: number | null } = { current: null };

export const upsertRecentProject = (entry: RecentProject) => {
    setRecentProjects(prev => {
        const existing = prev.find(item => item.path === entry.path);
        const merged: RecentProject = {
            ...existing,
            ...entry,
            lastSavedAt: entry.lastSavedAt ?? existing?.lastSavedAt ?? null,
        };
        const next = [merged, ...prev.filter(item => item.path !== entry.path)].slice(0, 8);
        localStorage.setItem('recent_projects_v1', JSON.stringify(next));
        sessionStorage.setItem(TAB_PROJECT_KEY, merged.path); // of this tab only
        return next;
    });
};

export const refreshProjectFileMtime = async (folderOverride?: string) => {
    const { projectPath } = app.get();
    const target = folderOverride || projectPath;
    if (!target) return;
    try {
        const stat = await statProjectFile(target);
        if (stat?.exists && typeof stat.mtimeMs === 'number') {
            projectFileMtimeRef.current = stat.mtimeMs;
        }
    } catch {
    }
};

export const buildCollaborationForSave = () => {
    const { projectCollaboration } = app.get();
    const activeProfile = getActiveProfile();
    const now = new Date().toISOString();
    const name = activeProfile?.name?.trim() || 'Unknown';
    return {
        ...projectCollaboration,
        lastModifiedBy: name,
        lastModifiedAt: now,
    };
};

export const mergeProjectSyncIntoRaw = (raw: string, sync: ProjectSyncConfig) => {
    try {
        const parsed = JSON.parse(raw);
        parsed.sync = sync;
        return JSON.stringify(parsed, null, 2);
    } catch {
        return raw;
    }
};

/** No project is loading any more, also if an older one is still being read: nobody waits for it. */
export const endProjectLoad = () => {
    loadShownRef.current = 0;
    setIsProjectLoading(false);
    isHydratingRef.current = false;
};

export const handleLoadProject = async (folderOverride?: string, leavingConfirmed = false, opts: { onError?: (message: string) => void; request?: number; replaced?: boolean } = {}): Promise<boolean> => {
    if (!leavingConfirmed && !confirmLeavingRunningWork()) return false;
    try {
        // One window: it marks the folders that are projects, and Cancel is a no (#202).
        const selectedPath = folderOverride || await selectProjectFolder();
        if (!selectedPath) return false;
        const folderPath = selectedPath.toLowerCase().endsWith('.json')
            ? selectedPath.replace(/[/\\][^/\\]+$/, '')
            : selectedPath;
        // Picked just now, unless whoever called asked before waiting for something else.
        return opts.request
            ? await readAndOpenProject(folderPath, opts.request, opts.onError, opts.replaced)
            : await openRequestsRef.current.during((request) => readAndOpenProject(folderPath, request, opts.onError));
    } catch (e) {
        const msg = `Project load failed: ${e instanceof Error ? e.message : String(e)}`;
        if (opts.onError) opts.onError(msg);
        else alert(msg);
        return false;
    }
};

/** The user said no to the sites of a project: not a failure, so no window says it. */
const NOT_WANTED = 'The project was not opened, and nothing was loaded from the internet.';

/** `replaced`: a pull changed the open project on disk, so it is read again also when another one waits to open. */
export const readAndOpenProject = async (folderPath: string, request: number, onError?: (message: string) => void, replaced = false): Promise<boolean> => {
    const requests = openRequestsRef.current;
    if (!requests.take(request, replaced)) return false;
    const isNewest = () => requests.isNewest(request, replaced);
    loadShownRef.current = request;
    try {
        isHydratingRef.current = true;
        setIsProjectLoading(true);
        const project = await loadProjectFromFolder(folderPath, { ask: true });
        // Another project was asked for while this one was read: that one stays, or is about to open.
        if (!isNewest()) return false;
        if (!allowSites(folderPath, project, (text) => window.confirm(text))) {
            onError?.(NOT_WANTED);
            return false;
        }
        // Everything that can fail on a damaged project comes before the first change (#80).
        const opened = prepareOpenedProject(project, {
            storyBible: INITIAL_BIBLE,
            collaboration: DEFAULT_PROJECT_COLLABORATION,
            sync: DEFAULT_PROJECT_SYNC,
            tracks: INITIAL_TRACKS,
            usageLedger: INITIAL_USAGE_LEDGER,
            costSettings: DEFAULT_COST_SETTINGS,
        });
        // The cloud link comes from project.json: one this computer does not know waits for an answer.
        const askCloud = offered.cloudSync && opened.sync.autoSync !== false && !isKnownCloudLink(opened.sync, opened.name, folderPath);
        startProjectSession(folderPath);
        // A dialog that waits for an older one that does not answer (a disk that is gone) would cover this one.
        gateOwnerRef.current = null;
        setProjectGateBusy(null);
        setStartupResolved(true);
        project.adoptOutsideFiles();
        // Results delivered after the last save came back from the task journal: they stay in it
        // until a save writes them into project.json (review 6, M1).
        unsavedDeliveries.adopt(project.journalUnsaved);
        setChangesAfterSave(project.journalRestoredCount > 0);
        setSaveIssue(null);
        setStoryBible(opened.storyBible);
        setProjectCollaboration(opened.collaboration);
        setProjectSync(askCloud ? { ...opened.sync, autoSync: false } : opened.sync);
        clearOpenedQuestions();
        if (askCloud) setOpenedCloudLink({ sync: opened.sync, name: opened.name });
        askAboutOutsideFiles(project.outsideFiles);
        setReadOnlyVersion(project.newerVersion);
        const notes = [
            ...(project.newerVersion !== null ? [{ title: 'Read-only project', text: readOnlyMessage(project.newerVersion) }] : []),
            ...(project.recoveredFromBackup ? [{ title: 'The previous save was opened', text: recoveredMessage(project.recoveryReason, project.unreadableKept) }] : []),
            ...(project.unopenedPaths.length ? [{ title: project.unopenedPaths.length === 1 ? 'A file was not opened' : `${project.unopenedPaths.length} files were not opened`, text: unopenedMessage(project.unopenedPaths) }] : []),
        ];
        // A pull or a reload of the same project says it again: it is about what is on disk now.
        setProjectNotice(notes.length ? { title: notes.map((note) => note.title).join('. '), text: notes.map((note) => note.text).join(' ') } : null);
        setProjectSyncStatus(project.newerVersion !== null
            ? { state: 'idle', message: 'Read-only.' }
            : project.journalRestoredCount > 0
            ? { state: 'idle', message: `${project.journalRestoredCount} result${project.journalRestoredCount === 1 ? '' : 's'} delivered after the last save came back from pending-tasks.json. Save the project to keep ${project.journalRestoredCount === 1 ? 'it' : 'them'}.` }
            : { state: 'idle' });
        resetReferences(opened.references);
        resetHighestShotNumber(opened.highestShotNumber);
        resetShotPrompts(opened.shotPrompts);
        // The header's "N takes not saved yet" belongs to this project, not the one before.
        setPendingTakeCount(project.pendingTakeCount);
        setRetryTakeCount(0); // known after the first save
        setReviewData(opened.reviewData);
        setNamingTemplates(opened.namingTemplates);
        setUsageLedger(opened.usageLedger);
        setCostSettings(opened.costSettings);
        setVideoRunwayPendingTasks(opened.videoRunwayPendingTasks);
        resetMediaItems(opened.mediaItems);
        resetTimeline({ clips: opened.timelineClips, tracks: opened.timelineTracks, markers: opened.sequenceMarkers, montage: 0 });
        setMcpExtras(opened.moduleExtras);
        setActiveTrackId(opened.timelineTracks[0]?.id || null);
        setWaveformCache(opened.waveformCache);
        setSceneWallState(opened.sceneWall);
        setKeptFields(opened.keptFields);
        setVideoGenSeed(null);
        setSelectedClipId(null);
        setPlayheadPosition(0);
        setIsPlaying(false);
        // Results of the journal, takes not saved yet and a recovered project still need a save.
        openedAsSavedRef.current = project.newerVersion !== null || !project.journalRestoredCount && !project.pendingTakeCount && !project.recoveredFromBackup;
        setProjectPath(folderPath);
        if (addLateMedia(folderPath)) openedAsSavedRef.current = false;
        setProjectName(opened.name);
        setLastSavedAt(opened.savedAt);
        setLastAutoSavedAt(null);
        setActiveWorkspace('PROJECT');
        projectFileMtimeRef.current = null;
        refreshProjectFileMtime(folderPath);
        upsertRecentProject({
            path: folderPath,
            name: getProjectName(),
            lastOpened: new Date().toISOString(),
            lastSavedAt: opened.savedAt,
            projectGroup: opened.storyBible.projectGroup,
            projectSubgroup: opened.storyBible.projectSubgroup,
        });
        return true;
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Nobody waits for it any more: another project was asked for.
        if (!isNewest()) console.warn('[project] a project that is no longer wanted could not be opened:', msg);
        else if (onError) onError(`Project load failed: ${msg}`);
        else alert(`Project load failed: ${msg}`);
        return false;
    } finally {
        if (loadShownRef.current === request) endProjectLoad(); // not when a later one is loading
    }
};

export const handleSelectProjectFolder = async () => {
    if (!confirmLeavingRunningWork()) return;
    try {
        const folderPath = await selectProjectFolder();
        if (!folderPath) return;
        const probe = await probeProjectFolder(folderPath);
        if (probe.exists) {
            const shouldLoad = window.confirm('An existing project was found in this folder. Load it now?');
            if (shouldLoad) {
                await handleLoadProject(folderPath, true);
                return;
            }
            // Starting here instead would replace that project at the first save (review 4, L8).
            if (app.now().readOnlyVersion === null && !window.confirm(`${otherProjectInFolderMessage(folderPath)}\n\nStart the current project in this folder anyway?`)) return;
        }
        // The new folder would get what is on screen in this app's older format.
        if (app.now().readOnlyVersion !== null) {
            alert(readOnlyMessage(app.now().readOnlyVersion));
            return;
        }
        const isWanted = await openRequestsRef.current.during(async (request) => {
            await initializeProjectFolder(folderPath);
            return openRequestsRef.current.take(request);
        });
        if (!isWanted) return; // another project was asked for meanwhile
        endProjectLoad();
        startProjectSession(folderPath);
        setProjectPath(folderPath);
        setProjectName(null);
        setProjectCollaboration(DEFAULT_PROJECT_COLLABORATION);
        setProjectSync(DEFAULT_PROJECT_SYNC);
        // Its shots and references stay, and so does what they keep outside.
        setOpenedCloudLink(null);
        setCloudIssue(null);
        setProjectNotice(null);
        setProjectSyncStatus({ state: 'idle' });
        setUsageLedger(INITIAL_USAGE_LEDGER);
        setCostSettings(DEFAULT_COST_SETTINGS);
        setVideoRunwayPendingTasks([]);
        setSceneWallState(null);
        setKeptFields(NO_KEPT_FIELDS);
        setVideoGenSeed(null);
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        alert(`Project folder setup failed: ${msg}`);
    }
};

/**
 * Leave the open project (#31): paid work still running is confirmed as before, then the project
 * is saved (it always has a folder now). A failed save asks before anything is left behind.
 */
/** Save the open project before another replaces it. A pull that ends meanwhile reads the same one again: then that is what is saved. */
export const saveBeforeLeaving = async (opts?: { throwOnError?: boolean }) => {
    for (;;) {
        const session = getProjectSession();
        const folder = getProjectPath();
        const wasReadAgain = () => session !== getProjectSession() && Boolean(folder) && sessionFolderRef.current === folder;
        const saved = await saveProjectAt(undefined, opts).catch((error) => { if (wasReadAgain()) return null; throw error; });
        if (!wasReadAgain()) return saved;
        await nextPaint();
        await nextPaint();
    }
};

export const mayLeaveReadOnly = () => !changedSinceSave() || window.confirm('This project is read-only: what you changed or generated in it is not saved. Lose it?');

/**
 * False when the open project is on the disk as it is here: a save would only make another tab that has it open unable to
 * save its changes, and write one of an older format again (#161). Takes that wait to be copied are tried once more: their
 * addresses expire.
 */
export const needsSaveBeforeLeaving = () => Boolean(app.now().pendingTakeCount) || resaveWantedRef.current || saveRunnerRef.current.isBusy() || changedSinceSave();

export const leaveCurrentProject = async (): Promise<boolean> => {
    if (!confirmLeavingRunningWork()) return false;
    if (!getProjectPath()) return true;
    if (app.now().readOnlyVersion !== null) return mayLeaveReadOnly();
    if (!needsSaveBeforeLeaving()) return true;
    // The project being left: if another one is opened meanwhile (an agent), this leave is over.
    const folder = getProjectPath();
    let session = getProjectSession();
    try {
        // Edits made while a save runs are not in it: save again (twice at most), then ask.
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const before = getSaveState();
            // The interactive save: takes that can't be read open the take-failure dialog (review #31).
            const saved = await saveBeforeLeaving();
            if (session !== getProjectSession() && sessionFolderRef.current !== folder) return false;
            if (!saved) return window.confirm('The open project was not saved. Leave it without saving?');
            if (session !== getProjectSession()) { session = getProjectSession(); continue; } // compared with what was read again
            if (changedSinceSnapshot(before, getSaveState()).length === 0) return true;
        }
        return window.confirm('The project changed while it was being saved, and the last changes are not saved. Leave it anyway?');
    } catch (error) {
        if (session !== getProjectSession()) return false;
        const message = error instanceof Error ? error.message : String(error);
        return window.confirm(`The open project could not be saved (${message}). Leave it without saving?`);
    }
};

/** Open a project (a recent one, or one picked from disk), saving the open one first. */
/** Asked for now, before the save of the open one; without a path it is when the user picks it. */
export const openProjectSafely = (path?: string) => (path ? openRequestsRef.current.during((request) => openAfterLeaving(path, request)) : openAfterLeaving());

/** The dialog says what the last one to use it is doing; only that one clears it. */
export const gateOwnerRef: { current: object | null } = { current: null };

export const showGateBusy = (label: string) => {
    const owner = {};
    gateOwnerRef.current = owner;
    setProjectGateBusy(label);
    return () => { if (gateOwnerRef.current === owner) setProjectGateBusy(null); };
};

export const openAfterLeaving = async (path?: string, request?: number) => {
    const { recentProjects, projectDialog } = app.get();
    if (!(await leaveCurrentProject())) return false;
    setProjectGateError(null);
    const recent = path ? recentProjects.find((entry) => entry.path === path) : undefined;
    // The dialog covers the editor while the project is read: edits made then would be lost.
    const clearGateBusy = showGateBusy(path ? `Opening ${recent?.name || path}…` : 'Opening project…');
    try {
        // From the Project menu with a project open the dialog is not showing: say it there instead.
        const gateShowing = !getProjectPath() || projectDialog !== null;
        const opened = await handleLoadProject(path, true, { request, onError: gateShowing ? setProjectGateError : (message) => { if (message !== NOT_WANTED) alert(message); } });
        if (opened) setProjectDialog(null);
        return opened;
    } finally {
        clearGateBusy();
    }
};

/** Another name for the open project, not for its folder (#189). The change of name schedules the autosave. */
export const renameProject = (name: string) => {
    const { projectPath, readOnlyVersion, autosaveSettings, recentProjects } = app.now();
    const next = cleanName(name);
    if (!next || !projectPath || readOnlyVersion !== null) return;
    setProjectName(next);
    if (!autosaveSettings.enabled) setChangesAfterSave(true);
    const recent = recentProjects.find((entry) => entry.path === projectPath);
    if (recent) upsertRecentProject({ ...recent, name: latest(getProjectName) });
};

export const handleOpenRecentProject = async (path: string) => {
    await openProjectSafely(path);
};

/** Create a project in a new subfolder of `parentFolder` and open it, saving the open one first. */
export const createProjectSafely = (name: string, parentFolder: string) => openRequestsRef.current.during(async (request) => {
    if (!(await leaveCurrentProject())) return;
    setProjectGateError(null);
    const clearGateBusy = showGateBusy(`Creating ${name}…`);
    try {
        const folderPath = await createProjectInFolder(parentFolder, name);
        const opened = await handleLoadProject(folderPath, true, { request, onError: setProjectGateError });
        if (opened) setProjectDialog(null);
    } catch (error) {
        setProjectGateError(error instanceof Error ? error.message : String(error));
    } finally {
        clearGateBusy();
    }
});

/** Save as: the project is written into a new subfolder of `parentFolder` and work continues there. */
export const saveProjectAsSafely = (name: string, parentFolder: string) => openRequestsRef.current.during(async (request) => {
    const folderName = projectFolderName(name);
    if (!folderName) { setProjectGateError('Give the project a name (letters or numbers).'); return; }
    setProjectGateError(null);
    const clearGateBusy = showGateBusy(`Saving ${name}…`);
    // The project Save As was asked for: if another one is opened meanwhile, nothing is copied.
    const session = getProjectSession();
    try {
        const target = joinProjectFolder(parentFolder, folderName);
        const problem = newProjectFolderProblem(target, await probeProjectFolder(target));
        if (problem) throw new Error(problem);
        if (session !== getProjectSession()) throw new Error('Another project was opened meanwhile. Nothing was copied.');
        const result = await saveProjectAt(target, { name, asNew: true, request });
        if (result) setProjectDialog(null);
    } catch (error) {
        setProjectGateError(error instanceof Error ? error.message : String(error));
    } finally {
        clearGateBusy();
    }
});

export const handleOpenProjectFolder = async () => {
    const { projectPath } = app.get();
    if (!projectPath) return;
    try {
        await openProjectFolder(projectPath);
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        alert(`Open folder failed: ${msg}`);
    }
};

/** Close the open project (saving it first); false when the user kept it open. */
export const handleCloseProject = () => openRequestsRef.current.during(closeAfterLeaving);

export const closeAfterLeaving = async (request: number): Promise<boolean> => {
    if (!(await leaveCurrentProject())) return false;
    if (!openRequestsRef.current.take(request)) return false; // another project was asked for meanwhile
    endProjectLoad();
    startProjectSession();
    sessionStorage.removeItem(TAB_PROJECT_KEY);
    setChangesAfterSave(false);
    setSaveIssue(null);
    clearOpenedQuestions();
    setReadOnlyVersion(null);
    setProjectNotice(null);
    forgetOutsideFiles();
    if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
    }
    setProjectPath(null);
    setProjectName(null);
    setLastSavedAt(null);
    setLastAutoSavedAt(null);
    setProjectCollaboration(DEFAULT_PROJECT_COLLABORATION);
    setProjectSync(DEFAULT_PROJECT_SYNC);
    setProjectSyncStatus({ state: 'idle' });
    setProjectHubActivePhase(null);
    setProjectHubRequestedPhase(null);
    setProjectHubActiveShotNumber(null);
    setLatestAgentActivity(null);
    resetHighestShotNumber(0);
    resetShotPrompts([]);
    // Nothing of the closed project stays in memory (a new project must not inherit it).
    setStoryBible(INITIAL_BIBLE);
    resetReferences([]);
    resetMediaItems([]);
    resetTimeline({ clips: [], tracks: INITIAL_TRACKS, markers: [], montage: 0 });
    setActiveTrackId(INITIAL_TRACKS[0]?.id || null);
    setMcpExtras({});
    setWaveformCache({});
    setReviewData(INITIAL_REVIEW_DATA);
    setNamingTemplates([]);
    setUsageLedger(INITIAL_USAGE_LEDGER);
    setCostSettings(DEFAULT_COST_SETTINGS);
    setVideoRunwayPendingTasks([]);
    setSceneWallState(null);
    setKeptFields(NO_KEPT_FIELDS);
    setVideoGenSeed(null);
    setPendingTakeCount(0);
    setRetryTakeCount(0);
    projectFileMtimeRef.current = null;
    return true;
};
