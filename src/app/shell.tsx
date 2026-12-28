import Header from '../components/Header';
import { readOnlyMessage } from '../utils/projectVersion';
import ActivityCenter from '../components/ActivityCenter';
import StudioAgentStrip from '../components/StudioAgentStrip';
import { STUDIO_AGENT_STATUS_STYLES } from '../components/StudioAgentStrip';
import { useAgentTurns } from '../components/AgentActivityWindow';
import { estimateProgress, summarizeTasks } from '../services/taskCenter';
import { useTaskCenter } from '../hooks/useTaskCenter';
import AppSidebar from '../components/AppSidebar';
import AIAssistant from '../components/AIAssistant';
import LiveConversation from '../components/LiveConversation';
import {
    getCanOpenDesignSystem,
    getCanRedo,
    getCanUndo,
    getIsDesktopProjectApi,
    getSidebarProjectStatus,
    getWorkspaceNav,
    handleCreateProfile,
    handleSwitchProfile,
    handleUpdateProfileRole,
    redo,
    undo,
} from './access.ts';
import { handleCloseProject, handleOpenProjectFolder, handleSelectProjectFolder, openProjectSafely } from '../project/lifecycle/open.ts';
import { handleSaveProject } from '../project/lifecycle/save.ts';
import {
    app,
    setActivityDrawerOpen,
    setAgentActivityOpen,
    setIsAssistantVisible,
    setIsLiveVisible,
    setProjectDialog,
    setProjectGateError,
    setProjectMenuOpen,
    setShowAbout,
    setShowDesignSystem,
    setShowPricing,
    setShowSettings,
    setSidebarCollapsed,
    setTheme,
    setUiMode,
} from './appState.ts';
import {
    approveStudioAgentAction,
    getActiveStudioAgentTask,
    handleManualWorkspaceSwitch,
    rejectStudioAgentAction,
    resumeStudioAgentTaskQueue,
    studioAgent,
} from './studioAgent.ts';
import { observer } from '../state/observer.ts';
import { getTimelineTracks, projectStore } from '../project/session.ts';
import { assistantToolExecutor } from './agentPayments.ts';
import { getAssistantContext, handleAssistantTurnStart } from './assistantContext.ts';
import { getAssistantTools } from './assistantTools.ts';
import { directorToolExecutor, directorTools } from './shortcuts.tsx';

export const AppHeader = observer(function AppHeader() {
    const {
        projectName,
        projectPath,
        lastSavedAt,
        lastAutoSavedAt,
        isProjectSaving,
        isAutoSaving,
        isProjectLoading,
        recentProjects,
        pendingTakeCount,
        changesAfterSave,
        readOnlyVersion,
        saveIssue,
        cloudIssue,
        theme,
        uiMode,
        profiles,
        activeProfileId,
        sidebarCollapsed,
        agentActivityOpen,
        activityDrawerOpen,
        projectMenuOpen,
        latestAgentActivity,
        studioAgentApprovalBundle,
        selectedClipId,
    } = app.get();
    const { storyBible } = projectStore.get();
    const canUndo = getCanUndo();
    const canRedo = getCanRedo();
    const isDesktopProjectApi = getIsDesktopProjectApi();
    const canOpenDesignSystem = getCanOpenDesignSystem();
    const workspaceNav = getWorkspaceNav();
    const studioAgentState = studioAgent.getState();
    const activeStudioAgentTask = getActiveStudioAgentTask();
    const agentTurns = useAgentTurns();
    const runningAgentTurns = agentTurns.filter((turn) => turn.status === 'queued' || turn.status === 'running').length;
    const taskCenterTasks = useTaskCenter();
    const agentStatusMeta = STUDIO_AGENT_STATUS_STYLES[studioAgentState.status];
    const taskSummary = summarizeTasks(taskCenterTasks);
    const activeTaskProgress = taskSummary.activeCount > 0
        ? taskSummary.active.reduce((sum, task) => sum + estimateProgress(task), 0) / taskSummary.activeCount
        : null;
    const activityLabel = studioAgentState.pendingApproval
        ? 'Approval needed'
        : taskSummary.activeCount > 0
            ? `${taskSummary.activeCount} running`
            : studioAgentState.status !== 'idle'
                ? agentStatusMeta.label
                : taskSummary.failedCount > 0
                    ? `${taskSummary.failedCount} failed`
                    : 'Activity';
    const activityTone: 'idle' | 'busy' | 'attention' | 'ready' | 'error' = studioAgentState.pendingApproval
        ? 'attention'
        : taskSummary.activeCount > 0 || studioAgentState.status === 'planning' || studioAgentState.status === 'acting'
            ? 'busy'
            : studioAgentState.status === 'awaiting_approval' || studioAgentState.status === 'verifying'
                ? 'attention'
                : taskSummary.failedCount > 0 || studioAgentState.status === 'error'
                    ? 'error'
                    : studioAgentState.status === 'completed'
                        ? 'ready'
                        : 'idle';
    return (
        <Header
            onUndo={undo}
            onRedo={redo}
            canUndo={canUndo}
            canRedo={canRedo}
            projectName={projectName || storyBible.title}
            projectPath={projectPath}
            lastSavedAt={lastSavedAt}
            lastAutoSavedAt={lastAutoSavedAt}
            isProjectSaving={isProjectSaving}
            isAutoSaving={isAutoSaving}
            isProjectLoading={isProjectLoading}
            onSelectProjectFolder={handleSelectProjectFolder}
            onSaveProject={handleSaveProject}
            {...(isDesktopProjectApi ? {
                onNewProject: () => { setProjectGateError(null); setProjectDialog('new'); },
                onOpenProject: () => { void openProjectSafely(); },
                onSaveProjectAs: () => { setProjectGateError(null); setProjectDialog('saveAs'); },
                recentProjects,
                onOpenRecentProject: (path: string) => { void openProjectSafely(path); },
            } : {})}
            pendingTakeCount={pendingTakeCount}
            hasUnsavedChanges={changesAfterSave}
            saveIssue={readOnlyVersion !== null ? { label: 'Read-only', detail: readOnlyMessage(readOnlyVersion) } : saveIssue ?? cloudIssue}
            onOpenProjectFolder={handleOpenProjectFolder}
            onCloseProject={handleCloseProject}
            onOpenAbout={() => setShowAbout(true)}
            onOpenSettings={() => setShowSettings(true)}
            onOpenPricing={() => setShowPricing(true)}
            onOpenDesignSystem={() => {
                if (canOpenDesignSystem) {
                    setShowDesignSystem(true);
                }
            }}
            canOpenDesignSystem={canOpenDesignSystem}
            theme={theme}
            onSelectTheme={setTheme}
            uiMode={uiMode}
            onSelectUIMode={setUiMode}
            profiles={profiles}
            activeProfileId={activeProfileId}
            onSelectProfile={handleSwitchProfile}
            onCreateProfile={handleCreateProfile}
            onUpdateProfileRole={handleUpdateProfileRole}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={() => setSidebarCollapsed((value) => !value)}
            breadcrumb={{
                group: workspaceNav.activeGroup?.name,
                workspace: workspaceNav.activeItem?.name,
                description: workspaceNav.activeItem?.description,
            }}
            agentActivity={agentTurns.length > 0 ? {
                open: agentActivityOpen,
                running: runningAgentTurns,
                onToggle: () => setAgentActivityOpen((value) => !value),
            } : undefined}
            activity={{
                open: activityDrawerOpen,
                onToggle: () => setActivityDrawerOpen((value) => !value),
                label: activityLabel,
                tone: activityTone,
                progress: activeTaskProgress,
            }}
            projectMenuOpen={projectMenuOpen}
            onProjectMenuOpenChange={setProjectMenuOpen}
            auxiliaryContent={(
                <div className="app-activity-grid">
                    <div className="app-activity-grid__full">
                        <ActivityCenter tasks={taskCenterTasks} />
                    </div>
                    {latestAgentActivity && (
                        <p className="app-activity-grid__full text-xs app-muted" data-testid="latest-agent-activity">
                            {latestAgentActivity.actorName}: {latestAgentActivity.detail}
                        </p>
                    )}
                    <StudioAgentStrip
                        state={studioAgentState}
                        activeTask={activeStudioAgentTask}
                        approvalBundle={studioAgentApprovalBundle}
                        selectedClipId={selectedClipId}
                        showQuickActions={false}
                        onExecute={studioAgent.execute}
                        onResumeTaskQueue={() => resumeStudioAgentTaskQueue()}
                        onApprovePending={approveStudioAgentAction}
                        onRejectPending={() => rejectStudioAgentAction()}
                    />
                </div>
            )}
        />
    );
});

