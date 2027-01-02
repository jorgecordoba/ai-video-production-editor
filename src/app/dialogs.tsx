import { isOpenedFromSettings } from '../config/uiModes.ts';
import OnboardingModal from '../components/OnboardingModal';
import { TakeSaveFailuresDialog } from '../components/TakeSaveFailuresDialog';
import { OpenedProjectDialog } from '../components/OpenedProjectDialog';
import { showable } from '../utils/showable';
import { describeCloudLink, rememberCloudLink } from '../utils/cloudLink';
import { copyOutsideFiles, selectProjectFolder } from '../services/projectService';
import ApiKeyModal from '../components/ApiKeyModal';
import PricingScreen from '../components/PricingScreen';
import ProjectGate from '../components/ProjectGate';
import { RenameProjectDialog } from '../components/RenameProjectDialog';
import {
    app,
    setActiveWorkspace,
    setApiKeyReady,
    setApiKeysRevision,
    setAutosaveSettings,
    setChangesAfterSave,
    setCostSettings,
    setIsAssistantVisible,
    setOpenedCloudLink,
    setOpenedOutsideFiles,
    setProjectDialog,
    setProjectGateError,
    setProjectSync,
    setRenamingSession,
    setResaveRequest,
    setShortcuts,
    setShowOnboarding,
    setShowPricing,
    setShowSettings,
    setStartupPreferences,
    setTakeFailurePrompt,
    setTheme,
    setUiMode,
    setUsageLedger,
} from './appState.ts';
import { completeOnboarding, getProjectName, getHasAnyApiKeyConfigured } from './access.ts';
import { formatCloudDate, hasAnyLocalApiKey, ONBOARDING_COMPLETED_KEY, OUTSIDE_FILES_SHOWN } from './appConfig.ts';
import { observer } from '../state/observer.ts';
import { cloudQueueRef, pushKey } from '../project/lifecycle/cloud.ts';
import { lastSavedStateRef } from '../project/lifecycle/save.ts';
import { getEffectiveCostRates } from './effectiveCostRates.ts';
import { createProjectSafely, openProjectSafely, renameProject, saveProjectAsSafely } from '../project/lifecycle/open.ts';

export const Onboarding = observer(function Onboarding() {
    const { showOnboarding, theme, startupPreferences, uiMode } = app.get();
    const hasAnyApiKeyConfigured = getHasAnyApiKeyConfigured();
    return (
        <OnboardingModal
            isOpen={showOnboarding}
            theme={theme}
            onSelectTheme={setTheme}
            startupPreferences={startupPreferences}
            onUpdateStartupPreferences={setStartupPreferences}
            hasAnyApiKey={hasAnyApiKeyConfigured}
            onApiKeysChanged={() => {
                setApiKeysRevision((value) => value + 1);
                if (hasAnyLocalApiKey()) setApiKeyReady(true);
            }}
            onOpenApiSettings={() => {
                setShowOnboarding(false);
                setShowSettings(true);
            }}
            onOpenAssistant={() => setIsAssistantVisible(true)}
            onNavigateWorkspace={setActiveWorkspace}
            onComplete={completeOnboarding}
            uiMode={uiMode}
            onSelectUIMode={setUiMode}
        />
    );
});

export const TakeFailures = observer(function TakeFailures() {
    const { takeFailurePrompt } = app.get();
    return (
        <TakeSaveFailuresDialog
            failures={takeFailurePrompt.failures}
            onDecide={(decision) => {
                takeFailurePrompt.resolve(decision);
                setTakeFailurePrompt(null);
            }}
        />
    );
});

export const SameNameQuestion = observer(function SameNameQuestion() {
    const { sameNameQuestion, projectPath } = app.get();
    return (
        <OpenedProjectDialog
            title={`${sameNameQuestion.provider} already has a project named “${showable(sameNameQuestion.projectName)}”`}
            items={[`Last changed there: ${formatCloudDate(sameNameQuestion.copy.modifiedAt)}`]}
            safe={{ label: `Upload as “${showable(sameNameQuestion.copy.freeName)}”`, onClick: () => sameNameQuestion.resolve('new') }}
            accept={{ label: 'Replace the one in the cloud', onClick: () => sameNameQuestion.resolve('replace') }}
            later={{
                label: "Don't upload",
                onClick: () => {
                    setProjectSync((prev) => ({ ...prev, autoSync: false }));
                    if (projectPath) cloudQueueRef.current.drop(pushKey(projectPath));
                    sameNameQuestion.resolve(null);
                },
            }}
        >
            This project has not been uploaded from here before. Replace that copy only if it is this same project.
            To bring the cloud copy here instead, choose “Don't upload” (it turns auto-sync off) and then Pull.
        </OpenedProjectDialog>
    );
});

export const CloudLinkQuestion = observer(function CloudLinkQuestion() {
    const { openedCloudLink, projectPath } = app.get();
    return (
        <OpenedProjectDialog
            title="Keep uploading this project to the cloud?"
            items={describeCloudLink(openedCloudLink.sync, openedCloudLink.name)}
            safe={{ label: "Don't sync", onClick: () => setOpenedCloudLink(null) }}
            accept={{
                label: 'Keep syncing',
                onClick: () => {
                    if (projectPath) rememberCloudLink(openedCloudLink.sync, openedCloudLink.name, projectPath);
                    setProjectSync((prev) => ({ ...prev, autoSync: true }));
                    setOpenedCloudLink(null);
                },
            }}
        >
            The project file says that every save is uploaded here, and this computer has not used this link before.
            If the project comes from someone else, check that you know this place. You can turn auto-sync on later in the project settings.
        </OpenedProjectDialog>
    );
});

