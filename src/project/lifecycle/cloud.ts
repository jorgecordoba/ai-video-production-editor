import { offered } from '../../config/offered.ts';
import type { ProjectSyncConfig } from '../../types';
import { changedSinceSnapshot, createCloudQueue } from '../../utils/saveCoordinator';
import { fingerprintProjectAsset, projectPull, readProjectBinaryFile, readProjectMetaFile, writeProjectMetaFile } from '../../services/projectService';
import { changeCloudLink, describeCloudLink, isKnownCloudLink, ownCloudLink, rememberCloudLink, withCloudResult } from '../../utils/cloudLink';
import {
    assertCloudNotNewer,
    downloadProjectJsonFromCloud,
    findSameNameCopy,
    isCloudLinked,
    openCloudCopy,
    uploadProjectJsonToCloud,
} from '../../services/cloudSyncService';
import { collectAssetPathsFromProjectJson } from '../../services/projectAssetService';
import { describeBytes, pullFiles, pushFiles, StoppedError } from '../../services/cloudCopyFiles';
import { newerProjectVersion, readOnlyMessage } from '../../utils/projectVersion';
import React from 'react';
import { getProjectSession } from '../session.ts';
import { getProjectPath } from '../../app/access.ts';
import { app, setCloudIssue, setProjectSync, setProjectSyncStatus, setSameNameQuestion } from '../../app/appState.ts';
import { getSaveState, hasUnsavedWork, saveRunnerRef } from './save.ts';
import { getProjectDisplayName, handleLoadProject, mayLeaveReadOnly, mergeProjectSyncIntoRaw, openRequestsRef, refreshProjectFileMtime } from './open.ts';
import { cloudCopyIssue } from './questions.ts';
import { confirmLeavingRunningWork } from './sessionWriters.ts';

/** A pull larger than this asks first; it always leaves some free space on the disk. */
export const LARGE_PULL_BYTES = 2 * 1024 ** 3;

export const PULL_SPARE_BYTES = 1024 ** 3;

/** One push or pull at a time, apart from the saves (#79). */
export const cloudQueueRef = { current: createCloudQueue() };

export const pushKey = (folderPath: string) => `push ${folderPath}`;

/** The folder whose pull was asked for: a push of it must not replace the cloud copy first. */
export const pullWantedRef: { current: string | null } = { current: null };

/** The push that runs now. It stays stopped if the project is left afterwards. */
export const runningPushRef: { current: { folderPath: string; byHand: boolean; stopped: boolean } | null } = { current: null };

