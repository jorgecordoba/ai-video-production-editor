import type { UserProfile, Workspace } from '../types';
import { filterWorkspacesForRole, getAllowedWorkspacesForMode } from '../config/uiModes';
import { backend } from '../backend/client.ts';
import { resolveWorkspaceNav } from '../config/workspaceNav';
import { offered } from '../config/offered.ts';
import { derived } from '../state/store.ts';
import { app, setActiveProfileId, setIsAssistantVisible, setProfiles, setShowOnboarding, setShowSettings } from './appState.ts';
import { projectLabel } from '../utils/projectName.ts';
import { projectStore, redoProject, undoProject } from '../project/session.ts';
import { hasAnyLocalApiKey, ONBOARDING_COMPLETED_KEY } from './appConfig.ts';

export const getProjectPath = () => app.get().projectPath;

/** The name of the open project, the same in every place that shows it (#188). */
export const getProjectName = derived(() => projectLabel(app.get().projectName, projectStore.get().storyBible.title, app.get().projectPath));

export const getActiveProfile = derived(() => {
    const { profiles, activeProfileId } = app.get();
    return profiles.find(profile => profile.id === activeProfileId) || profiles[0] || null;
});

export const getIsDirector = derived(() => getActiveProfile()?.role === 'director');

export const getCanOpenDesignSystem = derived(() => app.get().uiMode === 'pro');

export const getShowLiveConversationTool = derived(() => offered.liveVoice && app.get().uiMode !== 'beginner');

export const getSceneWallFeatureAvailable = derived(() => app.get().uiMode === 'pro');

export const getSceneWallEnabled = derived(() => Boolean(app.get().sceneWallState && app.get().sceneWallState.enabled !== false));

export const getBaseAllowedWorkspaces = derived(() => {
    const { uiMode } = app.get();
    const isDirector = getIsDirector();
    return filterWorkspacesForRole(getAllowedWorkspacesForMode(uiMode), isDirector);
});

export const getAllowedWorkspaces = derived(() => {
    const baseAllowedWorkspaces = getBaseAllowedWorkspaces();
    const sceneWallEnabled = getSceneWallEnabled();
    return baseAllowedWorkspaces.filter((workspace) => workspace !== 'SCENE_WALL' || sceneWallEnabled);
});

export const getAllowedWorkspaceSet = derived(() => {
    const allowedWorkspaces = getAllowedWorkspaces();
    return new Set<Workspace>(allowedWorkspaces);
});

export const canAccessWorkspace = (workspace: Workspace) => {
    const allowedWorkspaceSet = getAllowedWorkspaceSet();
    return allowedWorkspaceSet.has(workspace);
};

export const undo = () => {
    const { activeWorkspace } = app.get();
    return undoProject(activeWorkspace);
};

export const redo = () => {
    const { activeWorkspace } = app.get();
    return redoProject(activeWorkspace);
};

export const getCanUndo = derived(() => {
    const { canUndoTimelineClips, canUndoReferences, canUndoShotPrompts, canUndoMediaItems } = projectStore.get();
    return canUndoTimelineClips || canUndoReferences || canUndoShotPrompts || canUndoMediaItems;
});

export const getCanRedo = derived(() => {
    const { canRedoTimelineClips, canRedoReferences, canRedoShotPrompts, canRedoMediaItems } = projectStore.get();
    return canRedoTimelineClips || canRedoReferences || canRedoShotPrompts || canRedoMediaItems;
});

/** The desktop file API: projects live in folders on disk and the start-up dialog applies (#31). */
export const getIsDesktopProjectApi = derived(() => {
    return Boolean(backend().project);
});

export const handleSwitchProfile = (id: string) => {
    setActiveProfileId(id);
};

export const handleCreateProfile = (name: string, role: UserProfile['role']) => {
    const { theme } = app.get();
    const newProfile: UserProfile = {
        id: `profile-${Date.now()}`,
        name: name,
        themePreference: theme,
        role: role || 'artist',
    };
    setProfiles(prev => [...prev, newProfile]);
    setActiveProfileId(newProfile.id);
};

export const handleUpdateProfileRole = (id: string, role: UserProfile['role']) => {
    setProfiles(prev =>
        prev.map(profile => profile.id === id ? { ...profile, role: role || 'artist' } : profile)
    );
};

export const getHasAnyApiKeyConfigured = derived(() => {
    const { apiKeyReady, showSettings, apiKeysRevision } = app.get();
    return hasAnyLocalApiKey();
});

export const completeOnboarding = (markCompleted: boolean) => {
    const { startupPreferences } = app.get();
    if (markCompleted) {
        localStorage.setItem(ONBOARDING_COMPLETED_KEY, 'true');
    }
    setShowOnboarding(false);

    if (!hasAnyLocalApiKey()) {
        setShowSettings(true);
    }

    if (startupPreferences.autoOpenAssistant) {
        window.setTimeout(() => setIsAssistantVisible(true), 180);
    }
};

export const getWorkspaceNav = derived(() => {
    const { activeWorkspace, uiMode } = app.get();
    const allowedWorkspaces = getAllowedWorkspaces();
    const isDirector = getIsDirector();
    return resolveWorkspaceNav({
        activeWorkspace,
        uiMode,
        allowedWorkspaces,
        showReview: isDirector,
        showRequests: !isDirector,
    });
});

export const getSidebarProjectStatus = derived<{ label: string; tone: 'ready' | 'busy' | 'attention' }>(() => {
    const { isProjectLoading, isProjectSaving, isAutoSaving, projectPath, readOnlyVersion, saveIssue, changesAfterSave } = app.get();
    return isProjectLoading
        ? { label: 'Loading', tone: 'busy' }
        : isProjectSaving
            ? { label: 'Saving', tone: 'busy' }
            : isAutoSaving
                ? { label: 'Auto-saving', tone: 'busy' }
                : projectPath
                    ? readOnlyVersion !== null ? { label: 'Read-only', tone: 'attention' } : saveIssue ? { label: saveIssue.label, tone: 'attention' } : changesAfterSave ? { label: 'Changes not saved', tone: 'attention' } : { label: 'Saved', tone: 'ready' }
                    : { label: 'Choose a folder', tone: 'attention' };
});
