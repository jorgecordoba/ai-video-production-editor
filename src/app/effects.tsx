import { offered } from '../config/offered.ts';
import type { RecentProject, UserProfile, Workspace } from '../types';
import { useEffect } from 'react';
import { UI_MODE_STORAGE_KEY } from '../config/uiModes';
import { handleCloudOAuthCallback } from '../services/cloudAuthService';
import { parseRecentProjects, startupProjectPath, TAB_PROJECT_KEY } from '../utils/projectGate';
import { backend } from '../backend/client.ts';
import { providerJobs } from '../services/providerTasks';
import { paidMedia } from '../services/paidMedia.ts';
import { jobEventTarget, wasJobDelivered } from '../utils/projectSessionGuard';
import { trackProviderJobs } from '../utils/runwayPendingTasks';
import { generateWaveformData } from '../utils/helpers';
import { recordsMatchScript, syncScenesWithScript } from '../utils/sceneIdentity';
import { splitScriptIntoScenes } from '../utils/directorScenes';
import { buildSceneWallFromProjectContext } from '../data/sceneWallTypes';
import {
    app,
    setActiveProfileId,
    setActiveTrackId,
    setActiveWorkspace,
    setActivityDrawerOpen,
    setApiKeyReady,
    setIsAssistantVisible,
    setIsLiveVisible,
    setIsPlaying,
    setPlayheadPosition,
    setProfiles,
    setProjectGateError,
    setRecentProjects,
    setSceneWallState,
    setShowDesignSystem,
    setShowSettings,
    setStartupResolved,
    setStudioAgentAssistantControlActive,
    setWaveformCache,
} from './appState.ts';
import {
    AUTOSAVE_META_KEY,
    AUTOSAVE_SETTINGS_KEY,
    getInitialAutosaveSettings,
    hasAnyLocalApiKey,
    SESSION_ACTIVE_KEY,
    SHORTCUT_STORAGE_KEY,
    SIDEBAR_COLLAPSED_KEY,
    STARTUP_PREFERENCES_KEY,
    THEME_STORAGE_KEY,
} from './appConfig.ts';
import { observer } from '../state/observer.ts';
import { handleLoadProject, isHydratingRef, showGateBusy } from '../project/lifecycle/open.ts';
import {
    canAccessWorkspace,
    getAllowedWorkspaces,
    getCanOpenDesignSystem,
    getProjectPath,
    getSceneWallEnabled,
    getShowLiveConversationTool,
} from './access.ts';
import { getActiveStudioAgentTask, getStudioAgentNeedsAttention, studioAgent } from './studioAgent.ts';
import {
    getProjectSession,
    getTimelineClips,
    getTimelineTracks,
    projectStore,
    setShotPromptsWithoutHistory,
    setStoryBible,
} from '../project/session.ts';
import { losesWorkIfClosed } from '../project/lifecycle/save.ts';
import { keepLateMedia, replacedProjectsRef, taskListOf } from '../project/lifecycle/sessionWriters.ts';

