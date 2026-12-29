import { listOf } from '../utils/savedLists';
import type { ProductionPhase } from './types.ts';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { getMoodboardCount } from './moodboard.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';
import { hub, setActivePhase } from './state.ts';
import { openSettings } from './appLinks.ts';
import { getActiveToolParent, getOptionalPhases, getStepsInOrder } from './phase.ts';

export const getQuickstartStatus = derived(() => {
    const { shotPrompts, references, storyBible } = projectStore.get();
    const { apiKeyReady } = app.get();
    // The step says Concept, so what is there counts too, not only the moodboard (#201).
    const referenceImages = getMoodboardCount() + references.filter((ref) => Boolean(ref.imageUrl)).length;
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const shotCount = shotPrompts.length;
    const generatedShotImages = shotPrompts.filter((shot) => Boolean(shot.imageUrl)).length;
    const renderedVideos = shotPrompts.filter((shot) => Boolean(shot.videoUrl)).length;
    const hasApi = apiKeyReady;
    const hasReferences = referenceImages > 0;
    // Who made shots without a script is not sent back to write one.
    const hasScript = Boolean(storyBible.script?.trim()) || shotCount > 0;
    const hasFirstShots = shotCount >= 3 || generatedShotImages >= 1;
    const hasFirstRender = renderedVideos >= 1;
    const hasSceneWall = !canUseSceneWall || sceneWallEnabled;
    const checklist = [hasApi, hasScript, hasReferences, hasFirstShots, hasFirstRender];
    const totalCount = checklist.length;
    return {
        hasApi,
        hasScript,
        hasReferences,
        referenceImages,
        hasFirstShots,
        hasFirstRender,
        hasSceneWall,
        shotCount,
        generatedShotImages,
        renderedVideos,
        completedCount: checklist.filter(Boolean).length,
        totalCount,
    };
});

export const getSceneWallCharacterRefs = derived(() => {
    const { references } = projectStore.get();
    return references.filter((ref) => ref.type === 'character');
});

export const getSceneWallCharactersWithBaseImage = derived(() => {
    const sceneWallCharacterRefs = getSceneWallCharacterRefs();
    return sceneWallCharacterRefs.filter((ref) => Boolean(ref.imageUrl)).length;
});

export const getSceneWallCharactersWithOutfits = derived(() => {
    const sceneWallCharacterRefs = getSceneWallCharacterRefs();
    return sceneWallCharacterRefs.filter((ref) => (ref.outfits || []).length > 0).length;
});

export const getHasWorldbuildingContent = derived(() => (() => {
    const value = projectStore.get().storyBible.worldbuilding as unknown;
    if (!value || typeof value !== 'object') return false;
    return Object.values(value as Record<string, unknown>).some((entry) => {
        if (typeof entry === 'string') return entry.trim().length > 0;
        if (Array.isArray(entry)) return entry.length > 0;
        if (entry && typeof entry === 'object') return Object.keys(entry as object).length > 0;
        return false;
    });
})());

/** Content-based, not positional: a step is done when it produced something. */
export const getPhaseDone = derived<Partial<Record<ProductionPhase, boolean>>>(() => {
    const { storyBible, references, shotPrompts } = projectStore.get();
    const { reviewFeedback } = hub.get();
    const hasWorldbuildingContent = getHasWorldbuildingContent();
    return {
        script: Boolean(storyBible.script?.trim()),
        worldbuilding: hasWorldbuildingContent,
        concept: references.some((ref) => Boolean(ref.imageUrl)),
        storyboard: shotPrompts.some((shot) => Boolean(shot.imageUrl)),
        filming: shotPrompts.some((shot) => Boolean(shot.videoUrl)),
        review: Boolean(reviewFeedback),
        marketing: listOf(storyBible.extraAssets?.assets).some((asset) => Boolean(asset?.imageUrl)),
    };
});

export const getProgressPercent = derived(() => getQuickstartStatus().totalCount > 0
        ? Math.round((getQuickstartStatus().completedCount / getQuickstartStatus().totalCount) * 100)
        : 0);

export const getReadinessItems = derived<Array<{
        id: string;
        label: string;
        detail: string;
        complete: boolean;
        phase?: ProductionPhase;
        actionLabel?: string;
        onAction?: () => void;
    }>>(() => {
    const quickstartStatus = getQuickstartStatus();
    return [
        {
            id: 'api',
            label: 'Keys connected',
            detail: quickstartStatus.hasApi ? 'Generation providers are ready.' : 'Add at least one provider key before generating assets.',
            complete: quickstartStatus.hasApi,
            actionLabel: 'Open Settings',
            onAction: () => openSettings?.(),
        },
        {
            id: 'script',
            label: 'Story written',
            detail: quickstartStatus.hasScript ? 'The story base is there.' : 'Write or import the script, or let the AI Writer start it.',
            complete: quickstartStatus.hasScript,
            phase: 'script',
            actionLabel: 'Open Script',
            onAction: () => setActivePhase('script'),
        },
        {
            id: 'references',
            label: 'References in place',
            detail: quickstartStatus.hasReferences ? `${quickstartStatus.referenceImages} reference image(s) available.` : 'Collect the first look references in Concept.',
            complete: quickstartStatus.hasReferences,
            phase: 'concept',
            actionLabel: 'Add References',
            onAction: () => setActivePhase('concept'),
        },
        {
            id: 'shots',
            label: 'First shots built',
            detail: quickstartStatus.hasFirstShots
                ? `${quickstartStatus.shotCount} shots ready, ${quickstartStatus.generatedShotImages} with frames.`
                : 'Create storyboard frames before moving into filming.',
            complete: quickstartStatus.hasFirstShots,
            phase: 'storyboard',
            actionLabel: 'Open Storyboard',
            onAction: () => setActivePhase('storyboard'),
        },
        {
            id: 'render',
            label: 'First render done',
            detail: quickstartStatus.hasFirstRender ? `${quickstartStatus.renderedVideos} rendered video shot(s).` : 'Render one shot to prove the look and motion.',
            complete: quickstartStatus.hasFirstRender,
            phase: 'filming',
            actionLabel: 'Open Filming',
            onAction: () => setActivePhase('filming'),
        },
    ];
});

export const getNextReadinessItem = derived(() => getReadinessItems().find((item) => !item.complete));

/** "More steps" is open when the user opened it, or by itself when one of them already has something. */
export const getMoreStepsOpen = derived(() => {
    const { moreStepsOpen } = hub.get();
    const phaseDone = getPhaseDone();
    return moreStepsOpen ?? getOptionalPhases().some((phase) => phaseDone[phase.id]);
});

/** The place of the open step in getStepsInOrder. */
export const getCurrentPhaseIndex = derived(() => {
    const { activePhase } = hub.get();
    const phases = getStepsInOrder();
    const activeToolParent = getActiveToolParent();
    return Math.max(0, phases.findIndex((phase) => phase.id === (activeToolParent || activePhase)));
});

export const getNextPhase = derived(() => {
    const phases = getStepsInOrder();
    const currentPhaseIndex = getCurrentPhaseIndex();
    return phases[currentPhaseIndex + 1] || null;
});
