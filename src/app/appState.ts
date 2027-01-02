import type {
    CostSettings,
    MediaItem,
    NamingTemplate,
    ProjectCollaboration,
    ProjectSyncConfig,
    RecentProject,
    ReviewData,
    SceneWallState,
    ShortcutMap,
    StudioAgentApprovalBundle,
    StudioAgentTask,
    Theme,
    UsageLedger,
    UserProfile,
    WaveformCache,
    Workspace,
} from '../types';
import type { KeptProjectFields } from '../utils/unknownFields';
import type { SkippedTake, TakeFailureDecision } from '../utils/shotTakes';
import type { SettingsPlace } from '../components/settingsPlace.ts';
import type { UIMode } from '../config/uiModes';
import type { AutosaveSettings, ProjectHubPhase, ProjectSyncStatus, StartupPreferences } from './appConfig.ts';
import { NO_KEPT_FIELDS } from '../utils/unknownFields';
import { unsavedDeliveries } from '../utils/runwayTaskJournal';
import {
    DEFAULT_PROJECT_COLLABORATION,
    DEFAULT_PROJECT_SYNC,
    getInitialAutosaveSettings,
    getInitialShortcuts,
    getInitialStartupPreferences,
    getInitialTheme,
    getInitialUIMode,
    INITIAL_REVIEW_DATA,
    ONBOARDING_COMPLETED_KEY,
    SIDEBAR_COLLAPSED_KEY,
} from './appConfig.ts';
import { INITIAL_TRACKS } from '../project/session.ts';
import { DEFAULT_COST_SETTINGS, INITIAL_USAGE_LEDGER } from './costRates.ts';
import { createStore } from '../state/store.ts';

