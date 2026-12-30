import type { ShotFilter } from '../utils/sceneOverview';
import type { DirectorTreatment, ReviewFeedback, ScriptDoctorImprovement, ScriptLength, ScriptQualityReport } from '../types';
import type { FilmingModelSettings } from '../utils/filmingShotSettings';
import type { GeminiOmniAspect, GeminiOmniResolution } from '../services/geminiOmniVideo';
import type { OpenReview } from './reviewGate.ts';
import type { ScriptLineSpeakRequest } from '../components/filming/ScriptLineSpeakDialog';
import type {
    ConceptBatch,
    CharacterSheetTab,
    ProfileWriting,
    PromptWriting,
    AspectRatioOption,
    ConceptBrandingSubtab,
    ConceptCharacterSubtab,
    ConceptEntityTab,
    ConceptEnvironmentSubtab,
    ConceptPropSubtab,
    DirectorSceneTargetMode,
    LibraryAsset,
    LibraryTarget,
    MoodboardLinkReportEntry,
    ProductionPhase,
    ReferenceSuggestion,
    RelightTarget,
} from './types.ts';
import type { SettingUse } from './setting.ts';
import type { AngleImageModel, FilmingVideoModel, MarketingImageModel, OutfitImageModel, ReferenceImageModel, RelightModel } from './models.ts';
import { getPreferredImageModel } from '../services/localSetupService';
import { removedReason } from '../utils/removedModels';
import { LIGHTING_PRESETS } from '../data/lightingData';
import { RELIGHT_DIRECTIONS, RELIGHT_PRESETS } from '../utils/relight';
import { CLAY_MODEL_PREF, isReferenceImageModel, savedSheetModel, SHEET_MODEL_PREF } from './uiPrefs.ts';
import { ANGLE_MODEL_OPTIONS, ANGLE_MODEL_STORAGE_KEY, OUTFIT_MODEL_OPTIONS, OUTFIT_MODEL_STORAGE_KEY } from './models.ts';
import { createStore } from '../state/store.ts';
import type { KlingShotType } from '../services/klingRequest.ts';
import type { LtxCameraMotion } from '../utils/ltxCamera.ts';

