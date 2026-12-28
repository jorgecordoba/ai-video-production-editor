import { offered } from '../../config/offered.ts';
import { useEffect } from 'react';
import { rememberCloudLink, withCloudResult } from '../../utils/cloudLink';
import {
    deleteProjectMetaFile,
    loadProjectFromFolder,
    readProjectMetaFile,
    showProjectAgain,
    statProjectFile,
    writeProjectMetaFile,
    writeRunwayTaskJournal,
} from '../../services/projectService';
import { backend } from '../../backend/client.ts';
import { readIncomingUpdate } from '../../utils/incomingUpdate';
import { fetchCloudProjectMeta } from '../../services/cloudSyncService';
import { getProjectDisplayName, projectFileMtimeRef } from './open.ts';
import { app, setProjectSync, setProjectSyncStatus, setResaveRequest } from '../../app/appState.ts';
import {
    autosaveTimerRef,
    getCloudHasChanges,
    getRunwayJournalSignature,
    resaveWantedRef,
    runwayJournalWrittenRef,
    saveSoonIfChanged,
    scheduleAutoSave,
    takeRetriesRef,
} from './save.ts';
import { handledResaveRef } from '../../app/effects.tsx';
import { getProjectSession, getSequenceMarkers, getTimelineClips, getTimelineTracks, projectStore } from '../session.ts';
import {
    LOCK_FILE_NAME,
    LOCK_HEARTBEAT_MS,
    LOCK_STALE_AFTER_MS,
    PENDING_TAKES_MAX_RETRIES,
    PENDING_TAKES_RETRY_MS,
    SYNC_POLL_INTERVAL_MS,
} from '../../app/appConfig.ts';
import { observer } from '../../state/observer.ts';
import { cloudQueueRef } from './cloud.ts';
import { sessionIdRef } from '../../app/studioAgent.ts';
import { getActiveProfile } from '../../app/access.ts';

export const ProjectLifecycle = observer(function ProjectLifecycle() {
    const {
        projectPath,
        projectSync,
        projectName,
        isProjectLoading,
        resaveRequest,
        isProjectSaving,
        isAutoSaving,
        autosaveSettings,
        retryTakeCount,
        lastSavedAt,
        lastAutoSavedAt,
        projectCollaboration,
        mcpExtras,
        waveformCache,
        sceneWallState,
        reviewData,
        namingTemplates,
        usageLedger,
        costSettings,
    } = app.get();
    const { storyBible, references, shotPrompts, mediaItems, videoRunwayPendingTasks } = projectStore.get();
    const runwayJournalSignature = getRunwayJournalSignature();
    const cloudHasChanges = getCloudHasChanges();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    const sequenceMarkers = getSequenceMarkers();
    useEffect(() => backend().session?.beforeGoingOn(async ({ project }) => {
        const { projectPath: open } = app.now();
        if (open && project) await showProjectAgain(project as Parameters<typeof showProjectAgain>[0], open, projectFileMtimeRef.current);
    }), []);
    useEffect(() => backend().session?.onBack(() => saveSoonIfChanged()), []); // what could not be saved meanwhile

    // Auto-sync is only on for a link the user has accepted here: handleLoadProject turns it off for
    // others, and changeProjectSync asks before it is turned on.
    useEffect(() => {
        if (offered.cloudSync && projectPath && projectSync.provider && projectSync.autoSync !== false) rememberCloudLink(projectSync, getProjectDisplayName(), projectPath);
    }, [projectPath, projectSync, projectName, storyBible.title]);

    useEffect(() => {
        if (!projectPath || isProjectLoading || app.now().readOnlyVersion !== null) return;
        const last = runwayJournalWrittenRef.current;
        if (last.path !== projectPath) {
            runwayJournalWrittenRef.current = { path: projectPath, signature: runwayJournalSignature };
            return;
        }
        if (last.signature === runwayJournalSignature) return;
        runwayJournalWrittenRef.current = { path: projectPath, signature: runwayJournalSignature };
        void writeRunwayTaskJournal(projectPath, JSON.parse(runwayJournalSignature)).catch((error) => {
            console.warn('[project] the Runway task journal could not be written', error);
        });
    }, [projectPath, isProjectLoading, runwayJournalSignature]);

    useEffect(() => {
        if (resaveRequest <= handledResaveRef.current || isProjectSaving || isAutoSaving) return;
        handledResaveRef.current = resaveRequest;
        resaveWantedRef.current = true;
        scheduleAutoSave();
    }, [resaveRequest, isProjectSaving, isProjectLoading, isAutoSaving, cloudHasChanges, autosaveSettings]);

    useEffect(() => {
        const last = takeRetriesRef.current;
        if (last.session !== getProjectSession() || last.count !== retryTakeCount) {
            takeRetriesRef.current = { session: getProjectSession(), count: retryTakeCount, tries: 0 };
        }
        if (!retryTakeCount || !projectPath || !autosaveSettings.enabled || takeRetriesRef.current.tries >= PENDING_TAKES_MAX_RETRIES) return;
        const timer = window.setTimeout(() => {
            takeRetriesRef.current.tries += 1;
            setResaveRequest((value) => value + 1);
        }, PENDING_TAKES_RETRY_MS);
        return () => window.clearTimeout(timer);
    }, [retryTakeCount, lastSavedAt, lastAutoSavedAt, projectPath, autosaveSettings.enabled]);

    useEffect(() => {
        saveSoonIfChanged();
    }, [
        projectPath,
        projectName,
        storyBible,
        projectCollaboration,
        projectSync,
        references,
        shotPrompts,
        mediaItems,
        timelineClips,
        timelineTracks,
        sequenceMarkers,
        mcpExtras,
        waveformCache,
        sceneWallState,
        reviewData,
        namingTemplates,
        usageLedger,
        costSettings,
        videoRunwayPendingTasks,
        isProjectSaving, isProjectLoading, isAutoSaving, cloudHasChanges, autosaveSettings,

    ]);

    useEffect(() => {
        return () => {
            if (autosaveTimerRef.current) {
                window.clearTimeout(autosaveTimerRef.current);
                autosaveTimerRef.current = null;
            }
        };
    }, [projectPath]);
    return null;
});