export const ProjectWatch = observer(function ProjectWatch() {
    const { mediaItems, storyBible, shotPrompts, references } = projectStore.get();
    const { waveformCache, sceneWallState } = app.get();
    const sceneWallEnabled = getSceneWallEnabled();
    // The jobs of providers, from any workspace, go to the shot they film or to the Video tasks list while they run, and stay there to be collected if the app
    // stops waiting for them (review 4, #15); each to the project it was started in, also after another one is opened (#35 review).
    useEffect(() => {
        providerJobs.setScope(() => getProjectSession());
        providerJobs.setFolder((scope) => (scope === undefined || scope === getProjectSession() ? app.now().projectPath : replacedProjectsRef.current.get(scope)?.folderPath ?? null));
        providerJobs.setNowhereToKeep((scope) => {
            const left = scope === undefined || scope === getProjectSession() ? null : replacedProjectsRef.current.get(scope);
            const [folder, isReadOnly] = left === null ? [app.now().projectPath, app.now().readOnlyVersion !== null] : [left?.folderPath, left?.isReadOnly];
            if (!folder) return left === null ? 'No project is open, so there is no place for the result. Open or create one first.' : 'The project it was for was closed and has no folder.';
            return isReadOnly ? 'The project it is for has a newer format and is read-only, so the result could not be saved.' : null;
        });
        paidMedia.setKeeper(keepLateMedia);
        const listFor = (scope: number | undefined) => {
            // The project it was started in is open again (A → B → A): its list is the open one. Writing
            // through the old session would replace the reopened project's journal with an older copy.
            const target = jobEventTarget(scope, getProjectSession(), replacedProjectsRef.current, getProjectPath());
            return taskListOf(scope ?? getProjectSession(), target === 'left' && scope !== undefined);
        };
        const stop = trackProviderJobs({
            add: (task, scope) => listFor(scope).add(task),
            remove: (taskId, scope) => {
                if (!wasJobDelivered(scope, getProjectSession())) return;
                listFor(scope).remove(taskId);
                void backend().paidJobs?.taskEnded({ taskId }).catch((error) => console.warn('[paid jobs]', error));
            },
        });
        return () => { stop(); paidMedia.setKeeper(null); providerJobs.setScope(() => undefined); providerJobs.setFolder(() => null); providerJobs.setNowhereToKeep(() => null); };
    }, []);

    useEffect(() => {
        mediaItems.forEach((item) => {
            if (item.type !== 'audio' || !item.url) return;
            if (waveformCache[item.id]) return;
            const session = getProjectSession();
            const key = `${session} ${item.id}`; // copies of a project share ids
            if (waveformPendingRef.current.has(key)) return;
            waveformPendingRef.current.add(key);
            generateWaveformData(item.url).then((data) => {
                if (data.length > 0 && session === getProjectSession()) setWaveformCache((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: data }));
            });
        });
    }, [mediaItems, waveformCache]);

    useEffect(() => {
        if (!sceneWallEnabled) return;
        if (!sceneWallState || sceneWallState.autoSyncFromScriptContext === false) return;
        if (isHydratingRef.current) return;
        // The scenes are matched one render after the script changes: before that, cards would take the wrong one.
        if (!recordsMatchScript(storyBible.scriptScenes || [], splitScriptIntoScenes(storyBible.script || ''))) return;

        setSceneWallState((prev) => {
            if (!prev || prev.enabled === false || prev.autoSyncFromScriptContext === false) return prev;
            return buildSceneWallFromProjectContext({
                scriptText: storyBible.script || '',
                sceneRecords: storyBible.scriptScenes,
                shotPrompts,
                references,
                existing: prev,
                enabled: true,
                vfxPrefix: prev.vfxPrefix,
                autoLinkStoryboard: prev.autoLinkStoryboard,
                autoLinkConcept: prev.autoLinkConcept,
                autoSyncFromScriptContext: prev.autoSyncFromScriptContext,
                scriptSourceName: prev.scriptSourceName || 'Project Auto Sync',
            });
        });
    }, [
        references,
        sceneWallEnabled,
        sceneWallState?.autoLinkConcept,
        sceneWallState?.autoLinkStoryboard,
        sceneWallState?.autoSyncFromScriptContext,
        sceneWallState?.vfxPrefix,
        shotPrompts,
        storyBible.script,
        storyBible.scriptScenes,
    ]);

    // Scenes keep their identity when the script changes, and shots follow their scene: numbers, labels
    // and sluglines are set from it. Also after undo, which can bring back the numbers of an older script.
    useEffect(() => {
        const script = storyBible.script || '';
        const current = storyBible.scriptScenes || [];
        const { records, follow } = syncScenesWithScript(current, splitScriptIntoScenes(script), shotPrompts, () => `scene-${crypto.randomUUID()}`);
        if (records !== current) setStoryBible((prev) => (prev.script === storyBible.script && prev.scriptScenes === storyBible.scriptScenes ? { ...prev, scriptScenes: records } : prev));
        if (!records.length) return;
        const followed = follow(shotPrompts);
        if (followed !== shotPrompts) setShotPromptsWithoutHistory((prev) => (prev === shotPrompts ? followed : follow(prev)));
    }, [storyBible.script, storyBible.scriptScenes, shotPrompts, setShotPromptsWithoutHistory]);
    return null;
});

