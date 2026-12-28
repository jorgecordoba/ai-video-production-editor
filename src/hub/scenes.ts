import type { ShotPrompt } from '../types';
import type { ShotFilter } from '../utils/sceneOverview';
import { screenOrder } from '../utils/shotOrder';
import { getDefaultSlugline } from '../data/sceneWallTypes';
import { groupByScene, shotMatches } from '../utils/sceneOverview';
import { replaceSceneText } from '../utils/scriptSync';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { app, setSceneWallState } from '../app/appState.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';
import { getDetectedScriptSceneCount, getScriptSceneBlocks } from './sceneScope.ts';
import {
    hub,
    setDeletingScene,
    setDirectorSceneListInput,
    setDirectorSceneTargetMode,
    setHubSceneNumber,
    setLastScene,
    setShotFilter,
    setShotSheetOpen,
    setStoryboardSceneView,
    setStoryboardTab,
} from './state.ts';
import { getFilteredPersonaShots } from './personas.ts';
import { SHOT_FILTERS } from './phases.ts';
import { getSyncByScene, getUnitsByScene } from './scriptSync.ts';
import { setError } from './status.ts';
import { handleDeleteShots } from './shotEdit.ts';
import { commitScriptRevision } from './script.ts';
import { getLatestShotsRef } from './runwayTasks.ts';

export const mergeAnchorRef: { current: number | null } = { current: null };

export const getPreviousShotMap = derived(() => {
    const { shotPrompts } = projectStore.get();
    const sorted = screenOrder(shotPrompts);
    const map = new Map<number, ShotPrompt | undefined>();
    let prev: ShotPrompt | undefined;
    sorted.forEach((shot) => {
        map.set(shot.shot, prev);
        prev = shot;
    });
    return map;
});

export const getSelectedSceneWallScene = derived(() => {
    const { sceneWallState } = app.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    if (!canUseSceneWall || !sceneWallEnabled || !sceneWallState?.scenes?.length) return null;
    const selected = sceneWallState.scenes.find((scene) => scene.id === sceneWallState.selectedSceneId);
    if (selected) return selected;
    return sceneWallState.scenes.find((scene) => !scene.parked) || sceneWallState.scenes[0] || null;
});

export const getStoryboardCoveredSceneNumbers = derived(() => {
    const { shotPrompts } = projectStore.get();
    const covered = new Set<number>();
    shotPrompts.forEach((shot) => {
        if (Number.isFinite(shot.sceneNumber)) covered.add(Number(shot.sceneNumber));
    });
    return covered;
});

export const getMissingStoryboardSceneNumbers = derived(() => {
    const detectedScriptSceneCount = getDetectedScriptSceneCount();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const storyboardCoveredSceneNumbers = getStoryboardCoveredSceneNumbers();
    if (detectedScriptSceneCount <= 0) return [] as number[];
    const allSceneNumbers = scriptSceneBlocks.length > 0
        ? scriptSceneBlocks.map((scene) => scene.sceneNumber)
        : Array.from({ length: detectedScriptSceneCount }, (_, index) => index + 1);
    return allSceneNumbers.filter((sceneNumber) => !storyboardCoveredSceneNumbers.has(sceneNumber));
});

export const getSelectedSceneNumber = derived(() => Number.isFinite(getSelectedSceneWallScene()?.sceneNumber)
        ? Number(getSelectedSceneWallScene()?.sceneNumber)
        : null);

export const getInferredSceneShotIndexByShotNumber = derived(() => {
    const { shotPrompts } = projectStore.get();
    const map = new Map<number, { sceneNumber: number; sceneShotNumber: number }>();
    const byScene = new Map<number, ShotPrompt[]>();

    shotPrompts.forEach((shot) => {
        if (!Number.isFinite(shot.sceneNumber)) return;
        const sceneNumber = Number(shot.sceneNumber);
        const list = byScene.get(sceneNumber) || [];
        list.push(shot);
        byScene.set(sceneNumber, list);
    });

    byScene.forEach((sceneShots, sceneNumber) => {
        const ordered = [...sceneShots].sort((a, b) => a.shot - b.shot);
        ordered.forEach((shot, index) => {
            const sceneShotNumber = Number.isFinite(shot.sceneShotNumber)
                ? Number(shot.sceneShotNumber)
                : index + 1;
            map.set(shot.shot, { sceneNumber, sceneShotNumber });
        });
    });

    return map;
});

export const formatShotLabel = (shot: {
    shot: number;
    sceneNumber?: number;
    sceneShotNumber?: number;
    shotLabel?: string;
}) => {
    const inferredSceneShotIndexByShotNumber = getInferredSceneShotIndexByShotNumber();
    if (shot.shotLabel && shot.shotLabel.trim()) return shot.shotLabel.trim();
    if (Number.isFinite(shot.sceneNumber) && Number.isFinite(shot.sceneShotNumber)) {
        return `${Number(shot.sceneNumber)}.${Number(shot.sceneShotNumber)}`;
    }
    const inferred = inferredSceneShotIndexByShotNumber.get(shot.shot);
    if (inferred) {
        return `${inferred.sceneNumber}.${inferred.sceneShotNumber}`;
    }
    return String(shot.shot);
};