/** What the Project Hub shows and is doing: the phase, its choices, its windows. The project itself is in project/session.ts. */
export const hub = createStore({
    activePhase: 'script' as ProductionPhase,
    /** "More steps" of Simple: null until the user opens or closes it in this project. */
    moreStepsOpen: null as boolean | null,
    storyboardFocusShot: null as number | null,
    /** The shot sheet slides in when a shot is picked; closed, the shots have the whole width (#46). */
    shotSheetOpen: false,
    /** Scenes = the overview, as a list or as the board (Scene Wall); Shots = the work on one scene (#49). */
    storyboardTab: 'shots' as 'scenes' | 'shots',
    sceneOverviewMode: 'list' as 'list' | 'board',
    shotFilter: 'all' as ShotFilter,
    /** The scene's key, so the dialog stays with its scene when the numbers change. */
    deletingScene: null as string | null,
    scriptPanelCollapsed: false as boolean,
    lastScene: undefined as { number: number; id?: string } | undefined,
    /** Storyboard multi-selection for merging (Ctrl/⌘ + click toggles, Shift + click selects a range). */
    mergeSelection: [] as number[],
    mergeDialogOpen: false,
    /** Shot shown in the Burst Frame dialog (Storyboard → "Burst Frame"). */
    burstShotNumber: null as number | null,
    /** Scene whose "Fill scene from one image" panel is open. */
    burstSceneNumber: null as number | null,
    hubSceneNumber: null as number | null,
    filmingFocusShot: null as number | null,
    conceptEntityTab: 'characters' as ConceptEntityTab,
    conceptCharacterSubtab: 'base_ref' as ConceptCharacterSubtab,
    conceptEnvironmentSubtab: 'base_ref' as ConceptEnvironmentSubtab,
    conceptPropSubtab: 'base_ref' as ConceptPropSubtab,
    conceptBrandingSubtab: 'base_ref' as ConceptBrandingSubtab,
    isLoading: false as string | boolean,
    /** The next time these are used, Setting is not sent (#245, setting.ts). */
    settingLeftOut: [] as SettingUse[],
    promptWriting: {} as Record<string, PromptWriting>,
    profileWriting: {} as Record<string, ProfileWriting>,
    /** The prompts asked for together are at this one. */
    promptBatch: null as { id: string; index: number; total: number; name: string } | null,
    conceptBatch: { isOpen: false, step: 'prompts', choice: {}, angles: [], writeEmpty: false, asked: [], making: null, result: null } as ConceptBatch,
    error: null as string | null,
    /** Something that happened, not an error; it goes by itself. */
    notice: null as string | null,
    scriptInputMode: 'paste' as 'paste' | 'generate',
    scriptGenerationPrompt: '',
    // Initialize with persisted type or default to trailer
    scriptLength: 'trailer' as ScriptLength,
    scriptWritingMode: 'fast' as 'fast' | 'slow',
    referenceImageModel: (() => {
        const preferred = getPreferredImageModel();
        return preferred && isReferenceImageModel(preferred) && !removedReason(preferred) ? preferred : 'nano';
    })() as ReferenceImageModel,
    marketingImageModel: 'nano-banana-pro' as MarketingImageModel,
    videoModel: 'auto' as FilmingVideoModel,
    videoDurationSeconds: 5 as number,
    ltxAspectRatio: '16:9' as '16:9' | '9:16',
    ltxResolution: '1080p' as '1080p' | '2k' | '4k',
    ltxFps: 24 as 24 | 25 | 48 | 50,
    ltxCameraMotion: 'none' as LtxCameraMotion,
    ltxGenerateAudio: true as boolean,
    pVideoAspectRatio: '16:9' as '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '1:1',
    pVideoResolution: '720p' as '720p' | '1080p',
    pVideoFps: 24 as 24 | 48,
    pVideoDraftMode: false as boolean,
    pVideoPromptUpsampling: true as boolean,
    klingAspectRatio: '16:9' as '16:9' | '9:16' | '1:1',
    klingGenerateAudio: true as boolean,
    klingShotType: 'customize' as KlingShotType,
    klingNegativePrompt: '' as string,
    klingCfgScale: 0.5 as number,
    klingMultiPromptText: '' as string,
    klingBindConceptElements: true as boolean,
    klingUseReferenceVideoForO3: false as boolean,
    veoElementsText: '' as string,
    veoBindConceptElements: true as boolean,
    referenceLoraUrl: '' as string,
    referenceLoraScale: 0.75 as number,
    // Runway defaults for Filming; a shot can override them in its Advanced window.
    runwayFilming: { runwayResolution: '720p', runwayImageMode: 'keyframes', runwayAudio: true, runwayAspectRatio: '16:9', runwayDraft: false } as Pick<FilmingModelSettings, 'runwayResolution' | 'runwayImageMode' | 'runwayAudio' | 'runwayAspectRatio' | 'runwayDraft'>,
    // Gemini Omni Flash defaults for Filming (#22); a shot can override them in its Advanced window.
    geminiOmniFilming: { geminiOmniResolution: '720p', geminiOmniAspectRatio: '16:9' } as { geminiOmniResolution: GeminiOmniResolution; geminiOmniAspectRatio: GeminiOmniAspect },
    /** Shot whose Filming → Advanced window is open. */
    advancedShotNumber: null as number | null,
    referenceAspectRatio: '16:9' as AspectRatioOption,
    imageSize: '1K' as '1K' | '2K' | '4K',
    useGeminiContextMemory: true as boolean,
    useStoryboardContinuityAutoRefine: false as boolean,
    skipImageReview: false as boolean,
    useFilmingContinuityAutoRefine: false as boolean,
    skipFilmingReview: false as boolean,
    // The open review panel (one shot, or the Film-all summary) and the promise waiting on it.
    /** What waits for an answer before it is paid (reviewGate.ts). */
    openReview: null as OpenReview | null,
    geminiContextShotId: null as number | null,
    geminiFilmingContextShotId: null as number | null,
    geminiContinuityReviewRunning: false,
    videoReviewRunningShots: [] as number[],
    visualStyle: '',
    directorPersona: 'none',
    directorPersonaPromptOverride: '',
    shotPersonaFilter: 'all' as string,
    storyboardSceneView: 'selected' as 'selected' | 'all',
    directorSceneTargetMode: 'all' as DirectorSceneTargetMode,
    directorSceneRangeStart: '1',
    directorSceneRangeEnd: '1',
    directorSceneListInput: '',
    personaImportOpen: false,
    personaImportText: '',
    personaImportError: null as string | null,
    showPresets: false,
    reviewFeedback: null as ReviewFeedback | null,
    cameraPresetId: 'auto',
    lensPresetId: 'auto',
    personaPresetName: '',
    personaPresetPersonaId: 'none',
    personaPresetCameraId: 'auto',
    personaPresetLensId: 'auto',
    personaPresetLightingId: LIGHTING_PRESETS[0]?.id || 'golden',
    activeInpaintShotId: null as number | null,
    activeKlingPanelShotId: null as number | null,
    buildingKlingPanelShotIds: [] as number[],
    activeRelight: null as { target: RelightTarget; imageUrl: string; title: string } | null,
    relightModel: 'gemini' as RelightModel,
    relightPresetId: RELIGHT_PRESETS[0]?.id || 'neutral',
    relightDirectionId: RELIGHT_DIRECTIONS[0]?.id || 'front',
    relightIntensity: 0.7,
    relightSoftness: 0.6,
    relightColor: '#ffffff',
    relightEnvironment: '',
    relightNotes: '',
    relightStatus: null as string | null,
    relightIsRunning: false,
    activeAngleShotId: null as number | null,
    extraShotIdea: '',
    /** Chosen position for "Add Extra Shot" (encodeInsertPosition); empty or stale falls back to a default. */
    extraShotPosition: '' as string,
    extraShotSuggestions: [] as ReferenceSuggestion[],
    isGeneratingExtraShot: false,
    /** With `referenceId`, the picture can be made the main one of that reference. */
    fullResView: null as { url: string; title?: string; referenceId?: string } | null,
    /** The reference whose earlier images are open. */
    activeHistoryId: null as string | null,
    compareState: null as { shotId: number; leftIndex: number; rightIndex: number } | null,
    /** Voice window target: a character id, or 'project' for the project default voice. */
    voicePickerTarget: null as string | null,
    activeCharacterSheetId: null as string | null,
    characterSheetTab: 'portrait' as CharacterSheetTab,
    newCharacterOpen: false,
    /** Old shots whose scene looks wrong (#44): proposed, and applied only when the user accepts. */
    sceneRepairOpen: false,
    /** Shots made before shots had script lines: proposed from their words, linked only when accepted. */
    scriptLinkOpen: false,
    scriptLinkLater: false,
    /** The scene of the open report by its id, so it stays the same scene when its number changes. */
    syncSceneKey: null as string | null,
    syncShowKept: false,
    // Interactive Script Editing States
    selectedScriptText: '',
    editInstruction: '',
    showEditPopup: false,
    revisionsOpen: false,
    plotSuggestions: [] as string[],
    styleSuggestions: [] as string[],
    scriptReport: null as ScriptQualityReport | null,
    scriptDoctorPreview: null as ScriptDoctorImprovement | null,
    scriptDoctorStatus: null as string | null,
    isApplyingScriptDoctor: false,
    moodboardLinkSummary: null as string | null,
    moodboardLinkProgress: null as { phase: 'analyzing' | 'mapping'; processed: number; total: number } | null,
    moodboardLinkReport: [] as MoodboardLinkReportEntry[],
    libraryPicker: { isOpen: false, target: null } as { isOpen: boolean; target: LibraryTarget | null },
    libraryAssets: [] as LibraryAsset[],
    libraryStatus: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
    libraryError: null as string | null,
    librarySearch: '',
    directorTreatment: null as DirectorTreatment | null,
    activeDirectorSnapshotId: null as string | null,
    directorSnapshotName: '',
    isDirecting: false,
    isDirectorVoiceOpen: false,
    isDirectorAudioTranscribing: false,
    directorAudioTranscript: '',
    directorAudioSourceName: '',
    directorAudioStatus: null as string | null,
    outfitImageModel: (() => {
        try {
            const stored = localStorage.getItem(OUTFIT_MODEL_STORAGE_KEY);
            return OUTFIT_MODEL_OPTIONS.some((option) => option.id === stored) ? stored as OutfitImageModel : 'same';
        } catch {
            return 'same';
        }
    })() as OutfitImageModel,
    angleImageModel: (() => {
        try {
            const stored = localStorage.getItem(ANGLE_MODEL_STORAGE_KEY);
            return ANGLE_MODEL_OPTIONS.some((option) => option.id === stored) || stored === 'same' ? (stored as AngleImageModel) : 'same';
        } catch {
            return 'same';
        }
    })() as AngleImageModel,
    sheetImageModel: savedSheetModel(...SHEET_MODEL_PREF),
    clayImageModel: savedSheetModel(...CLAY_MODEL_PREF),
    /** The Storyboard shot whose context-reference "From library" picker is open, if any. */
    contextRefPicker: null as number | null,
    /** The shot card's Start/End frame "Library" picker that is open, if any. */
    filmingFramePicker: null as { shot: number; slot: 'start' | 'end' } | null,
    /**
     * A character's own lines in the shot's script, spoken with their Concept voice (#59): the dialogue
     * itself, in the script's language. Reused when this project already has it; otherwise a paid
     * text-to-speech call, only after a confirm with the text and cost. Not cut (it is the dialogue).
     */
    /** The window that directs a script line before it is spoken (#64); resolved by the window's buttons. */
    scriptLineDialog: null as ScriptLineSpeakRequest | null,
    collectingRunwayTaskIds: [] as string[],
    directingScene: null as number | null,
    /** The line shown after takes went to the timeline (#29); clears itself. */
    timelineNotice: null as string | null,
});