export const pushNow = async (folderPath: string, session: number, sync: ProjectSyncConfig, projectName: string, byHand: boolean) => {
    const isCurrent = () => session === getProjectSession() && (getProjectPath() ?? folderPath) === folderPath;
    const showStatus = (status: Partial<ReturnType<typeof app.get>['projectSyncStatus']>) => {
        if (isCurrent() && pullWantedRef.current !== folderPath) setProjectSyncStatus(prev => ({ ...prev, ...status }));
    };
    const running = { folderPath, byHand, stopped: false };
    runningPushRef.current = running;
    const isStopped = () => running.stopped || pullWantedRef.current === folderPath;
    try {
        if (isStopped()) return;
        const raw = await readProjectMetaFile(folderPath, 'project.json');
        if (!raw) throw new Error('Project file not found.');
        // It may have waited for another push, which linked the project or outlived a change of settings.
        let link = isCurrent() ? getSaveState().sync : sync;
        if (!isCurrent()) {
            // No longer open: the settings it was left with.
            const saved = (JSON.parse(raw) as { sync?: ProjectSyncConfig }).sync;
            if (!saved?.provider || saved.provider !== link.provider) return;
            link = ownCloudLink(saved);
            if (!isCloudLinked(link)) return;
        }
        const provider = link.provider;
        let cloudName = projectName;
        if (!provider || (!byHand && link.autoSync === false)) return;
        // The settings, or project.json, may have changed since this was asked for: only a place the user has accepted.
        if ((byHand || isCloudLinked(link)) && !isKnownCloudLink(link, projectName, folderPath)) throw new Error('This cloud link has not been accepted on this computer. Push by hand to see where it leads.');
        if (!isCloudLinked(link)) {
            const copy = await findSameNameCopy(provider, projectName);
            if (copy) {
                if (!isCurrent()) return; // nobody to ask: the next push of that project asks
                showStatus({ state: 'idle', message: 'The cloud already has a project with this name.' });
                const answer = await new Promise<'new' | 'replace' | null>((resolve) => setSameNameQuestion({
                    provider: provider === 'dropbox' ? 'Dropbox' : 'Google Drive',
                    projectName,
                    copy,
                    resolve: (value) => { setSameNameQuestion(null); resolve(value); },
                }));
                if (!answer || !isCurrent()) return;
                if (answer === 'replace') link = { ...link, ...copy.sync };
                else cloudName = copy.freeName;
            }
        }
        if (isStopped()) return;
        showStatus({ state: 'checking', message: 'Comparing with the cloud copy...' });
        const cloud = await openCloudCopy(provider, link, cloudName, true);
        if (isStopped()) return;
        await assertCloudNotNewer(provider, cloud.sync, cloudName);
        if (isStopped()) return;
        // Into the state, and into the current project.json (a save may have written it meanwhile).
        const writeLink = async (nextSync: ProjectSyncConfig) => {
            rememberCloudLink(nextSync, projectName, folderPath);
            // At once: a cloud check that sees the new date before the state does would call it someone else's change.
            if (isCurrent()) setProjectSync((prev) => withCloudResult(prev, nextSync));
            await saveRunnerRef.current.run(async () => {
                const current = await readProjectMetaFile(folderPath, 'project.json') || raw;
                // Not the settings of when the push started: they may have changed.
                const settings = isCurrent() ? getSaveState().sync : (JSON.parse(current) as { sync?: ProjectSyncConfig }).sync ?? link;
                const mergedRaw = mergeProjectSyncIntoRaw(current, withCloudResult(settings, nextSync));
                if (mergedRaw === current) return;
                await writeProjectMetaFile(folderPath, 'project.json', mergedRaw);
                if (isCurrent()) await refreshProjectFileMtime(folderPath);
            });
        };
        // Before the files: an upload that is cut goes on in the same place, without asking about the name again.
        if (!isCloudLinked(link)) await writeLink(cloud.sync);
        const assetPaths = collectAssetPathsFromProjectJson(raw);
        // The files first: if the app closes meanwhile, the project.json in the cloud still has all of its own.
        const { failed, left } = await pushFiles(
            cloud,
            assetPaths,
            (path) => fingerprintProjectAsset(folderPath, path),
            (path) => readProjectBinaryFile(folderPath, path),
            { isStopped, onProgress: (done, total, bytesLeft) => showStatus({ state: 'checking', message: `Uploading ${done}/${total} changed files, ${describeBytes(bytesLeft)} left...` }) },
        );
        // Without its files, a new project.json would leave the other computers with a broken project.
        if (left) throw new Error(`The upload stopped after several failures in a row (${failed[failed.length - 1].reason.slice(0, 200)}). The next one goes on from here.`);
        if (isStopped()) return;
        await assertCloudNotNewer(provider, cloud.sync, cloudName); // the files may have taken long
        if (isStopped()) return;
        const { sync: nextSync } = await uploadProjectJsonToCloud(provider, cloud.sync, cloudName, raw);
        await writeLink(nextSync);
        // Another project was opened meanwhile: this is not about it.
        if (!isCurrent() || getSaveState().sync.provider !== provider) return;
        const issue = cloudCopyIssue(failed, 0, 'uploaded');
        setCloudIssue(issue);
        showStatus({
            state: 'up-to-date',
            message: issue ? `Project uploaded; ${issue.label}.` : assetPaths.length ? 'Project and assets uploaded.' : 'Project uploaded.',
            incoming: undefined,
        });
    } catch (e) {
        if (e instanceof StoppedError) return;
        showStatus({ state: 'error', message: e instanceof Error ? e.message : 'Cloud upload failed.' });
    }
};