/** Scenes for the chapter strip: Scene Wall cards when active, otherwise the script's scene headings, plus whatever the shots reference. */
export const getProjectScenes = derived(() => {
    const { sceneWallState } = app.get();
    const { storyBible, shotPrompts } = projectStore.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const scriptSceneBlocks = getScriptSceneBlocks();
    type SceneEntry = { sceneNumber: number; slugline: string; sceneId?: string; shotCount: number; frameCount: number; videoCount: number };
    const map = new Map<number, SceneEntry>();
    const add = (sceneNumber: number, slugline: string, sceneId?: string) => {
        if (!Number.isFinite(sceneNumber)) return;
        if (!map.has(sceneNumber)) map.set(sceneNumber, { sceneNumber, slugline, sceneId, shotCount: 0, frameCount: 0, videoCount: 0 });
    };
    const usingWall = Boolean(canUseSceneWall && sceneWallEnabled && sceneWallState?.scenes?.length);
    // A card of a scene that is gone or has another number now is not a scene of its own (Auto Sync off).
    const numberNow = new Map((storyBible.scriptScenes || []).map((record) => [record.id, record.number]));
    const wallCards = usingWall ? (sceneWallState?.scenes || []).filter((scene) => !scene.parked && (!scene.scriptSceneId || numberNow.get(scene.scriptSceneId) === scene.sceneNumber)) : [];
    // The script decides the scenes (#44); the Scene Wall adds the ones planned only there.
    scriptSceneBlocks.forEach((block) => add(block.sceneNumber, block.slugline, wallCards.find((card) => card.sceneNumber === block.sceneNumber)?.id));
    wallCards
        .filter((scene) => !scriptSceneBlocks.length || scene.slugline !== getDefaultSlugline(scene.sceneNumber))
        .forEach((scene) => add(scene.sceneNumber, scene.slugline || scene.sceneCode || `Scene ${scene.sceneNumber}`, scene.id));
    shotPrompts.forEach((shot) => {
        const sceneNumber = Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : undefined;
        if (!Number.isFinite(sceneNumber)) return;
        add(Number(sceneNumber), shot.sceneSlugline || `Scene ${sceneNumber}`);
        const entry = map.get(Number(sceneNumber))!;
        entry.shotCount += 1;
        if (shot.imageUrl) entry.frameCount += 1;
        if (shot.videoUrl) entry.videoCount += 1;
    });
    return Array.from(map.values()).sort((a, b) => a.sceneNumber - b.sceneNumber);
});

export const getSceneNavigationAvailable = derived(() => getProjectScenes().length > 1);

export const getUnassignedShotCount = derived(() => {
    const { shotPrompts } = projectStore.get();
    return shotPrompts.filter((shot) => !Number.isFinite(shot.sceneNumber)).length;
});

/** null = whole script. Storyboard, Filming, Director and "Generate from Script" all follow this. */
export const getEffectiveSceneNumber = derived<number | null>(() => {
    const { storyboardSceneView, hubSceneNumber } = hub.get();
    const sceneNavigationAvailable = getSceneNavigationAvailable();
    const projectScenes = getProjectScenes();
    const selectedSceneNumber = getSelectedSceneNumber();
    return !sceneNavigationAvailable || storyboardSceneView === 'all'
        ? null
        // A scene that is gone shows every shot, not an empty page.
        : (hubSceneNumber !== null && projectScenes.some((scene) => scene.sceneNumber === hubSceneNumber) ? hubSceneNumber : selectedSceneNumber ?? null);
});

export const selectScene = (sceneNumber: number | null, keepSheet = false) => {
    const { storyBible } = projectStore.get();
    const { sceneWallState } = app.get();
    const projectScenes = getProjectScenes();
    const scriptSceneBlocks = getScriptSceneBlocks();
    if (sceneNumber === null) {
        setStoryboardSceneView('all');
        setHubSceneNumber(null);
        setDirectorSceneTargetMode('all');
        return;
    }
    setHubSceneNumber(sceneNumber);
    setLastScene({ number: sceneNumber, id: storyBible.scriptScenes?.find((record) => record.number === sceneNumber)?.id });
    if (!keepSheet) setShotSheetOpen(false);
    setStoryboardSceneView('selected');
    const wallSceneId = projectScenes.find((scene) => scene.sceneNumber === sceneNumber)?.sceneId;
    if (wallSceneId && setSceneWallState && sceneWallState && sceneWallState.selectedSceneId !== wallSceneId) {
        setSceneWallState({ ...sceneWallState, selectedSceneId: wallSceneId, updatedAt: new Date().toISOString() });
    }
    if (scriptSceneBlocks.some((block) => block.sceneNumber === sceneNumber)) {
        setDirectorSceneTargetMode('list');
        setDirectorSceneListInput(String(sceneNumber));
    }
};

