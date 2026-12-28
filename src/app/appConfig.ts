import type {
    ProjectCollaboration,
    ProjectSyncConfig,
    ReviewData,
    ShortcutMap,
    StudioAgentApprovalMode,
    StudioAgentCapabilityId,
    StudioAgentControlMode,
    Theme,
    Workspace,
} from '../types';
import type { UIMode } from '../config/uiModes';
import { DEFAULT_SHORTCUTS } from '../utils/shortcuts';
import { STARTUP_PAGES } from '../config/workspaceNav';
import { normalizeUIMode, UI_MODE_STORAGE_KEY } from '../config/uiModes';

export type ProjectSyncStatus = {
    state: 'idle' | 'checking' | 'up-to-date' | 'incoming' | 'error';
    message?: string;
    lastCheckedAt?: string;
    incoming?: { by?: string; at?: string };
    lock?: { by?: string; at?: string; isActive?: boolean };
};

export type ProjectHubPhase =
| 'library'
| 'script'
| 'worldbuilding'
| 'director'
| 'concept'
| 'scene_wall'
| 'storyboard'
| 'filming'
| 'review'
| 'marketing';

export const PROJECT_HUB_PHASES: ProjectHubPhase[] = [
    'library',
    'script',
    'worldbuilding',
    'director',
    'concept',
    'scene_wall',
    'storyboard',
    'filming',
    'review',
    'marketing',
];

export type StartupPreferences = {
    startupWorkspace: Workspace;
    autoOpenAssistant: boolean;
    studioAgentMode: StudioAgentControlMode;
    studioAgentApprovalMode: StudioAgentApprovalMode;
};

export const DEFAULT_PROJECT_COLLABORATION: ProjectCollaboration = {
    collaborators: [],
    chatThreads: [],
    meetingLinks: [],
    storageLinks: [],
};

export const formatCloudDate = (value?: string) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleString() : 'unknown');

/** Outside files listed in one question. */
export const OUTSIDE_FILES_SHOWN = 100;

/** Longer than the 10 minutes a slow host is left alone (projectService). */
export const PENDING_TAKES_RETRY_MS = 11 * 60_000;

export const PENDING_TAKES_MAX_RETRIES = 6;

export const DEFAULT_PROJECT_SYNC: ProjectSyncConfig = {
    provider: undefined,
    rootPath: '',
    autoSync: true,
};

export const INITIAL_REVIEW_DATA: ReviewData = {
    reviewSets: [],
    variants: [],
    comments: [],
    decisions: [],
    tasks: [],
    directorFeedback: [],
    changeRequests: [],
    shotTasks: [],
    shotAnnotations: [],
};

export type AutosaveSettings = {
    enabled: boolean;
    debounceMs: number;
    minIntervalMs: number;
    recoverOnCrash: boolean;
};

export const DEFAULT_AUTOSAVE_SETTINGS: AutosaveSettings = {
    enabled: true,
    debounceMs: 20000,
    minIntervalMs: 60000,
    recoverOnCrash: true,
};

export const clampAutosaveMs = (value: number, min: number, max: number, fallback: number) => {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
};

export const normalizeAutosaveSettings = (value?: Partial<AutosaveSettings> | null): AutosaveSettings => ({
    enabled: value?.enabled !== false,
    debounceMs: clampAutosaveMs(value?.debounceMs ?? DEFAULT_AUTOSAVE_SETTINGS.debounceMs, 3000, 180000, DEFAULT_AUTOSAVE_SETTINGS.debounceMs),
    minIntervalMs: clampAutosaveMs(value?.minIntervalMs ?? DEFAULT_AUTOSAVE_SETTINGS.minIntervalMs, 15000, 900000, DEFAULT_AUTOSAVE_SETTINGS.minIntervalMs),
    recoverOnCrash: value?.recoverOnCrash !== false,
});

export const SYNC_POLL_INTERVAL_MS = 12000;

export const LOCK_HEARTBEAT_MS = 30000;

export const LOCK_STALE_AFTER_MS = 120000;

export const LOCK_FILE_NAME = '.aivp-lock.json';

export const SESSION_ACTIVE_KEY = 'session_active_v1';

export const AUTOSAVE_META_KEY = 'autosave_meta_v1';

export const AUTOSAVE_SETTINGS_KEY = 'autosave_settings_v1';

export const THEME_STORAGE_KEY = 'ui_theme_v1';

export const SHORTCUT_STORAGE_KEY = 'ui_shortcuts_v1';

export const STARTUP_PREFERENCES_KEY = 'startup_preferences_v1';

export const ONBOARDING_COMPLETED_KEY = 'studio_onboarding_completed_v1';

export const SIDEBAR_COLLAPSED_KEY = 'studio_sidebar_collapsed_v1';

export const THEME_OPTIONS: Theme[] = ['dark', 'light'];

export const DEFAULT_STARTUP_PREFERENCES: StartupPreferences = {
    startupWorkspace: 'PROJECT',
    autoOpenAssistant: false,
    studioAgentMode: 'agent',
    studioAgentApprovalMode: 'important_only',
};