/** Runs in the background. Of several requests while another one runs, only the last is done. */
export const pushProjectToCloud = (folderPath: string, { byHand = false } = {}) => {
    const { projectSync } = app.get();
    if (!offered.cloudSync || !projectSync.provider) return;
    if (app.now().readOnlyVersion !== null) {
        if (byHand) alert(readOnlyMessage(app.now().readOnlyVersion));
        return;
    }
    const session = getProjectSession();
    const name = getProjectDisplayName();
    void cloudQueueRef.current.run(pushKey(folderPath), () => pushNow(folderPath, session, projectSync, name, byHand));
};

export const pullNow = async (request: number, folderPath: string, session: number, wasIncoming: boolean, stateAtStart: ReturnType<typeof getSaveState>) => {
    const isCurrent = () => session === getProjectSession() && getProjectPath() === folderPath;
    const sync = getSaveState().sync;
    const projectName = getProjectDisplayName();
    const asked = stateAtStart.sync;
    const staging = projectPull(folderPath);
    try {
        if (!isCurrent() || !sync.provider) return;
        // It may have waited for an upload, which can only have linked a project without a link.
        const moved = sync.provider !== asked.provider || (isCloudLinked(asked) && (sync.remotePath !== asked.remotePath || sync.remoteFolderId !== asked.remoteFolderId || (asked.remoteFileId && sync.remoteFileId !== asked.remoteFileId)));
        if (moved || !isKnownCloudLink(sync, projectName, folderPath)) throw new Error('The cloud link changed after the pull was asked for. Pull again.');
        setProjectSyncStatus(prev => ({ ...prev, state: 'checking', message: 'Comparing with the cloud copy...' }));
        const download = await downloadProjectJsonFromCloud(sync.provider, sync, projectName);
        if (!isCurrent()) return;
        const pulled: unknown = JSON.parse(download.content);
        if (!pulled || typeof pulled !== 'object' || Array.isArray(pulled)) throw new Error('The file in the cloud is not a project. Nothing was changed.');
        const newerVersion = newerProjectVersion(pulled);
        if (newerVersion !== null) throw new Error(`The project in the cloud was saved by a newer version of this app (project format ${newerVersion}). Nothing was changed. Update the app to pull it.`);
        const conflictStamp = new Date().toISOString().replace(/[:.]/g, '-');
        const cloud = await openCloudCopy(sync.provider, download.sync, projectName, false);
        const freeBytes = await staging.clear();
        // Everything goes to a temporary folder first: until all has arrived, the project stays as it was (#79).
        const { failed, left, copied } = await pullFiles(
            cloud,
            collectAssetPathsFromProjectJson(download.content),
            (path) => fingerprintProjectAsset(folderPath, path),
            (path, data) => staging.stage(path, data),
            {
                isStopped: () => !isCurrent(),
                accept: (files, bytes) => {
                    if (bytes && bytes > freeBytes - PULL_SPARE_BYTES) throw new Error(`The pull needs ${describeBytes(bytes)}, plus 1 GB to spare, and this disk has ${describeBytes(freeBytes)} free. Nothing was changed.`);
                    if (bytes > LARGE_PULL_BYTES && !window.confirm(`Download ${files} files (${describeBytes(bytes)}) from the cloud copy?`)) throw new Error('Pull cancelled. Nothing was changed.');
                },
                onProgress: (done, total, bytesLeft) => setProjectSyncStatus(prev => ({ ...prev, state: 'checking', message: `Downloading ${done}/${total} files, ${describeBytes(bytesLeft)} left...` })),
            },
        );
        if (!isCurrent()) return;
        if (left) throw new Error(`The download stopped after several failures in a row (${failed[failed.length - 1].reason.slice(0, 200)}). Nothing was changed.`);
        // In the save queue, so that no save of the old state lands between the write and the reload.
        await saveRunnerRef.current.run(async () => {
            if (!isCurrent()) return;
            // The save before leaving waits behind this one: it would put the old state over the pulled one.
            if (!openRequestsRef.current.isNewest(request)) throw new Error('Another project was asked for meanwhile. Nothing was changed.');
            if (changedSinceSnapshot(stateAtStart, getSaveState()).length && !window.confirm('This project changed while the cloud copy was downloading. Replace it anyway?\n\nOnly what was saved is kept, in the conflicts folder.')) throw new Error('Pull cancelled. Nothing was changed.');
            const localRaw = await readProjectMetaFile(folderPath, 'project.json');
            if (localRaw) await writeProjectMetaFile(folderPath, `conflicts/project_conflict_${conflictStamp}.json`, localRaw);
            const notPlaced = await staging.apply(copied, conflictStamp, mergeProjectSyncIntoRaw(download.content, cloud.sync));
            rememberCloudLink(cloud.sync, projectName, folderPath);
            // Another project was opened while the files were put in place: this one is complete on disk.
            if (!isCurrent()) return;
            if (await handleLoadProject(folderPath, true, { request, replaced: true })) setCloudIssue(cloudCopyIssue([...failed, ...notPlaced], 0, 'downloaded'));
        });
    } catch (e) {
        if (!isCurrent()) return;
        const msg = e instanceof Error ? e.message : 'Cloud download failed.';
        setProjectSyncStatus(prev => ({ ...prev, state: wasIncoming ? 'incoming' : 'error', message: msg }));
    } finally {
        // Also after a failure or a project switch: what was saved meanwhile is not uploaded over the version the user wanted.
        cloudQueueRef.current.drop(pushKey(folderPath));
        await staging.clear().catch((error) => console.warn('[cloud] the temporary folder of the pull was not removed', error));
    }
};