// Waveforms for every audio item, not only drag-and-drop imports: audio imported by path
// (Media page, MCP media_import, library) or loaded with a project otherwise showed no wave.
export const waveformPendingRef: { current: Set<string> } = { current: new Set() };

export const playbackRafRef: { current: number | null } = { current: null };

export const startupAppliedRef = { current: false };

export const ViewRules = observer(function ViewRules() {
    const { studioAgentAssistantControlActive, isLiveVisible, showDesignSystem, activeTrackId, activeProfileId, profiles, activeWorkspace } = app.get();
    const studioAgentState = studioAgent.getState();
    const activeStudioAgentTask = getActiveStudioAgentTask();
    const showLiveConversationTool = getShowLiveConversationTool();
    const canOpenDesignSystem = getCanOpenDesignSystem();
    const timelineTracks = getTimelineTracks();
    const allowedWorkspaces = getAllowedWorkspaces();
    const studioAgentNeedsAttention = getStudioAgentNeedsAttention();
    useEffect(() => {
        if (!studioAgentAssistantControlActive) return;
        if (studioAgentState.pendingApproval) return;
        if (
            activeStudioAgentTask
            && activeStudioAgentTask.status !== 'completed'
        ) {
            return;
        }
        if (
            studioAgentState.status === 'planning' ||
            studioAgentState.status === 'acting' ||
            studioAgentState.status === 'verifying'
        ) {
            return;
        }
        setStudioAgentAssistantControlActive(false);
    }, [
        activeStudioAgentTask,
        studioAgentAssistantControlActive,
        studioAgentState.pendingApproval,
        studioAgentState.status,
    ]);

    useEffect(() => {
        if (!showLiveConversationTool && isLiveVisible) {
            setIsLiveVisible(false);
        }
    }, [isLiveVisible, showLiveConversationTool]);

    useEffect(() => {
        if (!canOpenDesignSystem && showDesignSystem) {
            setShowDesignSystem(false);
        }
    }, [canOpenDesignSystem, showDesignSystem]);

    useEffect(() => {
        if (timelineTracks.length === 0) {
            setActiveTrackId(null);
            return;
        }
        if (!activeTrackId || !timelineTracks.some((track) => track.id === activeTrackId)) {
            setActiveTrackId(timelineTracks[0].id);
        }
    }, [timelineTracks, activeTrackId]);

    useEffect(() => {
        if (!activeProfileId && profiles.length > 0) {
            setActiveProfileId(profiles[0].id);
        }
    }, [activeProfileId, profiles]);

    useEffect(() => {
        if (canAccessWorkspace(activeWorkspace)) return;
        const fallbackWorkspace = allowedWorkspaces.includes('PROJECT')
            ? 'PROJECT'
            : allowedWorkspaces[0];
        if (fallbackWorkspace && fallbackWorkspace !== activeWorkspace) {
            setActiveWorkspace(fallbackWorkspace);
        }
    }, [activeWorkspace, allowedWorkspaces, canAccessWorkspace]);

    useEffect(() => {
        if (studioAgentNeedsAttention) {
            setActivityDrawerOpen(true);
        }
    }, [studioAgentNeedsAttention]);
    return null;
});