export const getInitialTheme = (): Theme => {
    if (typeof window === 'undefined') return 'dark';
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored && THEME_OPTIONS.includes(stored as Theme)) return stored as Theme;
    // Legacy themes (fantasy, cyberpunk, studio, cinematic) collapse onto the two supported looks.
    if (stored === 'studio') return 'light';
    if (stored) return 'dark';
    const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
    return prefersLight ? 'light' : 'dark';
};

export const getInitialShortcuts = (): ShortcutMap => {
    if (typeof window === 'undefined') return DEFAULT_SHORTCUTS;
    const stored = window.localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!stored) return DEFAULT_SHORTCUTS;
    try {
        const parsed = JSON.parse(stored) as Partial<ShortcutMap>;
        return { ...DEFAULT_SHORTCUTS, ...parsed };
    } catch {
        return DEFAULT_SHORTCUTS;
    }
};

export const getInitialAutosaveSettings = (): AutosaveSettings => {
    if (typeof window === 'undefined') return DEFAULT_AUTOSAVE_SETTINGS;
    const stored = window.localStorage.getItem(AUTOSAVE_SETTINGS_KEY);
    if (!stored) return DEFAULT_AUTOSAVE_SETTINGS;
    try {
        const parsed = JSON.parse(stored) as Partial<AutosaveSettings>;
        return normalizeAutosaveSettings(parsed);
    } catch {
        return DEFAULT_AUTOSAVE_SETTINGS;
    }
};

export const getInitialStartupPreferences = (): StartupPreferences => {
    if (typeof window === 'undefined') return DEFAULT_STARTUP_PREFERENCES;
    const stored = window.localStorage.getItem(STARTUP_PREFERENCES_KEY);
    if (!stored) return DEFAULT_STARTUP_PREFERENCES;
    try {
        const parsed = JSON.parse(stored) as Partial<StartupPreferences>;
        const workspace = parsed.startupWorkspace;
        const isWorkspaceValid = STARTUP_PAGES.some((page) => page.id === workspace);
        return {
            startupWorkspace: isWorkspaceValid ? workspace as Workspace : DEFAULT_STARTUP_PREFERENCES.startupWorkspace,
            autoOpenAssistant: parsed.autoOpenAssistant === true,
            studioAgentMode: parsed.studioAgentMode === 'manual' ? 'manual' : DEFAULT_STARTUP_PREFERENCES.studioAgentMode,
            studioAgentApprovalMode: parsed.studioAgentApprovalMode === 'every_action'
                ? 'every_action'
                : DEFAULT_STARTUP_PREFERENCES.studioAgentApprovalMode,
        };
    } catch {
        return DEFAULT_STARTUP_PREFERENCES;
    }
};

export const getInitialUIMode = (): UIMode => {
    if (typeof window === 'undefined') return normalizeUIMode(null);
    return normalizeUIMode(window.localStorage.getItem(UI_MODE_STORAGE_KEY));
};

export const isProjectHubPhase = (value: string): value is ProjectHubPhase =>
PROJECT_HUB_PHASES.includes(value as ProjectHubPhase);

export const BACKGROUND_SAFE_STUDIO_AGENT_CAPABILITIES = new Set<StudioAgentCapabilityId>([
    'write_project_script',
    'improve_project_script',
    'run_director_pass',
    'apply_director_treatment',
    'generate_project_concepts',
    'generate_environment_angles',
    'generate_storyboard_images',
    'generate_storyboard_videos',
    'research_web',
    'analyze_image_asset',
    'edit_image_asset',
    'relight_image_asset',
]);

export const BACKGROUND_SAFE_STUDIO_AGENT_STATUSES = new Set([
    'planning',
    'acting',
    'verifying',
]);

export const hasAnyLocalApiKey = () => {
    if (typeof window === 'undefined') return false;
    return Boolean(
        localStorage.getItem('gemini_api_key') ||
        localStorage.getItem('replicate_api_key') ||
        localStorage.getItem('elevenlabs_api_key') ||
        localStorage.getItem('fal_api_key') ||
        localStorage.getItem('ltx_api_key') ||
        localStorage.getItem('xai_api_key') ||
        localStorage.getItem('machgen_api_key') ||
        localStorage.getItem('sandai_api_key') ||
        localStorage.getItem('runway_api_key') ||
        localStorage.getItem('wavespeed_api_key') ||
        // The model pickers count these providers too (BytePlus runs Seedance/Seedream, Higgsfield runs Soul).
        localStorage.getItem('byteplus_api_key') ||
        localStorage.getItem('higgsfield_api_key') ||
        localStorage.getItem('unsplash_access_key')
    );
};

export const nextPaint = () =>
new Promise<void>((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        setTimeout(resolve, 0);
        return;
    }
    // A hidden or occluded window gets no animation frames; agents drive the app from the background.
    const fallback = window.setTimeout(resolve, 120);
    window.requestAnimationFrame(() => { window.clearTimeout(fallback); resolve(); });
});