export const CloudWatch = observer(function CloudWatch() {
    const { projectPath, projectSync, isProjectSaving, isProjectLoading, isAutoSaving, projectName } = app.get();
    const { storyBible } = projectStore.get();
    const activeProfile = getActiveProfile();
    useEffect(() => {
        if (!offered.cloudSync || !projectPath || !projectSync.provider) {
            setProjectSyncStatus(prev => ({ ...prev, state: 'idle', message: projectPath ? 'Sync not configured.' : undefined, incoming: undefined }));
            return;
        }
        if (projectSync.autoSync === false) {
            setProjectSyncStatus(prev => ({ ...prev, state: 'idle', message: 'Auto-sync paused.', incoming: undefined }));
            return;
        }
        if (!backend().project) {
            setProjectSyncStatus(prev => ({ ...prev, state: 'error', message: 'Cloud sync needs the local server (npm start).', incoming: undefined }));
            return;
        }
        const normalizePath = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const root = projectSync.rootPath ? normalizePath(projectSync.rootPath) : '';
        const projectFolder = normalizePath(projectPath);
        if (root && !projectFolder.startsWith(`${root}/`) && projectFolder !== root) {
            setProjectSyncStatus(prev => ({ ...prev, state: 'idle', message: 'Project is outside the selected sync folder.', incoming: undefined }));
            return;
        }

        let isActive = true;
        const poll = async () => {
            if (!isActive) return;
            if (app.now().projectSyncStatus.state === 'incoming') return;
            // A push or a pull shows its own progress, and changes both files itself.
            if (cloudQueueRef.current.isBusy()) return;
            const timestamp = new Date().toISOString();
            try {
                setProjectSyncStatus(prev => ({ ...prev, state: 'checking', lastCheckedAt: timestamp }));
                const stat = await statProjectFile(projectPath);
                if (!stat.exists || typeof stat.mtimeMs !== 'number') {
                    setProjectSyncStatus(prev => ({ ...prev, state: 'error', message: 'Project file not found.', incoming: undefined }));
                    return;
                }
                const known = projectFileMtimeRef.current;
                if (known && stat.mtimeMs > known + 2000 && !isProjectSaving && !isProjectLoading && !isAutoSaving) {
                    const update = await readIncomingUpdate(() => loadProjectFromFolder(projectPath));
                    if (!isActive) return;
                    setProjectSyncStatus(prev => ({
                        ...prev,
                        state: 'incoming',
                        lastCheckedAt: timestamp,
                        ...update,
                    }));
                    return;
                }
                projectFileMtimeRef.current = stat.mtimeMs;
                setProjectSyncStatus(prev => ({
                    ...prev,
                    state: 'up-to-date',
                    message: 'Up to date.',
                    lastCheckedAt: timestamp,
                    incoming: undefined,
                }));

                if (projectSync.provider) {
                    try {
                        const remote = await fetchCloudProjectMeta(projectSync.provider, projectSync, getProjectDisplayName());
                        if (remote && isActive) {
                            setProjectSync((prev) => withCloudResult(prev, remote.sync));
                            if (remote.modifiedAt && projectSync.remoteModifiedAt) {
                                const remoteTime = new Date(remote.modifiedAt).getTime();
                                const knownTime = new Date(projectSync.remoteModifiedAt).getTime();
                                if (Number.isFinite(remoteTime) && Number.isFinite(knownTime) && remoteTime > knownTime + 2000) {
                                    setProjectSyncStatus(prev => ({
                                        ...prev,
                                        state: 'incoming',
                                        message: 'Incoming cloud update detected.',
                                        lastCheckedAt: timestamp,
                                        incoming: {
                                            by: prev.incoming?.by,
                                            at: remote.modifiedAt,
                                        },
                                    }));
                                }
                            }
                        }
                    } catch (e) {
                        if (!isActive) return;
                        const msg = e instanceof Error ? e.message : 'Cloud sync check failed.';
                        const normalized = msg.toLowerCase();
                        const friendly = normalized.includes('not_found') || normalized.includes('not found')
                            ? 'Cloud file not found. Push to create it.'
                            : msg;
                        setProjectSyncStatus(prev => ({ ...prev, message: friendly }));
                    }
                }
            } catch (e) {
                if (!isActive) return;
                const msg = e instanceof Error ? e.message : 'Sync status failed.';
                setProjectSyncStatus(prev => ({ ...prev, state: 'error', message: msg }));
            }
        };

        poll();
        const intervalId = window.setInterval(poll, SYNC_POLL_INTERVAL_MS);
        return () => {
            isActive = false;
            window.clearInterval(intervalId);
        };
    }, [
        projectPath,
        projectSync.provider,
        projectSync.rootPath,
        projectSync.autoSync,
        projectSync.remoteModifiedAt,
        isProjectSaving,
        isProjectLoading,
        isAutoSaving,
        projectName, storyBible.title,
    ]);

    useEffect(() => {
        if (!projectPath) {
            setProjectSyncStatus(prev => ({ ...prev, lock: undefined }));
            return;
        }
        if (!backend().project) {
            return;
        }

        let isActive = true;
        const sessionId = sessionIdRef.current;
        const userName = activeProfile?.name?.trim() || 'Unknown';

        const writeLock = async () => {
            const payload = JSON.stringify({
                sessionId,
                user: userName,
                updatedAt: new Date().toISOString(),
                userAgent: navigator.userAgent,
            });
            await writeProjectMetaFile(projectPath, LOCK_FILE_NAME, payload);
        };

        /** True when someone else has the project open. */
        const readLock = async (): Promise<boolean> => {
            try {
                const raw = await readProjectMetaFile(projectPath, LOCK_FILE_NAME);
                if (!raw) {
                    setProjectSyncStatus(prev => ({ ...prev, lock: undefined }));
                    return false;
                }
                const data = JSON.parse(raw) as { sessionId?: string; user?: string; updatedAt?: string };
                if (!data.updatedAt) {
                    setProjectSyncStatus(prev => ({ ...prev, lock: undefined }));
                    return false;
                }
                const updatedAt = new Date(data.updatedAt).getTime();
                const isActiveLock = !Number.isNaN(updatedAt) && Date.now() - updatedAt < LOCK_STALE_AFTER_MS;
                const isSelf = data.sessionId && data.sessionId === sessionId;
                if (!isActiveLock) {
                    setProjectSyncStatus(prev => ({ ...prev, lock: undefined }));
                    return false;
                }
                if (!isActive) return !isSelf;
                setProjectSyncStatus(prev => ({
                    ...prev,
                    lock: {
                        by: data.user || 'Unknown',
                        at: data.updatedAt,
                        isActive: !isSelf,
                    },
                }));
                return !isSelf;
            } catch {
                return false;
            }
        };

        /** The first one that opened the project keeps it: writing over its lock would hide it from both. */
        const heartbeat = async () => {
            if (await readLock()) return;
            try {
                await writeLock();
                await readLock();
            } catch {
            }
        };

        heartbeat();
        const intervalId = window.setInterval(heartbeat, LOCK_HEARTBEAT_MS);

        return () => {
            isActive = false;
            window.clearInterval(intervalId);
            readProjectMetaFile(projectPath, LOCK_FILE_NAME)
                .then((raw) => {
                    if (!raw) return;
                    const data = JSON.parse(raw) as { sessionId?: string };
                    if (data.sessionId === sessionId) {
                        return deleteProjectMetaFile(projectPath, LOCK_FILE_NAME);
                    }
                })
                .catch(() => {
                });
        };
    }, [projectPath, activeProfile?.name]);
    return null;
});