/** Preferences of this computer: read once, written when they change. */
export const StoredPreferences = observer(function StoredPreferences() {
    const { profiles, activeProfileId, theme, shortcuts, autosaveSettings, startupPreferences, uiMode, sidebarCollapsed } = app.get();
    useEffect(() => {
        const stored = localStorage.getItem('recent_projects_v1');
        if (!stored) return;
        try {
            const parsed = JSON.parse(stored) as RecentProject[];
            if (Array.isArray(parsed)) {
                setRecentProjects(parsed);
            }
        } catch {
            setRecentProjects([]);
        }

        const storedProfiles = localStorage.getItem('user_profiles_v1');
        if (storedProfiles) {
            try {
                const parsed = JSON.parse(storedProfiles) as UserProfile[];
                if (Array.isArray(parsed)) {
                    const normalized = parsed.map(profile => ({
                        ...profile,
                        role: profile.role ?? 'artist',
                    }));
                    setProfiles(normalized);
                }
                const active = localStorage.getItem('active_profile_id_v1');
                if (active) setActiveProfileId(active);
            } catch { }
        }
    }, []);

    useEffect(() => {
        if (profiles.length > 0) {
            localStorage.setItem('user_profiles_v1', JSON.stringify(profiles));
        }
    }, [profiles]);

    useEffect(() => {
        if (activeProfileId) {
            localStorage.setItem('active_profile_id_v1', activeProfileId);
        }
    }, [activeProfileId]);

    useEffect(() => {
        if (typeof document === 'undefined') return;
        document.body.dataset.theme = theme;
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    }, [theme]);

    useEffect(() => {
        localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(shortcuts));
    }, [shortcuts]);

    useEffect(() => {
        localStorage.setItem(AUTOSAVE_SETTINGS_KEY, JSON.stringify(autosaveSettings));
    }, [autosaveSettings]);

    useEffect(() => {
        localStorage.setItem(STARTUP_PREFERENCES_KEY, JSON.stringify(startupPreferences));
    }, [startupPreferences]);

    useEffect(() => {
        localStorage.setItem(UI_MODE_STORAGE_KEY, uiMode);
    }, [uiMode]);

    useEffect(() => {
        try {
            window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? 'true' : 'false');
        } catch {
            // ignore storage failures
        }
    }, [sidebarCollapsed]);
    return null;
});

export const StartUp = observer(function StartUp() {
    const { startupPreferences, showOnboarding } = app.get();
    useEffect(() => {
        if (!offered.cloudSync) return;
        handleCloudOAuthCallback()
            .then((handled) => {
                if (handled) {
                    setShowSettings(true);
                }
            })
            .catch((error) => {
                console.error('Cloud OAuth callback failed', error);
            });
    }, []);

    useEffect(() => {
        if (startupAppliedRef.current) return;
        startupAppliedRef.current = true;
        const normalizedStartupWorkspace: Workspace =
            startupPreferences.startupWorkspace === 'OUTFIT'
                ? 'PROJECT'
                : startupPreferences.startupWorkspace;
        if (normalizedStartupWorkspace !== 'PROJECT') {
            setActiveWorkspace(normalizedStartupWorkspace);
        }
        if (!showOnboarding && startupPreferences.autoOpenAssistant) {
            window.setTimeout(() => setIsAssistantVisible(true), 240);
        }
    }, [showOnboarding, startupPreferences]);

    // Check for API Key on load
    useEffect(() => {
        const localKeyReady = hasAnyLocalApiKey();

        if (window.aistudio) {
            window.aistudio.hasSelectedApiKey().then((hasKey) => {
                if (hasKey || localKeyReady) {
                    setApiKeyReady(true);
                }
            });
        } else if (process.env.API_KEY || localKeyReady) {
            setApiKeyReady(true);
        }
    }, []);

    useEffect(() => {
        const wasActive = localStorage.getItem(SESSION_ACTIVE_KEY) === 'true';
        const autosaveRaw = localStorage.getItem(AUTOSAVE_META_KEY);
        const autosavePrefs = getInitialAutosaveSettings();
        let crashRecoveryPath: string | null = null;
        if (autosavePrefs.recoverOnCrash && wasActive && autosaveRaw) {
            try {
                const autosaveMeta = JSON.parse(autosaveRaw) as { projectPath?: string; savedAt?: string; name?: string };
                if (autosaveMeta.projectPath) {
                    // No window.confirm here: a blocking dialog froze the whole editor (and every
                    // agent driving it over MCP) after a crash, often hidden behind other windows.
                    // Reopen the latest auto-save and say so instead.
                    const label = autosaveMeta.name ? `"${autosaveMeta.name}"` : 'your last project';
                    console.info(`Recovered ${label} after an unclean shutdown.`);
                    crashRecoveryPath = autosaveMeta.projectPath;
                }
            } catch {
                localStorage.removeItem(AUTOSAVE_META_KEY);
            }
        }
        // Desktop: work always happens inside a project on disk (#31). Reopen the crashed or the last
        // project; when there is none, or it cannot be opened, the start-up dialog asks for one.
        const startupPath = backend().project
            ? startupProjectPath({ tabPath: sessionStorage.getItem(TAB_PROJECT_KEY), crashRecoveryPath, recentProjects: parseRecentProjects(localStorage.getItem('recent_projects_v1')) })
            : crashRecoveryPath;
        if (startupPath) {
            const clearGateBusy = showGateBusy('Opening your last project…');
            void handleLoadProject(startupPath, true, {
                onError: (message) => setProjectGateError(`${message}\nOpen another project or create a new one.`),
            }).finally(() => { clearGateBusy(); setStartupResolved(true); });
        } else {
            setStartupResolved(true);
        }

        localStorage.setItem(SESSION_ACTIVE_KEY, 'true');
        // The browser asks in its own words. Closing is only sure at "pagehide": the user may stay.
        const askBeforeLosingWork = (event: BeforeUnloadEvent) => {
            if (!losesWorkIfClosed()) return;
            event.preventDefault();
            event.returnValue = true; // Chrome and Edge before 119
        };
        const handlePageHide = () => {
            localStorage.setItem(SESSION_ACTIVE_KEY, 'false');
        };
        window.addEventListener('beforeunload', askBeforeLosingWork);
        window.addEventListener('pagehide', handlePageHide);
        return () => {
            window.removeEventListener('beforeunload', askBeforeLosingWork);
            window.removeEventListener('pagehide', handlePageHide);
            localStorage.setItem(SESSION_ACTIVE_KEY, 'false');
        };
    }, []);
    return null;
});

