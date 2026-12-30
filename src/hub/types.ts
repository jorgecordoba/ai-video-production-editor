import type { CreatureWorkshop, ReferenceItem, ScriptLength, ShotContinuityReview, ShotVideoReview, ShotVideoTakeComparison } from '../types';
import type { ShotVideoPromptRequest } from '../utils/shotVideoPrompt';

export type ProjectHubStudioAutomationBindings = {
    writeProjectScript: (payload: {
        prompt: string;
        length?: ScriptLength;
        mode?: 'fast' | 'slow';
        /** false: without Setting this time (#245). The same in the others. */
        useSetting?: boolean;
    }) => Promise<{ detail: string; script: string }>;
    improveProjectScript: (payload?: {
        instruction?: string;
        targetScore?: number;
        maxPasses?: number;
    }) => Promise<{ detail: string; score?: number; passesApplied: number }>;
    generateProjectConcepts: (payload?: {
        limit?: number;
        useSetting?: boolean;
    }) => Promise<{ detail: string; generatedCount: number }>;
    generateEnvironmentAngles: (payload?: {
        environmentName?: string;
    }) => Promise<{ detail: string; generatedCount: number }>;
    runDirectorPass: (payload?: { useSetting?: boolean }) => Promise<{ detail: string; shotCount: number }>;
    applyDirectorTreatment: () => Promise<{ detail: string; shotCount: number }>;
    generateStoryboardImages: (payload?: { limit?: number }) => Promise<{ detail: string; generatedCount: number }>;
    generateStoryboardVideos: (payload?: { limit?: number }) => Promise<{ detail: string; generatedCount: number }>;
    /** Image and video model pickers: current choice and every option. */
    getModels: () => ProjectHubModelCatalog;
    setModels: (payload: { imageModel?: string; videoModel?: string; aspectRatio?: string }) => { imageModel: string; videoModel: string; aspectRatio: string };
    /** One shot's storyboard frame / video, or one reference image, with the selected models. Throws with the hub's error. */
    generateShotImage: (payload: { shot: number }) => Promise<{ detail: string }>;
    generateShotVideo: (payload: { shot: number }) => Promise<{ detail: string }>;
    generateReferenceImage: (payload: { referenceId: string; instruction?: string; useSetting?: boolean }) => Promise<{ detail: string }>;
    /** Outfit model picker; "same" resolves to the image model's edit sibling (or Seedream). */
    getOutfitModels: () => { current: string; resolved: string; options: Array<{ id: string; label: string; group: string }> };
    setOutfitModel: (model: string) => void;
    /** Render one outfit: the character's base reference image (+ clothing refs) through the outfit model. */
    renderOutfit: (payload: { characterId: string; outfitId: string }) => Promise<{ detail: string }>;
    /** The hub's own planner: outfits from the script, then renders them. */
    planOutfits: (payload: { characterId: string; count?: number }) => Promise<{ detail: string }>;
    /** Storyboard continuity auto-refine (Gemini reviews each frame and re-renders up to 3 times). */
    getStoryboardOptions: () => { autoRefine: boolean };
    setStoryboardOptions: (payload: { autoRefine?: boolean }) => void;
    /** Visual continuity review of rendered frames (screen-order neighbours + references); stores the review on each shot. */
    reviewContinuity: (payload: { shots: number[] }) => Promise<Array<{ shot: number; review?: ShotContinuityReview; error?: string }>>;
    /** Gemini watches the filmed takes (with sound), scores them and, with compareVersions, picks the best take; stored on each shot. */
    reviewVideos: (payload: { shots: number[]; compareVersions?: boolean; selectBest?: boolean; force?: boolean; isCancelled?: () => boolean }) => Promise<Array<{ shot: number; error?: string; takes?: string[]; reviews?: ShotVideoReview[]; comparison?: ShotVideoTakeComparison | null; selectedVideoUrl?: string }>>;
    /** One new view of a reference from a camera yaw (180 = reverse side), stored with its angles. */
    generateReferenceAngle: (payload: { referenceId: string; yaw: number; note?: string }) => Promise<{ url: string }>;
    generateCharacterSheet: (payload: { referenceId: string; model?: string }) => Promise<{ url: string }>;
    getShotVideoPromptContext: (payload: { shot: number }) => ShotVideoPromptRequest | null;
    /** A step of this creature is running (from a button or another agent call). */
    isCreatureBusy?: (referenceId: string) => boolean;
    runCreatureStep: (payload: { referenceId: string; creature: CreatureWorkshop; step: 'clay' | 'claySheet' | 'face' | 'material' | 'combine'; materialId?: string }) => Promise<Partial<CreatureWorkshop>>;
    /** The image model of each creature step; throws when the clay model cannot run (#9 of the fork). */
    creatureStepModels?: () => { clay: string; photo: string; combine: string };
};