/** What the window shows and is doing; what belongs to the project content is in project/session.ts. */
export const app = createStore({
    showAbout: false,
    showSettings: false,
    /** Where Settings opens, when something asked for one place of it. */
    settingsPlace: null as SettingsPlace | null,
    showPricing: false,
    recentProjects: [] as RecentProject[],
    // Application State
    activeWorkspace: 'PROJECT' as Workspace,
    sidebarCollapsed: (() => {
        if (typeof window === 'undefined') return false;
        try {
            return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
        } catch {
            return false;
        }
    })() as boolean,
    activityDrawerOpen: false,
    agentActivityOpen: false,
    projectMenuOpen: false,
    /** Module data published to MCP and saved with the project (also the saved data of removed pages). */
    mcpExtras: {} as Record<string, unknown>,
    selectedClipId: null as string | null,
    activeTrackId: INITIAL_TRACKS[0]?.id || null as string | null,
    playheadPosition: 0,
    isSnappingEnabled: true,
    projectCollaboration: DEFAULT_PROJECT_COLLABORATION as ProjectCollaboration,
    projectSync: DEFAULT_PROJECT_SYNC as ProjectSyncConfig,
    projectSyncStatus: { state: 'idle' } as ProjectSyncStatus,
    projectHubActivePhase: null as ProjectHubPhase | null,
    projectHubRequestedPhase: null as ProjectHubPhase | null,
    projectHubActiveShotNumber: null as number | null,
    studioAgentAssistantControlActive: false,
    studioAgentTasks: [] as StudioAgentTask[],
    studioAgentActiveTaskId: null as string | null,
    studioAgentApprovalBundle: null as StudioAgentApprovalBundle | null,
    latestAgentActivity: null as {
        actorName: string;
        detail: string;
        createdAt: string;
    } | null,
    profiles: [] as UserProfile[],
    activeProfileId: null as string | null,
    reviewData: INITIAL_REVIEW_DATA as ReviewData,
    namingTemplates: [] as NamingTemplate[],
    usageLedger: INITIAL_USAGE_LEDGER as UsageLedger,
    costSettings: DEFAULT_COST_SETTINGS as CostSettings,
    currentPrices: 0,
    waveformCache: {} as WaveformCache,
    sceneWallState: null as SceneWallState | null,
    /** What the open project has that this version does not know; every save writes it back (#95). */
    keptFields: NO_KEPT_FIELDS as KeptProjectFields,
    videoGenSeed: null as MediaItem | null,
    apiKeyReady: false,
    isLiveVisible: false,
    isPlaying: false,
    isAssistantVisible: false,
    assistantPrefill: null as { text: string; nonce: number } | null,
    projectPath: null as string | null,
    projectName: null as string | null,
    lastSavedAt: null as string | null,
    lastAutoSavedAt: null as string | null,
    isProjectSaving: false,
    /** Manual save waiting for the user to decide about takes that could not be read. */
    takeFailurePrompt: null as { failures: SkippedTake[]; resolve: (decision: TakeFailureDecision) => void } | null,
    /** Takes saved as pending (unreadable at the last save, e.g. offline); retried on every save. */
    pendingTakeCount: 0,
    /** Of those, the ones that may load later (not an expired link). */
    retryTakeCount: 0,
    /** Autosave off and state changed while a manual save ran: shown in the header until the next save. */
    changesAfterSave: false,
    /** The last save's problem, shown in the header: files kept by URL, or a failed autosave. */
    saveIssue: null as { label: string; detail: string } | null,
    /** Files the last cloud copy left out; shown when the save itself had no problem. */
    cloudIssue: null as { label: string; detail: string } | null,
    /** The first push of a project found another one with its name in the cloud (#79). */
    sameNameQuestion: null as { provider: string; projectName: string; copy: { freeName: string; modifiedAt?: string }; resolve: (answer: 'new' | 'replace' | null) => void } | null,
    /** What the project just opened brings from outside, for the user to decide (#78). */
    openedOutsideFiles: [] as string[],
    openedCloudLink: null as { sync: ProjectSyncConfig; name: string } | null,
    /** The format of the open project when it is newer than this app's: it is only read (#96). */
    readOnlyVersion: null as number | null,
    projectNotice: null as { title: string; text: string } | null,
    isAutoSaving: false,
    isProjectLoading: false,
    showDesignSystem: false,
    uiMode: getInitialUIMode() as UIMode,
    theme: getInitialTheme() as Theme,
    shortcuts: getInitialShortcuts() as ShortcutMap,
    autosaveSettings: getInitialAutosaveSettings() as AutosaveSettings,
    startupPreferences: getInitialStartupPreferences() as StartupPreferences,
    studioAgentYieldedToManualControl: false,
    showOnboarding: (() => {
        if (typeof window === 'undefined') return false;
        return window.localStorage.getItem(ONBOARDING_COMPLETED_KEY) !== 'true';
    })(),
    /** "New project" / "Save as" / start-up dialog (#31); null when only the start-up gate may show. */
    projectDialog: null as 'new' | 'saveAs' | null,
    /** The project whose name is being changed: another one that opens meanwhile does not get it. */
    renamingSession: null as number | null,
    projectGateBusy: null as string | null,
    projectGateError: null as string | null,
    /** The start-up reopen has finished (or there was nothing to reopen). */
    startupResolved: false,
    // Runway tasks are paid when Runway accepts them: write them to the project folder at once
    // (pending-tasks.json, merged on load), not at the next save, which may never come when autosave
    // is off or the app closes first (review 4, #10). Nothing is written for a project until its
    // tasks change after it was opened.
    // Results delivered since the last save stay in it until a save writes them (review 6, M1).
    unsavedResults: unsavedDeliveries.current(),
    /** Bumped when state changed while a save ran, so an autosave picks it up afterwards. */
    resaveRequest: 0,
    mcpModuleRevision: 0,
    apiKeysRevision: 0,
});

