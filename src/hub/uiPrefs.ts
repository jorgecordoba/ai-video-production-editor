import type {
    ConceptBrandingSubtab,
    ConceptCharacterSubtab,
    ConceptEntityTab,
    ConceptEnvironmentSubtab,
    ConceptPropSubtab,
    DirectorSceneTargetMode,
    ProductionPhase,
} from './types.ts';
import type { FilmingVideoModel, MarketingImageModel, ReferenceImageModel } from './models.ts';
import { ALL_PHASES } from './phases.ts';
import { FILMING_VIDEO_MODELS, MARKETING_MODEL_LABELS, REFERENCE_MODEL_LABELS } from './models.ts';

export const PROJECT_HUB_UI_PREFS_KEY = 'project_hub_ui_prefs_v1';

export type ProjectHubUiPrefs = {
    activePhase?: ProductionPhase;
    conceptEntityTab?: ConceptEntityTab;
    conceptCharacterSubtab?: ConceptCharacterSubtab;
    conceptEnvironmentSubtab?: ConceptEnvironmentSubtab;
    conceptPropSubtab?: ConceptPropSubtab;
    conceptBrandingSubtab?: ConceptBrandingSubtab;
    referenceImageModel?: ReferenceImageModel;
    marketingImageModel?: MarketingImageModel;
    videoModel?: FilmingVideoModel;
    directorSceneTargetMode?: DirectorSceneTargetMode;
    directorSceneRangeStart?: string;
    directorSceneRangeEnd?: string;
    directorSceneListInput?: string;
    useGeminiContextMemory?: boolean;
    /**
     * Continuity self-refine of storyboard images (extra paid images). A new key since #33: the old
     * `useStoryboardContinuityAutoRefine` was saved as on for everyone; it is off until switched on.
     */
    storyboardSelfRefineExtraImages?: boolean;
    /** "Don't ask again for this project" in the review before a storyboard image (#33). */
    skipImageReview?: boolean;
    /**
     * Continuity self-refine of filmed takes (extra paid renders). A new key since #25: the old
     * `useFilmingContinuityAutoRefine` was saved as on for everyone; it is off until switched on.
     */
    filmingSelfRefineExtraTakes?: boolean;
    /** "Don't ask again for this project" in the review before filming. */
    skipFilmingReview?: boolean;
    selectedSceneNumber?: number | null;
    /** The scene last worked on, kept when the view goes to "All"; the Storyboard opens there (#46). */
    lastScene?: { number: number; id?: string };
    scriptPanelCollapsed?: boolean;
    sceneOverviewMode?: 'list' | 'board';
};

export const isProductionPhase = (value: string): value is ProductionPhase =>
ALL_PHASES.some((phase) => phase.id === value);

export const isConceptEntityTab = (value: string): value is ConceptEntityTab =>
value === 'characters' || value === 'environments' || value === 'props' || value === 'branding';

export const isConceptCharacterSubtab = (value: string): value is ConceptCharacterSubtab =>
value === 'base_ref' || value === 'overview';

export const isConceptEnvironmentSubtab = (value: string): value is ConceptEnvironmentSubtab =>
value === 'base_ref' || value === 'angles' || value === 'time_of_day';

export const isConceptPropSubtab = (value: string): value is ConceptPropSubtab =>
value === 'base_ref' || value === 'angles' || value === 'state';

export const isConceptBrandingSubtab = (value: string): value is ConceptBrandingSubtab =>
value === 'base_ref' || value === 'variations';

export const isReferenceImageModel = (value: string): value is ReferenceImageModel =>
Object.prototype.hasOwnProperty.call(REFERENCE_MODEL_LABELS, value);

export const isMarketingImageModel = (value: string): value is MarketingImageModel =>
Object.prototype.hasOwnProperty.call(MARKETING_MODEL_LABELS, value);

export const isFilmingVideoModel = (value: string): value is FilmingVideoModel =>
FILMING_VIDEO_MODELS.includes(value as FilmingVideoModel);

export const isDirectorSceneTargetMode = (value: string): value is DirectorSceneTargetMode =>
value === 'all' || value === 'range' || value === 'list';