export const pullProjectFromCloud = () => {
    const { projectPath, projectSync } = app.get();
    if (!projectPath || !projectSync.provider || pullWantedRef.current === projectPath) return;
    if (app.now().readOnlyVersion !== null) {
        alert(readOnlyMessage(app.now().readOnlyVersion));
        return;
    }
    // Asked before anything is written: the project is replaced at the end.
    if (!confirmLeavingRunningWork()) return;
    const session = getProjectSession();
    const stateAtStart = getSaveState();
    const wasIncoming = app.now().projectSyncStatus.state === 'incoming';
    // Before it, a push would put this version in the cloud, over the one the user wants.
    pullWantedRef.current = projectPath;
    cloudQueueRef.current.drop(pushKey(projectPath));
    if (cloudQueueRef.current.isBusy()) setProjectSyncStatus(prev => ({ ...prev, state: 'checking', message: 'The pull starts when the current file ends.' }));
    void openRequestsRef.current.during((request) => cloudQueueRef.current.run('pull', async () => {
        pullWantedRef.current = null;
        await pullNow(request, projectPath, session, wasIncoming, stateAtStart);
    }));
};

/** Push and Pull by hand: a link from someone else shows where it leads first (#78). */
export const confirmCloudLink = (action: string, sync = app.get().projectSync) => {
    const { projectPath } = app.get();
    const name = getProjectDisplayName();
    if (isKnownCloudLink(sync, name, projectPath || '')) return true;
    if (!window.confirm(`${action}\n\n${describeCloudLink(sync, name).join('\n')}\n\nThis cloud link has not been used on this computer.`)) return false;
    rememberCloudLink(sync, name, projectPath || '');
    return true;
};

/** Sync settings changed in Project Hub. */
export const changeProjectSync: React.Dispatch<React.SetStateAction<ProjectSyncConfig>> = (value) => {
    const { projectSync, projectPath } = app.get();
    const next = changeCloudLink(projectSync, typeof value === 'function' ? value(projectSync) : value);
    const turnsOn = next.provider && next.autoSync !== false && projectSync.autoSync === false;
    const hasRemote = next.remotePath || next.remoteFolderId || next.remoteFileId;
    if (turnsOn && hasRemote && !confirmCloudLink('Upload every save of this project to:', next)) return;
    const otherProvider = next.provider !== projectSync.provider;
    if (projectPath && (next.autoSync === false || otherProvider)) {
        cloudQueueRef.current.drop(pushKey(projectPath));
        const push = runningPushRef.current;
        if (push?.folderPath === projectPath && (otherProvider || !push.byHand)) push.stopped = true;
    }
    setProjectSync(next);
};

export const handleReloadProject = async () => {
    const { projectPath } = app.get();
    if (!projectPath) return;
    if (app.now().readOnlyVersion !== null && !mayLeaveReadOnly()) return;
    if (hasUnsavedWork() && !window.confirm('This project has changes that are not saved. Read it from disk again and lose them?')) return;
    await handleLoadProject(projectPath);
};