export const setShowAbout = app.setter('showAbout');
const setSettingsPlace = app.setter('settingsPlace');
const setSettingsShown = app.setter('showSettings');
export const setShowSettings = (shows: boolean) => { if (!shows) setSettingsPlace(null); setSettingsShown(shows); };
/** Settings, at the key of one provider or at the models. */
export const openSettingsAt = (place: SettingsPlace | null) => { setSettingsPlace(place); setSettingsShown(true); };
export const setShowPricing = app.setter('showPricing');
export const setRecentProjects = app.setter('recentProjects');
export const setActiveWorkspace = app.setter('activeWorkspace');
export const setSidebarCollapsed = app.setter('sidebarCollapsed');
export const setActivityDrawerOpen = app.setter('activityDrawerOpen');
export const setAgentActivityOpen = app.setter('agentActivityOpen');
export const setProjectMenuOpen = app.setter('projectMenuOpen');
export const setMcpExtras = app.setter('mcpExtras');
export const setSelectedClipId = app.setter('selectedClipId');
export const setActiveTrackId = app.setter('activeTrackId');
export const setPlayheadPosition = app.setter('playheadPosition');
export const setIsSnappingEnabled = app.setter('isSnappingEnabled');
export const setProjectCollaboration = app.setter('projectCollaboration');
export const setProjectSync = app.setter('projectSync');
export const setProjectSyncStatus = app.setter('projectSyncStatus');
export const setProjectHubActivePhase = app.setter('projectHubActivePhase');
export const setProjectHubRequestedPhase = app.setter('projectHubRequestedPhase');
export const setProjectHubActiveShotNumber = app.setter('projectHubActiveShotNumber');
export const setStudioAgentAssistantControlActive = app.setter('studioAgentAssistantControlActive');
export const setStudioAgentTasks = app.setter('studioAgentTasks');
export const setStudioAgentActiveTaskId = app.setter('studioAgentActiveTaskId');
export const setStudioAgentApprovalBundle = app.setter('studioAgentApprovalBundle');
export const setLatestAgentActivity = app.setter('latestAgentActivity');
export const setProfiles = app.setter('profiles');
export const setActiveProfileId = app.setter('activeProfileId');
export const setReviewData = app.setter('reviewData');
export const setNamingTemplates = app.setter('namingTemplates');
export const setUsageLedger = app.setter('usageLedger');
export const setCostSettings = app.setter('costSettings');
export const setCurrentPrices = app.setter('currentPrices');
export const setWaveformCache = app.setter('waveformCache');
export const setSceneWallState = app.setter('sceneWallState');
export const setKeptFields = app.setter('keptFields');
export const setVideoGenSeed = app.setter('videoGenSeed');
export const setApiKeyReady = app.setter('apiKeyReady');
export const setIsLiveVisible = app.setter('isLiveVisible');
export const setIsPlaying = app.setter('isPlaying');
export const setIsAssistantVisible = app.setter('isAssistantVisible');
export const setAssistantPrefill = app.setter('assistantPrefill');
export const setProjectPath = app.setter('projectPath');
export const setProjectName = app.setter('projectName');
export const setLastSavedAt = app.setter('lastSavedAt');
export const setLastAutoSavedAt = app.setter('lastAutoSavedAt');
export const setIsProjectSaving = app.setter('isProjectSaving');
export const setTakeFailurePrompt = app.setter('takeFailurePrompt');
export const setPendingTakeCount = app.setter('pendingTakeCount');
export const setRetryTakeCount = app.setter('retryTakeCount');
export const setChangesAfterSave = app.setter('changesAfterSave');
export const setSaveIssue = app.setter('saveIssue');
export const setCloudIssue = app.setter('cloudIssue');
export const setSameNameQuestion = app.setter('sameNameQuestion');
export const setOpenedOutsideFiles = app.setter('openedOutsideFiles');
export const setOpenedCloudLink = app.setter('openedCloudLink');
export const setReadOnlyVersion = app.setter('readOnlyVersion');
export const setProjectNotice = app.setter('projectNotice');
export const setIsAutoSaving = app.setter('isAutoSaving');
export const setIsProjectLoading = app.setter('isProjectLoading');
export const setShowDesignSystem = app.setter('showDesignSystem');
export const setUiMode = app.setter('uiMode');
export const setTheme = app.setter('theme');
export const setShortcuts = app.setter('shortcuts');
export const setAutosaveSettings = app.setter('autosaveSettings');
export const setStartupPreferences = app.setter('startupPreferences');
export const setStudioAgentYieldedToManualControl = app.setter('studioAgentYieldedToManualControl');
export const setShowOnboarding = app.setter('showOnboarding');
export const setRenamingSession = app.setter('renamingSession');
export const setProjectDialog = app.setter('projectDialog');
export const setProjectGateBusy = app.setter('projectGateBusy');
export const setProjectGateError = app.setter('projectGateError');
export const setStartupResolved = app.setter('startupResolved');
export const setUnsavedResults = app.setter('unsavedResults');
export const setResaveRequest = app.setter('resaveRequest');
export const setMcpModuleRevision = app.setter('mcpModuleRevision');
export const setApiKeysRevision = app.setter('apiKeysRevision');