export const readProjectHubUiPrefs = (scope: string): ProjectHubUiPrefs => {
    if (typeof window === 'undefined') return {};
    try {
        const raw = localStorage.getItem(PROJECT_HUB_UI_PREFS_KEY);
        if (!raw) return {};
        const all = JSON.parse(raw) as Record<string, ProjectHubUiPrefs>;
        const scoped = all?.[scope];
        if (!scoped || typeof scoped !== 'object') return {};
        const safe: ProjectHubUiPrefs = {};
        if (typeof scoped.activePhase === 'string' && isProductionPhase(scoped.activePhase)) {
            safe.activePhase = scoped.activePhase;
        }
        if (typeof scoped.conceptEntityTab === 'string' && isConceptEntityTab(scoped.conceptEntityTab)) {
            safe.conceptEntityTab = scoped.conceptEntityTab;
        }
        if (typeof scoped.conceptCharacterSubtab === 'string' && isConceptCharacterSubtab(scoped.conceptCharacterSubtab)) {
            safe.conceptCharacterSubtab = scoped.conceptCharacterSubtab;
        }
        // Saved when these were tabs (#237): the table shows the three.
        if (['angles', 'outfits', 'ages'].includes(scoped.conceptCharacterSubtab as string)) safe.conceptCharacterSubtab = 'overview';
        if (typeof scoped.conceptEnvironmentSubtab === 'string' && isConceptEnvironmentSubtab(scoped.conceptEnvironmentSubtab)) {
            safe.conceptEnvironmentSubtab = scoped.conceptEnvironmentSubtab;
        }
        if (typeof scoped.conceptPropSubtab === 'string' && isConceptPropSubtab(scoped.conceptPropSubtab)) {
            safe.conceptPropSubtab = scoped.conceptPropSubtab;
        }
        if (typeof scoped.conceptBrandingSubtab === 'string' && isConceptBrandingSubtab(scoped.conceptBrandingSubtab)) {
            safe.conceptBrandingSubtab = scoped.conceptBrandingSubtab;
        }
        if (typeof scoped.referenceImageModel === 'string' && isReferenceImageModel(scoped.referenceImageModel)) {
            safe.referenceImageModel = scoped.referenceImageModel;
        }
        if (typeof scoped.marketingImageModel === 'string' && isMarketingImageModel(scoped.marketingImageModel)) {
            safe.marketingImageModel = scoped.marketingImageModel;
        }
        if (typeof scoped.videoModel === 'string' && isFilmingVideoModel(scoped.videoModel)) {
            safe.videoModel = scoped.videoModel;
        }
        if (typeof scoped.directorSceneTargetMode === 'string' && isDirectorSceneTargetMode(scoped.directorSceneTargetMode)) {
            safe.directorSceneTargetMode = scoped.directorSceneTargetMode;
        }
        if (typeof scoped.directorSceneRangeStart === 'string') {
            safe.directorSceneRangeStart = scoped.directorSceneRangeStart;
        }
        if (typeof scoped.directorSceneRangeEnd === 'string') {
            safe.directorSceneRangeEnd = scoped.directorSceneRangeEnd;
        }
        if (typeof scoped.directorSceneListInput === 'string') {
            safe.directorSceneListInput = scoped.directorSceneListInput;
        }
        if (typeof scoped.useGeminiContextMemory === 'boolean') {
            safe.useGeminiContextMemory = scoped.useGeminiContextMemory;
        }
        if (typeof scoped.storyboardSelfRefineExtraImages === 'boolean') {
            safe.storyboardSelfRefineExtraImages = scoped.storyboardSelfRefineExtraImages;
        }
        if (typeof scoped.skipImageReview === 'boolean') {
            safe.skipImageReview = scoped.skipImageReview;
        }
        if (typeof scoped.filmingSelfRefineExtraTakes === 'boolean') {
            safe.filmingSelfRefineExtraTakes = scoped.filmingSelfRefineExtraTakes;
        }
        if (typeof scoped.skipFilmingReview === 'boolean') {
            safe.skipFilmingReview = scoped.skipFilmingReview;
        }
        if (scoped.selectedSceneNumber === null || (typeof scoped.selectedSceneNumber === 'number' && Number.isFinite(scoped.selectedSceneNumber))) {
            safe.selectedSceneNumber = scoped.selectedSceneNumber;
        }
        if (scoped.lastScene && Number.isFinite(scoped.lastScene.number)) safe.lastScene = { number: Number(scoped.lastScene.number), ...(typeof scoped.lastScene.id === 'string' ? { id: scoped.lastScene.id } : {}) };
            if (scoped.sceneOverviewMode === 'list' || scoped.sceneOverviewMode === 'board') safe.sceneOverviewMode = scoped.sceneOverviewMode;
        if (typeof scoped.scriptPanelCollapsed === 'boolean') safe.scriptPanelCollapsed = scoped.scriptPanelCollapsed;
        return safe;
    } catch {
        return {};
    }
};

export const writeProjectHubUiPrefs = (scope: string, patch: ProjectHubUiPrefs) => {
    if (typeof window === 'undefined') return;
    try {
        const raw = localStorage.getItem(PROJECT_HUB_UI_PREFS_KEY);
        const all = raw ? JSON.parse(raw) as Record<string, ProjectHubUiPrefs> : {};
        all[scope] = { ...(all[scope] || {}), ...patch };
        localStorage.setItem(PROJECT_HUB_UI_PREFS_KEY, JSON.stringify(all));
    } catch {
        // ignore storage errors
    }
};

/** The name it is saved with, and the default of older versions. */
export const SHEET_MODEL_PREF = ['character_sheet_model', 'seedream-v55-edit-fal'] as const;
export const CLAY_MODEL_PREF = ['creature_clay_model', 'seedream-v55-fal'] as const;

/**
 * The model of the 3-View Sheet or of the clay; 'project' is the image model of the project (#238). Older versions
 * saved their own default at every start, a fal model, chosen or not: that one counts as not chosen.
 */
export const savedSheetModel = (key: string, oldDefault: string): string => {
    try {
        const [now, before] = [localStorage.getItem(`${key}_v2`), localStorage.getItem(`${key}_v1`)];
        const chosen = now ?? (before === oldDefault ? null : before);
        return chosen && isReferenceImageModel(chosen) && chosen !== 'auto' ? chosen : 'project';
    } catch {
        return 'project';
    }
};

/** Only when it is not what would be read anyway: a start is not a choice. */
export const saveSheetModel = (key: string, oldDefault: string, model: string) => {
    if (savedSheetModel(key, oldDefault) === model) return;
    try { localStorage.setItem(`${key}_v2`, model); } catch { /* storage unavailable */ }
};
