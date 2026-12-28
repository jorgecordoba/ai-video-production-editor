import type { ProductionPhase } from './types.ts';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { getMoodboardCount } from './moodboard.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';
import { hub, setActivePhase } from './state.ts';
import { openSettings } from './appLinks.ts';
import { getActiveToolParent, getPhases } from './phase.ts';

export const getQuickstartStatus = derived(() => {
    const { shotPrompts } = projectStore.get();
    const { apiKeyReady } = app.get();
    const moodboardCount = getMoodboardCount();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const shotCount = shotPrompts.length;
    const generatedShotImages = shotPrompts.filter((shot) => Boolean(shot.imageUrl)).length;
    const renderedVideos = shotPrompts.filter((shot) => Boolean(shot.videoUrl)).length;
    const hasApi = apiKeyReady;
    const hasMoodboard = moodboardCount > 0;
    const hasFirstShots = shotCount >= 3 || generatedShotImages >= 1;
    const hasFirstRender = renderedVideos >= 1;
    const hasSceneWall = !canUseSceneWall || sceneWallEnabled;
    const checklist = [hasApi, hasMoodboard, hasFirstShots, hasFirstRender];
    const totalCount = checklist.length;
    return {
        hasApi,
        hasMoodboard,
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
        marketing: (storyBible.extraAssets?.assets || []).some((asset) => Boolean(asset.imageUrl)),
    };
});

export const getProjectLabel = derived(() => {
    const { storyBible } = projectStore.get();
    const { projectPath } = app.get();
    return (storyBible.title || projectPath?.split(/[\\/]/).pop() || 'Untitled Project').trim();
});

export const getProgressPercent = derived(() => getQuickstartStatus().totalCount > 0
        ? Math.round((getQuickstartStatus().completedCount / getQuickstartStatus().totalCount) * 100)
        : 0);

export const getReadinessItems = derived<Array<{
        id: string;
        label: string;
        detail: string;
        complete: boolean;
        actionLabel?: string;
        onAction?: () => void;
    }>>(() => {
    const quickstartStatus = getQuickstartStatus();
    const moodboardCount = getMoodboardCount();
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
            id: 'references',
            label: 'References in place',
            detail: quickstartStatus.hasMoodboard ? `${moodboardCount} reference image(s) available.` : 'Collect the first look references in Concept.',
            complete: quickstartStatus.hasMoodboard,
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
            actionLabel: 'Open Storyboard',
            onAction: () => setActivePhase('storyboard'),
        },
        {
            id: 'render',
            label: 'First render done',
            detail: quickstartStatus.hasFirstRender ? `${quickstartStatus.renderedVideos} rendered video shot(s).` : 'Render one shot to prove the look and motion.',
            complete: quickstartStatus.hasFirstRender,
            actionLabel: 'Open Filming',
            onAction: () => setActivePhase('filming'),
        },
    ];
});

export const getNextReadinessItem = derived(() => getReadinessItems().find((item) => !item.complete));

export const getCurrentPhaseIndex = derived(() => {
    const { activePhase } = hub.get();
    const phases = getPhases();
    const activeToolParent = getActiveToolParent();
    return Math.max(0, phases.findIndex((phase) => phase.id === (activeToolParent || activePhase)));
});

export const getNextPhase = derived(() => {
    const phases = getPhases();
    const currentPhaseIndex = getCurrentPhaseIndex();
    return phases[currentPhaseIndex + 1] || null;
});