export const OutsideFilesQuestion = observer(function OutsideFilesQuestion() {
    const { openedOutsideFiles, autosaveSettings } = app.get();
    return (
        <OpenedProjectDialog
            title={openedOutsideFiles.length === 1 ? 'This project uses a file outside its folder' : `This project uses ${openedOutsideFiles.length} files outside its folder`}
            items={openedOutsideFiles.slice(0, OUTSIDE_FILES_SHOWN)}
            safe={{ label: openedOutsideFiles.length === 1 ? 'Leave it where it is' : 'Leave them where they are', onClick: () => setOpenedOutsideFiles([]) }}
            accept={{
                label: 'Copy into the project',
                onClick: () => {
                    copyOutsideFiles(openedOutsideFiles.slice(0, OUTSIDE_FILES_SHOWN));
                    lastSavedStateRef.current = null; // the next save writes more, with the same state
                    if (autosaveSettings.enabled) setResaveRequest((value) => value + 1);
                    else setChangesAfterSave(true);
                    // Only what was on screen was accepted; the rest is asked next.
                    setOpenedOutsideFiles((prev) => prev.slice(OUTSIDE_FILES_SHOWN));
                },
            }}
        >
            They are on this computer, on another disk, on your network or on the internet. Copied files become part of the project on the next save, and of its cloud copy if it has one.
            {openedOutsideFiles.length === 1 ? 'If you leave it where it is, it is still shown here, but never sent to an AI model.' : 'If you leave them where they are, they are still shown here, but never sent to an AI model.'}
            If the project comes from someone else, copy them only if you know every one.
            {openedOutsideFiles.length > OUTSIDE_FILES_SHOWN && ` These are the first ${OUTSIDE_FILES_SHOWN}; the others are asked about next.`}
        </OpenedProjectDialog>
    );
});

export const SettingsWindow = observer(function SettingsWindow() {
    const { shortcuts, autosaveSettings, startupPreferences, uiMode, settingsPlace } = app.get();
    return (
        <ApiKeyModal
            place={settingsPlace}
            onKeySelected={() => {
                setApiKeysRevision((value) => value + 1); // models and prices follow the keys and hosts saved there
                setApiKeyReady(true);
                setShowSettings(false);
            }}
            onClose={() => setShowSettings(false)}
            onOpenLocalAi={isOpenedFromSettings('LOCAL_AI', uiMode) ? () => { setShowSettings(false); setActiveWorkspace('LOCAL_AI'); } : undefined}
            shortcuts={shortcuts}
            onUpdateShortcuts={setShortcuts}
            autosaveSettings={autosaveSettings}
            onUpdateAutosaveSettings={setAutosaveSettings}
            startupPreferences={startupPreferences}
            onUpdateStartupPreferences={setStartupPreferences}
            onRestartOnboarding={() => {
                localStorage.removeItem(ONBOARDING_COMPLETED_KEY);
                setShowSettings(false);
                setShowOnboarding(true);
            }}
        />
    );
});

export const PricingWindow = observer(function PricingWindow() {
    const { usageLedger, costSettings } = app.get();
    const effectiveCostRates = getEffectiveCostRates();
    return (
        <PricingScreen
            onClose={() => setShowPricing(false)}
            usageLedger={usageLedger}
            costSettings={costSettings}
            effectiveRates={effectiveCostRates}
            onUpdateCostSettings={setCostSettings}
            onUpdateUsage={(update) => setUsageLedger((prev) => ({ ...prev, entries: update(prev.entries) }))}
            projectName={getProjectName()}
        />
    );
});

export const StartDialog = observer(function StartDialog() {
    const { projectDialog, recentProjects, projectGateBusy, isProjectLoading, projectGateError } = app.get();
    return (
        <ProjectGate
            key={projectDialog || 'start'}
            mode={projectDialog || 'start'}
            recentProjects={recentProjects}
            busyLabel={projectGateBusy || (isProjectLoading ? 'Opening the project…' : null)}
            error={projectGateError}
            defaultName={projectDialog === 'saveAs' ? `${getProjectName()} copy` : ''}
            onOpenRecent={(path) => { void openProjectSafely(path); }}
            onOpenFromDisk={() => { void openProjectSafely(); }}
            onPickParentFolder={() => selectProjectFolder()}
            onCreate={(name, parentFolder) => { void (projectDialog === 'saveAs' ? saveProjectAsSafely(name, parentFolder) : createProjectSafely(name, parentFolder)); }}
            onCancel={projectDialog ? () => { setProjectDialog(null); setProjectGateError(null); } : undefined}
        />
    );
});

export const RenameProject = observer(function RenameProject() {
    const close = () => setRenamingSession(null);
    return <RenameProjectDialog name={getProjectName()} onRename={(name) => { renameProject(name); close(); }} onClose={close} />;
});