export const Playback = observer(function Playback() {
    const { isPlaying } = app.get();
    const timelineClips = getTimelineClips();
    useEffect(() => {
        if (!isPlaying) {
            if (playbackRafRef.current) {
                cancelAnimationFrame(playbackRafRef.current);
                playbackRafRef.current = null;
            }
            return;
        }

        if (timelineClips.length === 0) {
            setIsPlaying(false);
            return;
        }

        const totalDuration = Math.max(...timelineClips.map(c => c.end), 0);
        let lastTime = performance.now();
        let current = app.now().playheadPosition;
        // Only a value this clock did not publish is a seek: going back to one it did would set the
        // clock back and play slower than real time (measured ~0.8x on heavy projects).

        let seenRef = app.now().playheadPosition;
        const published = new Set<number>([current]);

        const tick = () => {
            const now = performance.now();
            const delta = (now - lastTime) / 1000;
            lastTime = now;

            const refValue = app.now().playheadPosition;
            if (refValue !== seenRef) {
                seenRef = refValue;
                if (!published.has(refValue)) {
                    current = refValue;
                    published.clear();
                }
            }

            current = Math.min(current + delta, totalDuration);
            published.add(current);
            if (published.size > 240) published.delete(published.values().next().value as number);
            setPlayheadPosition(current);
            if (current >= totalDuration) {
                setIsPlaying(false);
                return;
            }
            playbackRafRef.current = requestAnimationFrame(tick);
        };

        playbackRafRef.current = requestAnimationFrame(tick);
        return () => {
            if (playbackRafRef.current) {
                cancelAnimationFrame(playbackRafRef.current);
                playbackRafRef.current = null;
            }
        };
    }, [isPlaying, timelineClips]);
    return null;
});

// State changed while a save ran (its own scheduling was skipped then): autosave it once the
// save flags are down.
export const handledResaveRef = { current: 0 };