export const filterShotsToScene = (shots: ShotPrompt[]) => {
    const effectiveSceneNumber = getEffectiveSceneNumber();
    if (effectiveSceneNumber === null) return shots;
    return shots.filter((shot) => Number.isFinite(shot.sceneNumber) && Number(shot.sceneNumber) === effectiveSceneNumber);
};

export const getStoryboardSceneFilteringAvailable = derived(() => getSceneNavigationAvailable());

export const getStoryboardVisibleShots = derived(() => {
    const filteredPersonaShots = getFilteredPersonaShots();
    return filterShotsToScene(filteredPersonaShots);
});

export const getShotFilterCounts = derived(() => {
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const unitsByScene = getUnitsByScene();
    return Object.fromEntries(SHOT_FILTERS.map(([id]) => [id, storyboardVisibleShots.filter((shot) => shotMatches(shot, id, unitsByScene.get(Number(shot.sceneNumber)))).length])) as Record<ShotFilter, number>;
});

/** What the grid shows; the buttons of the scene still work on all its shots. */
export const getStoryboardGridShots = derived(() => {
    const { shotFilter } = hub.get();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const unitsByScene = getUnitsByScene();
    return (shotFilter === 'all' ? storyboardVisibleShots : storyboardVisibleShots.filter((shot) => shotMatches(shot, shotFilter, unitsByScene.get(Number(shot.sceneNumber)))));
});

/** In the order they are read: by scene when every scene shows. */
export const getStoryboardGridOrder = derived(() => {
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const projectScenes = getProjectScenes();
    const storyboardGridShots = getStoryboardGridShots();
    return (effectiveSceneNumber === null && projectScenes.length > 1 ? groupByScene(storyboardGridShots).flatMap((group) => group.shots) : storyboardGridShots);
});

export const getOrderedShots = derived(() => {
    const { shotPrompts } = projectStore.get();
    return screenOrder(shotPrompts);
});

/** The board shows the same shots and progress as the list. */
export const getSceneProgress = derived(() => {
    const projectScenes = getProjectScenes();
    const syncByScene = getSyncByScene();
    const orderedShots = getOrderedShots();
    return new Map(projectScenes.map((scene) => [scene.sceneNumber, { shots: scene.shotCount, frames: scene.frameCount, videos: scene.videoCount, outOfSync: syncByScene.has(scene.sceneNumber), imageUrl: orderedShots.find((shot) => Number(shot.sceneNumber) === scene.sceneNumber && shot.imageUrl)?.imageUrl }]));
});

export const openSceneShots = (sceneNumber: number | null) => { setShotFilter('all'); selectScene(sceneNumber); setStoryboardTab('shots'); };

export const handleDeleteScene = (sceneNumber: number, withScript: boolean, shownText?: string) => {
    const { storyBible } = projectStore.get();
    const { hubSceneNumber } = hub.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const latestShotsRef = getLatestShotsRef();
    const block = scriptSceneBlocks.find((entry) => entry.sceneNumber === sceneNumber);
    const nextScript = withScript && block && block.text === shownText ? replaceSceneText(storyBible.script, sceneNumber, block.text, '') : null;
    if (withScript && nextScript === null) { setDeletingScene(null); setError('The script changed meanwhile; nothing was deleted.'); return; }
    const shots = latestShotsRef.current.filter((shot) => Number.isFinite(shot.sceneNumber) && Number(shot.sceneNumber) === sceneNumber);
    setDeletingScene(null);
    if (shots.length && !handleDeleteShots(shots, 'scene-removed', true)) return;
    if (nextScript === null) return;
    commitScriptRevision(storyBible.script, nextScript, { summary: [`Scene ${sceneNumber} deleted: ${block!.slugline}`] });
    if (hubSceneNumber === sceneNumber) { selectScene(null); setLastScene(undefined); }
};

export const getFilmingVisibleShots = derived(() => getStoryboardVisibleShots());

export const getFocusedFilmingShot = derived(() => {
    const { filmingFocusShot } = hub.get();
    const filmingVisibleShots = getFilmingVisibleShots();
    return filmingVisibleShots.find((entry) => entry.shot === filmingFocusShot) || filmingVisibleShots[0] || null;
});

export const getFocusedStoryboardShot = derived(() => {
    const { storyboardFocusShot } = hub.get();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    return storyboardVisibleShots.find((entry) => entry.shot === storyboardFocusShot) || storyboardVisibleShots[0] || null;
});

export const getStoryboardSceneHasNoLinkedShots = derived(() => {
    const { storyboardSceneView } = hub.get();
    const storyboardSceneFilteringAvailable = getStoryboardSceneFilteringAvailable();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    return storyboardSceneFilteringAvailable
        && storyboardSceneView === 'selected'
        && storyboardVisibleShots.length === 0;
});