export type ProjectHubModelOption = { id: string; label: string; provider: string; goodFor?: string };

export type ProjectHubModelCatalog = {
    image: { current: string; options: ProjectHubModelOption[] };
    video: { current: string; options: ProjectHubModelOption[] };
    /** Frame for concept and storyboard renders (the Concept tab's aspect picker). */
    aspectRatio: { current: string; options: string[] };
};

export type ProductionPhase = 'library' | 'script' | 'director' | 'concept' | 'scene_wall' | 'storyboard' | 'filming' | 'review' | 'marketing';

export type ConceptEntityTab = 'characters' | 'environments' | 'props' | 'branding';

export type ConceptCharacterSubtab = 'base_ref' | 'overview';

export type ConceptEnvironmentSubtab = 'base_ref' | 'angles' | 'time_of_day';

export type ConceptPropSubtab = 'base_ref' | 'angles' | 'state';

export type ConceptBrandingSubtab = 'base_ref' | 'variations';

export type AspectRatioOption = '16:9' | '9:16' | '4:3' | '3:4' | '1:1' | '21:9' | '2.39:1' | '235:100' | '239:100';

export type CameraPreset = { id: string; label: string; prompt: string; image?: string };

export type LensPreset = { id: string; label: string; prompt: string; aspectRatioOverride?: AspectRatioOption; aspectRatioHint?: string; image?: string };

export type ReferenceSuggestion = { type: 'character' | 'environment' | 'product' | 'prop'; name: string; description: string };

export type MoodboardImage = { id: string; url: string };

export type MoodboardLinkDecision = 'pending' | 'approved' | 'rejected';

export type MoodboardLinkRollback =
| { kind: 'linked'; referenceBefore: ReferenceItem }
| { kind: 'created'; referenceId: string }
| { kind: 'none' };

export type MoodboardLinkReportEntry = {
    itemId: string;
    label: string;
    type: 'character' | 'environment' | 'product' | 'prop';
    confidence: number;
    action: 'linked' | 'created' | 'skipped';
    targetName?: string;
    reason: string;
    decision: MoodboardLinkDecision;
    rollback: MoodboardLinkRollback;
};

export type LibraryAsset = {
    id: string;
    name: string;
    url: string;
    projectName: string;
    detail?: string;
    source?: string;
};

export type LibraryTarget =
| { kind: 'reference'; id: string }
| { kind: 'shot'; shot: number };

export type RelightTarget =
| { kind: 'reference'; id: string }
| { kind: 'shot'; shot: number };

export type DirectorPersona = {
    id: string;
    label: string;
    summary: string;
    prompt: string;
};

export type DirectorSceneTargetMode = 'all' | 'range' | 'list';

export type ScriptSceneBlock = {
    sceneNumber: number;
    slugline: string;
    text: string;
};

/** What AI is doing with the prompt of a reference. Never saved. */
export type CharacterSheetTab = 'portrait' | 'angles' | 'sheet' | 'outfits' | 'ages' | 'profile' | 'creature';

/** AI filling the profile of a character from the script. */
export type ProfileWriting =
| { state: 'writing'; by: string; startedAt: number }
| { state: 'written'; count: number; /** What was filled, for Undo. */ texts: Record<string, string> }
| { state: 'failed'; message: string };

/** Many images at once (#237). It goes on with its window closed. */
export type ConceptBatch = {
    isOpen: boolean;
    step: 'prompts' | 'confirm';
    /** Reference → made or not, where the user said so. Without it: made when it has no image. */
    choice: Record<string, boolean>;
    /** Characters whose missing angles are made too. */
    angles: string[];
    /** Empty prompts are written and paid for without being read. Never on by itself, nor remembered. */
    writeEmpty: boolean;
    /** The references whose prompts were asked for together, to tell how it went and to undo it. */
    asked: string[];
    making: { index: number; total: number; name: string; isStopping: boolean } | null;
    result: { made: number; total: number; isStopped: boolean; failed: BatchFailure[] } | null;
};
export type BatchFailure = { id: string; name: string; message: string };

/** How the work of a batch tells its window where it is. */
export type BatchRun = {
    writeEmpty: boolean;
    isStopped: () => boolean;
    /** Still ticked: what is taken out before its turn is not paid. */
    isWanted: (id: string) => boolean;
    /** Its turn came and there was nothing to do. */
    skipped: (wasStarted?: boolean) => void;
    /** It starts with this one. */
    next: (id: string, name: string) => void;
    made: (id: string) => void;
    /** `isPaid`: the provider is still at it, so it is not asked for again by itself. */
    failed: (id: string, name: string, message: string, isPaid?: boolean) => void;
};

export type PromptWriting =
| { state: 'writing'; by: string; startedAt: number }
| { state: 'written'; by: string; prompt: string; before: { prompt: string; tags?: string[] } }
| { state: 'failed'; message: string };