export const setActivePhase = hub.setter('activePhase');
export const setMoreStepsOpen = hub.setter('moreStepsOpen');
export const setStoryboardFocusShot = hub.setter('storyboardFocusShot');
export const setShotSheetOpen = hub.setter('shotSheetOpen');
export const setStoryboardTab = hub.setter('storyboardTab');
export const setSceneOverviewMode = hub.setter('sceneOverviewMode');
export const setShotFilter = hub.setter('shotFilter');
export const setDeletingScene = hub.setter('deletingScene');
export const setScriptPanelCollapsed = hub.setter('scriptPanelCollapsed');
export const setLastScene = hub.setter('lastScene');
export const setMergeSelection = hub.setter('mergeSelection');
export const setMergeDialogOpen = hub.setter('mergeDialogOpen');
export const setBurstShotNumber = hub.setter('burstShotNumber');
export const setBurstSceneNumber = hub.setter('burstSceneNumber');
export const setHubSceneNumber = hub.setter('hubSceneNumber');
export const setFilmingFocusShot = hub.setter('filmingFocusShot');
export const setConceptEntityTab = hub.setter('conceptEntityTab');
export const setConceptCharacterSubtab = hub.setter('conceptCharacterSubtab');
export const setConceptEnvironmentSubtab = hub.setter('conceptEnvironmentSubtab');
export const setConceptPropSubtab = hub.setter('conceptPropSubtab');
export const setConceptBrandingSubtab = hub.setter('conceptBrandingSubtab');
export const setIsLoading = hub.setter('isLoading');
export const setPromptWriting = hub.setter('promptWriting');
export const setProfileWriting = hub.setter('profileWriting');
export const setPromptBatch = hub.setter('promptBatch');
export const setErrorState = hub.setter('error');
export const setNotice = hub.setter('notice');
export const setScriptInputMode = hub.setter('scriptInputMode');
export const setScriptGenerationPrompt = hub.setter('scriptGenerationPrompt');
export const setScriptLength = hub.setter('scriptLength');
export const setScriptWritingMode = hub.setter('scriptWritingMode');
export const setReferenceImageModel = hub.setter('referenceImageModel');
export const setMarketingImageModel = hub.setter('marketingImageModel');
export const setVideoModel = hub.setter('videoModel');
export const setVideoDurationSeconds = hub.setter('videoDurationSeconds');
export const setLtxAspectRatio = hub.setter('ltxAspectRatio');
export const setLtxResolution = hub.setter('ltxResolution');
export const setLtxFps = hub.setter('ltxFps');
export const setLtxCameraMotion = hub.setter('ltxCameraMotion');
export const setLtxGenerateAudio = hub.setter('ltxGenerateAudio');
export const setPVideoAspectRatio = hub.setter('pVideoAspectRatio');
export const setPVideoResolution = hub.setter('pVideoResolution');
export const setPVideoFps = hub.setter('pVideoFps');
export const setPVideoDraftMode = hub.setter('pVideoDraftMode');
export const setPVideoPromptUpsampling = hub.setter('pVideoPromptUpsampling');
export const setKlingAspectRatio = hub.setter('klingAspectRatio');
export const setKlingGenerateAudio = hub.setter('klingGenerateAudio');
export const setKlingShotType = hub.setter('klingShotType');
export const setKlingNegativePrompt = hub.setter('klingNegativePrompt');
export const setKlingCfgScale = hub.setter('klingCfgScale');
export const setKlingMultiPromptText = hub.setter('klingMultiPromptText');
export const setKlingBindConceptElements = hub.setter('klingBindConceptElements');
export const setKlingUseReferenceVideoForO3 = hub.setter('klingUseReferenceVideoForO3');
export const setVeoElementsText = hub.setter('veoElementsText');
export const setVeoBindConceptElements = hub.setter('veoBindConceptElements');
export const setReferenceLoraUrl = hub.setter('referenceLoraUrl');
export const setReferenceLoraScale = hub.setter('referenceLoraScale');
export const setRunwayFilming = hub.setter('runwayFilming');
export const setGeminiOmniFilming = hub.setter('geminiOmniFilming');
export const setAdvancedShotNumber = hub.setter('advancedShotNumber');
/** 239:100 is the same format as 2.39:1 under an older name (#223). */
const storeAspectRatio = hub.setter('referenceAspectRatio');
export const setReferenceAspectRatio = (ratio: AspectRatioOption) => storeAspectRatio(ratio === '239:100' ? '2.39:1' : ratio);
export const setImageSize = hub.setter('imageSize');
export const setUseGeminiContextMemory = hub.setter('useGeminiContextMemory');
export const setUseStoryboardContinuityAutoRefine = hub.setter('useStoryboardContinuityAutoRefine');
export const setSkipImageReview = hub.setter('skipImageReview');
export const setUseFilmingContinuityAutoRefine = hub.setter('useFilmingContinuityAutoRefine');
export const setSkipFilmingReview = hub.setter('skipFilmingReview');
export const setOpenReview = hub.setter('openReview');
export const setGeminiContextShotId = hub.setter('geminiContextShotId');
export const setGeminiFilmingContextShotId = hub.setter('geminiFilmingContextShotId');
export const setGeminiContinuityReviewRunning = hub.setter('geminiContinuityReviewRunning');
export const setVideoReviewRunningShots = hub.setter('videoReviewRunningShots');
export const setVisualStyle = hub.setter('visualStyle');
export const setDirectorPersona = hub.setter('directorPersona');
export const setDirectorPersonaPromptOverride = hub.setter('directorPersonaPromptOverride');
export const setShotPersonaFilter = hub.setter('shotPersonaFilter');
export const setStoryboardSceneView = hub.setter('storyboardSceneView');
export const setDirectorSceneTargetMode = hub.setter('directorSceneTargetMode');
export const setDirectorSceneRangeStart = hub.setter('directorSceneRangeStart');
export const setDirectorSceneRangeEnd = hub.setter('directorSceneRangeEnd');
export const setDirectorSceneListInput = hub.setter('directorSceneListInput');
export const setPersonaImportOpen = hub.setter('personaImportOpen');
export const setPersonaImportText = hub.setter('personaImportText');
export const setPersonaImportError = hub.setter('personaImportError');
export const setShowPresets = hub.setter('showPresets');
export const setReviewFeedback = hub.setter('reviewFeedback');
export const setCameraPresetId = hub.setter('cameraPresetId');
export const setLensPresetId = hub.setter('lensPresetId');
export const setPersonaPresetName = hub.setter('personaPresetName');
export const setPersonaPresetPersonaId = hub.setter('personaPresetPersonaId');
export const setPersonaPresetCameraId = hub.setter('personaPresetCameraId');
export const setPersonaPresetLensId = hub.setter('personaPresetLensId');
export const setPersonaPresetLightingId = hub.setter('personaPresetLightingId');
export const setActiveInpaintShotId = hub.setter('activeInpaintShotId');
export const setActiveKlingPanelShotId = hub.setter('activeKlingPanelShotId');
export const setBuildingKlingPanelShotIds = hub.setter('buildingKlingPanelShotIds');
export const setActiveRelight = hub.setter('activeRelight');
export const setRelightModel = hub.setter('relightModel');
export const setRelightPresetId = hub.setter('relightPresetId');
export const setRelightDirectionId = hub.setter('relightDirectionId');
export const setRelightIntensity = hub.setter('relightIntensity');
export const setRelightSoftness = hub.setter('relightSoftness');
export const setRelightColor = hub.setter('relightColor');
export const setRelightEnvironment = hub.setter('relightEnvironment');
export const setRelightNotes = hub.setter('relightNotes');
export const setRelightStatus = hub.setter('relightStatus');
export const setRelightIsRunning = hub.setter('relightIsRunning');
export const setActiveAngleShotId = hub.setter('activeAngleShotId');
export const setExtraShotIdea = hub.setter('extraShotIdea');
export const setExtraShotPosition = hub.setter('extraShotPosition');
export const setExtraShotSuggestions = hub.setter('extraShotSuggestions');
export const setIsGeneratingExtraShot = hub.setter('isGeneratingExtraShot');
export const setFullResView = hub.setter('fullResView');
export const setActiveHistoryId = hub.setter('activeHistoryId');
export const setCompareState = hub.setter('compareState');
export const setVoicePickerTarget = hub.setter('voicePickerTarget');
export const setActiveCharacterSheetId = hub.setter('activeCharacterSheetId');
export const setCharacterSheetTab = hub.setter('characterSheetTab');
/** The sheet of a character, at one of its tabs. */
export const openCharacterSheet = (id: string, tab: CharacterSheetTab = 'portrait') => hub.patch({ activeCharacterSheetId: id, characterSheetTab: tab });
export const setNewCharacterOpen = hub.setter('newCharacterOpen');
export const setSceneRepairOpen = hub.setter('sceneRepairOpen');
export const setScriptLinkOpen = hub.setter('scriptLinkOpen');
export const setScriptLinkLater = hub.setter('scriptLinkLater');
export const setSyncSceneKey = hub.setter('syncSceneKey');
export const setSyncShowKept = hub.setter('syncShowKept');
export const setSelectedScriptText = hub.setter('selectedScriptText');
export const setEditInstruction = hub.setter('editInstruction');
export const setShowEditPopup = hub.setter('showEditPopup');
export const setRevisionsOpen = hub.setter('revisionsOpen');
export const setPlotSuggestions = hub.setter('plotSuggestions');
export const setStyleSuggestions = hub.setter('styleSuggestions');
export const setScriptReport = hub.setter('scriptReport');
export const setScriptDoctorPreview = hub.setter('scriptDoctorPreview');
export const setScriptDoctorStatus = hub.setter('scriptDoctorStatus');
export const setIsApplyingScriptDoctor = hub.setter('isApplyingScriptDoctor');
export const setMoodboardLinkSummary = hub.setter('moodboardLinkSummary');
export const setMoodboardLinkProgress = hub.setter('moodboardLinkProgress');
export const setMoodboardLinkReport = hub.setter('moodboardLinkReport');
export const setLibraryPicker = hub.setter('libraryPicker');
export const setLibraryAssets = hub.setter('libraryAssets');
export const setLibraryStatus = hub.setter('libraryStatus');
export const setLibraryError = hub.setter('libraryError');
export const setLibrarySearch = hub.setter('librarySearch');
export const setDirectorTreatment = hub.setter('directorTreatment');
export const setActiveDirectorSnapshotId = hub.setter('activeDirectorSnapshotId');
export const setDirectorSnapshotName = hub.setter('directorSnapshotName');
export const setIsDirecting = hub.setter('isDirecting');
export const setIsDirectorVoiceOpen = hub.setter('isDirectorVoiceOpen');
export const setIsDirectorAudioTranscribing = hub.setter('isDirectorAudioTranscribing');
export const setDirectorAudioTranscript = hub.setter('directorAudioTranscript');
export const setDirectorAudioSourceName = hub.setter('directorAudioSourceName');
export const setDirectorAudioStatus = hub.setter('directorAudioStatus');
export const setOutfitImageModelState = hub.setter('outfitImageModel');
export const setAngleImageModelState = hub.setter('angleImageModel');
export const setSheetImageModel = hub.setter('sheetImageModel');
export const setClayImageModel = hub.setter('clayImageModel');
export const setContextRefPicker = hub.setter('contextRefPicker');
export const setFilmingFramePicker = hub.setter('filmingFramePicker');
export const setScriptLineDialog = hub.setter('scriptLineDialog');
export const setCollectingRunwayTaskIds = hub.setter('collectingRunwayTaskIds');
export const setDirectingScene = hub.setter('directingScene');
export const setTimelineNotice = hub.setter('timelineNotice');
