import type { ProductionPhase } from './types.ts';
import { derived } from '../state/store.ts';
import { ALL_PHASES, ESSENTIAL_PHASES, getPhaseMeta } from './phases.ts';
import { getSceneWallFeatureAvailable } from '../app/access.ts';
import { app } from '../app/appState.ts';
import { projectStore } from '../project/session.ts';
import { hub } from './state.ts';

export const getPhaseCatalog = derived(() => {
    const canUseSceneWall = getSceneWallFeatureAvailable();
    return ALL_PHASES.filter((phase) => phase.id !== 'scene_wall' || canUseSceneWall);
});

export const getPhaseLabel = (phase: ProductionPhase) => {
    const phaseCatalog = getPhaseCatalog();
    return phaseCatalog.find((entry) => entry.id === phase)?.label || phase;
};

export const getAllowedPhaseIds = derived(() => {
    const phaseCatalog = getPhaseCatalog();
    return phaseCatalog.map((phase) => phase.id);
});

export const getCanUseSceneBoard = derived(() => {
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const allowedPhaseIds = getAllowedPhaseIds();
    return canUseSceneWall && allowedPhaseIds.includes('scene_wall');
});

// The breakdown just created cast, sets and props, so land on Concept; World stays one click away and optional.
export const getPostScriptPhase = derived<ProductionPhase>(() => {
    const allowedPhaseIds = getAllowedPhaseIds();
    if (allowedPhaseIds.includes('concept')) return 'concept';
    if (allowedPhaseIds.includes('worldbuilding')) return 'worldbuilding';
    if (allowedPhaseIds.includes('storyboard')) return 'storyboard';
    return allowedPhaseIds[0] || 'script';
});

export const getBackFromWorldbuildingPhase = derived<ProductionPhase>(() => {
    const allowedPhaseIds = getAllowedPhaseIds();
    if (allowedPhaseIds.includes('script')) return 'script';
    if (allowedPhaseIds.includes('library')) return 'library';
    return allowedPhaseIds[0] || 'script';
});

export const getNextFromWorldbuildingPhase = derived<ProductionPhase>(() => {
    const allowedPhaseIds = getAllowedPhaseIds();
    if (allowedPhaseIds.includes('concept')) return 'concept';
    if (allowedPhaseIds.includes('storyboard')) return 'storyboard';
    return allowedPhaseIds[0] || 'script';
});

export const getConceptLandingPhase = derived<ProductionPhase>(() => {
    const allowedPhaseIds = getAllowedPhaseIds();
    const nextFromWorldbuildingPhase = getNextFromWorldbuildingPhase();
    return allowedPhaseIds.includes('concept')
        ? 'concept'
        : nextFromWorldbuildingPhase;
});

export const getInitialPhaseValue = derived<ProductionPhase>(() => {
    const allowedPhaseIds = getAllowedPhaseIds();
    if (allowedPhaseIds.includes('script')) return 'script';
    return allowedPhaseIds[0] || 'script';
});

export const getUiPrefsScope = derived(() => {
    const { projectPath } = app.get();
    const { storyBible } = projectStore.get();
    return (projectPath || storyBible.title || 'default').trim().toLowerCase();
});

export const lastAppliedRequestedPhaseRef: { current: ProductionPhase | null } = { current: null };

/** The step shown last, to know when the Storyboard is opened. */
export const openedPhaseRef: { current: ProductionPhase | null } = { current: null };

export const getActiveShotActivity = derived<number | null>(() => {
    const { activeAngleShotId, activeKlingPanelShotId, activeInpaintShotId, activeRelight } = hub.get();
    if (typeof activeAngleShotId === 'number') return activeAngleShotId;
    if (typeof activeKlingPanelShotId === 'number') return activeKlingPanelShotId;
    if (typeof activeInpaintShotId === 'number') return activeInpaintShotId;
    if (activeRelight?.target.kind === 'shot') return activeRelight.target.shot;
    return null;
});

const getAllSteps = derived(() => {
    const phaseCatalog = getPhaseCatalog();
    const allowedPhaseIds = getAllowedPhaseIds();
    return phaseCatalog.filter((phase) => allowedPhaseIds.includes(phase.id) && phase.kind === 'step');
});

/** The numbered steps: all of them in Pro, the ones every film needs in Simple. */
export const getPhases = derived(() => (app.get().uiMode === 'pro' ? getAllSteps() : getAllSteps().filter((phase) => ESSENTIAL_PHASES.has(phase.id))));

/** What Simple keeps under "More steps". Empty in Pro. */
export const getOptionalPhases = derived(() => {
    const numbered = getPhases();
    return getAllSteps().filter((phase) => !numbered.includes(phase));
});

/** The way through the project: the numbered steps, and the optional one that is open. */
export const getStepsInOrder = derived(() => {
    const { activePhase } = hub.get();
    const numbered = getPhases();
    return getAllSteps().filter((phase) => numbered.includes(phase) || phase.id === activePhase);
});

export const getActivePhaseMeta = derived(() => getPhaseMeta(hub.get().activePhase));

export const getIsToolPhase = derived(() => getActivePhaseMeta()?.kind === 'tool');

export const getActiveToolParent = derived<ProductionPhase | null>(() => {
    const isToolPhase = getIsToolPhase();
    const activePhaseMeta = getActivePhaseMeta();
    const allowedPhaseIds = getAllowedPhaseIds();
    const phases = getPhases();
    return isToolPhase
        ? (activePhaseMeta?.parent && allowedPhaseIds.includes(activePhaseMeta.parent) ? activePhaseMeta.parent : (phases[0]?.id ?? null))
        : null;
});

export const getActivePhaseLabel = derived(() => getPhaseLabel(hub.get().activePhase));