export const Sidebar = observer(function Sidebar() {
    const { activeWorkspace, uiMode, sidebarCollapsed, projectName } = app.get();
    const { storyBible } = projectStore.get();
    const workspaceNav = getWorkspaceNav();
    const sidebarProjectStatus = getSidebarProjectStatus();
    return (
        <AppSidebar
            nav={workspaceNav}
            activeWorkspace={activeWorkspace}
            onSwitch={handleManualWorkspaceSwitch}
            uiMode={uiMode}
            collapsed={sidebarCollapsed}
            projectName={projectName || storyBible.title}
            projectStatus={sidebarProjectStatus}
            onOpenProject={() => setProjectMenuOpen(true)}
            onOpenSettings={() => setShowSettings(true)}
        />
    );
});

export const AssistantPanel = observer(function AssistantPanel() {
    const { apiKeyReady, assistantPrefill } = app.get();
    const assistantTools = getAssistantTools();
    const assistantContext = getAssistantContext();
    return (
        <>
            <button
                type="button"
                className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[1px]"
                onClick={() => setIsAssistantVisible(false)}
                aria-label="Close assistant"
            />
            <div className="fixed inset-y-0 right-0 z-[70] w-full max-w-md border-l border-gray-700 bg-gray-900 shadow-2xl">
                <button
                    type="button"
                    onClick={() => setIsAssistantVisible(false)}
                    className="absolute right-3 top-3 z-10 rounded-md bg-gray-800 px-2 py-1 text-xs text-gray-200 hover:bg-gray-700"
                >
                    Close
                </button>
                <AIAssistant
                    apiKeyReady={apiKeyReady}
                    tools={assistantTools}
                    toolExecutor={assistantToolExecutor}
                    context={assistantContext}
                    onUserTurnStart={handleAssistantTurnStart}
                    prefill={assistantPrefill}
                />
            </div>
        </>
    );
});

export const LivePanel = observer(function LivePanel() {
    const { apiKeyReady, playheadPosition, selectedClipId } = app.get();
    const timelineTracks = getTimelineTracks();
    return (
        <LiveConversation
            apiKeyReady={apiKeyReady}
            onClose={() => setIsLiveVisible(false)}
            directorTools={directorTools}
            directorToolExecutor={directorToolExecutor}
            systemInstruction={`You are a Director AI Assistant for a video editor.
    Current Playhead: ${playheadPosition.toFixed(2)}s.
    Selected Clip ID: ${selectedClipId || 'None'}.
    Tracks: ${timelineTracks.map(t => t.type).join(', ')}.
    Available actions: Split clips, toggle playback, delete clips, mute music.
            Listen to the user's voice command and execute the tool.`}
        />
    );
});
