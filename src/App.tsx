import { LostPaidRequests } from './components/LostPaidRequests';
import { ProjectNotice } from './components/ProjectNotice';
import PostPageBar from './components/PostPageBar';
import { isPostPage } from './components/PostPageBar';
import FloatingActionButton from './components/FloatingActionButton';
import DesignSystemSheet from './components/DesignSystemSheet';
import AboutModal from './components/AboutModal';
import { PriceUpdateStatusBar } from './components/PriceUpdateStatusBar';
import AgentActivityWindow from './components/AgentActivityWindow';
import { handleOpenProjectFolder } from './project/lifecycle/open.ts';
import {
    app,
    setAgentActivityOpen,
    setIsAssistantVisible,
    setIsLiveVisible,
    setProjectNotice,
    setShowAbout,
    setShowDesignSystem,
    setTheme,
} from './app/appState.ts';
import { handleManualWorkspaceSwitch } from './app/studioAgent.ts';
import { ActiveWorkspace } from './app/ActiveWorkspace.tsx';
import { AppRuntime } from './app/AppRuntime.tsx';
import { AppHeader, AssistantPanel, LivePanel, Sidebar } from './app/shell.tsx';
import {
    CloudLinkQuestion,
    Onboarding,
    OutsideFilesQuestion,
    PricingWindow,
    RenameProject,
    SameNameQuestion,
    SettingsWindow,
    StartDialog,
    TakeFailures,
} from './app/dialogs.tsx';
import { observer } from './state/observer.ts';
import { getProjectSession, getTimelineClips, projectStore } from './project/session.ts';
import { getAllowedWorkspaces, getIsDesktopProjectApi, getIsDirector, getShowLiveConversationTool } from './app/access.ts';
import { getRequestSummaries } from './app/library.ts';

const App = observer(function App() {
    const {
        projectPath,
        theme,
        agentActivityOpen,
        selectedClipId,
        activeWorkspace,
        projectNotice,
        isAssistantVisible,
        isLiveVisible,
        showOnboarding,
        takeFailurePrompt,
        sameNameQuestion,
        openedCloudLink,
        openedOutsideFiles,
        showSettings,
        showPricing,
        showDesignSystem,
        projectDialog,
        renamingSession,
        projectGateBusy,
        startupResolved,
        showAbout,
    } = app.get();
    const { mediaItems } = projectStore.get();
    const isDesktopProjectApi = getIsDesktopProjectApi();
    const isDirector = getIsDirector();
    const requestSummaries = getRequestSummaries();
    const allowedWorkspaces = getAllowedWorkspaces();
    const timelineClips = getTimelineClips();
    const showLiveConversationTool = getShowLiveConversationTool();
    return (
        <div className="app-shell app-frame">
            <AppRuntime />
            <AppHeader />
            <div className="app-frame__body">
                <Sidebar />
                <div className="app-frame__content">
                    {!isDirector && requestSummaries.length > 0 && (
                        <div className="app-banner">
                            <div>
                                <div className="app-banner__title">Director requests</div>
                                <div className="app-banner__text">
                                    {requestSummaries.length} change request{requestSummaries.length === 1 ? '' : 's'} pending.
                                </div>
                            </div>
                            <div className="app-banner__chips">
                                {requestSummaries.map((request) => (
                                    <span key={request.id} className="status-chip status-chip--warm">
                                        {request.type} {request.action} {request.targetName}
                                        {request.affectedShots.length > 0 ? ` → shots ${request.affectedShots.join(', ')}` : ''}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                    {projectNotice && (
                        <ProjectNotice {...projectNotice} onOpenFolder={() => { void handleOpenProjectFolder(); }} onClose={() => setProjectNotice(null)} />
                    )}
                    <LostPaidRequests projectPath={projectPath} />
                    <main className="app-main-surface">
                        <ActiveWorkspace />
                    </main>
                    {isPostPage(activeWorkspace) && (
                        <PostPageBar
                            active={activeWorkspace}
                            allowed={new Set(allowedWorkspaces)}
                            onSelect={handleManualWorkspaceSwitch}
                            summary={`${timelineClips.length} clip${timelineClips.length === 1 ? '' : 's'} · ${mediaItems.length} media${selectedClipId ? ' · clip selected' : ''}`}
                        />
                    )}
                </div>
            </div>

            <FloatingActionButton
                onAssistantClick={() => setIsAssistantVisible(true)}
                onLiveClick={() => setIsLiveVisible(true)}
                showLiveAction={showLiveConversationTool}
            />

            {isAssistantVisible && (
                <AssistantPanel />
            )}

            {isLiveVisible && (
                <LivePanel />
            )}

            <Onboarding />

            {takeFailurePrompt && (
                <TakeFailures />
            )}

            {sameNameQuestion ? (
                <SameNameQuestion />
            ) : openedCloudLink ? (
                <CloudLinkQuestion />
            ) : openedOutsideFiles.length > 0 && (
                <OutsideFilesQuestion />
            )}

            {(!showOnboarding && showSettings) && (
                <SettingsWindow />
            )}
            {showPricing && (
                <PricingWindow />
            )}
            <DesignSystemSheet
                isOpen={showDesignSystem}
                onClose={() => setShowDesignSystem(false)}
                theme={theme}
                onSelectTheme={setTheme}
            />

            {/* Stays up while a project is being opened from it (its busy label shows): the editor is not used without a project. */}
            {(projectDialog || projectGateBusy || (isDesktopProjectApi && (!startupResolved || !projectPath))) && (
                <StartDialog />
            )}
            {renamingSession !== null && renamingSession === getProjectSession() && <RenameProject />}
            {showAbout && (
                <AboutModal
                    onClose={() => setShowAbout(false)}
                />
            )}

            <PriceUpdateStatusBar />
            <AgentActivityWindow open={agentActivityOpen} onOpenChange={setAgentActivityOpen} />
        </div>
    );
});

export default App;
