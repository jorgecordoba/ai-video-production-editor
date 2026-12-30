import type { ShotPrompt } from '../types';
import { encodeInsertPosition, insertPositionGroups, insertShotAt, parseInsertPosition } from '../utils/shotEditing';
import { nextInScreenOrder, previousInScreenOrder, screenOrder } from '../utils/shotOrder';
import { generateExtraShotPrompt } from '../services/geminiService';
import { withPassages } from '../utils/scriptPassages';
import { derived } from '../state/store.ts';
import { formatShotLabel, getEffectiveSceneNumber, getFocusedStoryboardShot, getSelectedSceneNumber } from './scenes.ts';
import { getHighestShotNumber, projectStore } from '../project/session.ts';
import {
    hub,
    setActiveInpaintShotId,
    setExtraShotIdea,
    setExtraShotPosition,
    setExtraShotSuggestions,
    setIsGeneratingExtraShot,
    setIsLoading,
    setShotSheetOpen,
    setStoryboardFocusShot,
} from './state.ts';
import { openSetting } from './setting.ts';
import { handleError, messagesOfProject, setError } from './status.ts';
import { alignShotToConcept, buildContextReferencesFromConcept } from './conceptMatch.ts';
import { getStylePrompt } from './personas.ts';
import { getScriptSceneBlocks } from './sceneScope.ts';
import { getSessionWriters, keepToProject } from '../project/lifecycle/sessionWriters.ts';
import { getLatestShotsRef } from './runwayTasks.ts';

// "Add Extra Shot" positions: the scene tab's shots only (all scenes under "All"), each scene
// with a "start" option so a shot can go first. Default: after the focused shot, else last.
export const getExtraShotPositionGroups = derived(() => {
    const { shotPrompts } = projectStore.get();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    return insertPositionGroups(shotPrompts, effectiveSceneNumber, formatShotLabel);
});

export const getEffectiveExtraShotPosition = derived(() => {
    const { extraShotPosition } = hub.get();
    const extraShotPositionGroups = getExtraShotPositionGroups();
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const values = extraShotPositionGroups.flatMap((group) => group.options.map((option) => option.value));
    if (values.includes(extraShotPosition)) return extraShotPosition;
    const focused = focusedStoryboardShot ? encodeInsertPosition({ kind: 'after', shot: focusedStoryboardShot.shot }) : '';
    return values.includes(focused) ? focused : (values.at(-1) ?? '');
});

export const handleGenerateExtraShot = async () => {
    const { only, setError, setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { storyBible, shotPrompts, references } = projectStore.get();
    const { extraShotIdea, isGeneratingExtraShot, referenceAspectRatio, cameraPresetId, lensPresetId } = hub.get();
    const effectiveExtraShotPosition = getEffectiveExtraShotPosition();
    const selectedSceneNumber = getSelectedSceneNumber();
    const stylePrompt = getStylePrompt();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const getScriptScenes = getSessionWriters().getScriptScenes;
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    if (!storyBible.script) {
        setError("No script available for context.");
        return;
    }
    const idea = extraShotIdea.trim();
    if (!idea) {
        setError("Add a short idea or shot type first.");
        return;
    }
    if (isGeneratingExtraShot) return;

    // Screen order, not shot numbers: numbers are stable ids and need not be contiguous.
    const position = parseInsertPosition(effectiveExtraShotPosition)
        ?? { kind: 'after' as const, shot: screenOrder(shotPrompts).at(-1)?.shot ?? 0 };
    let afterShot: ShotPrompt | null | undefined;
    let beforeShot: ShotPrompt | null | undefined;
    let inferredSceneNumber: number | undefined;
    if (position.kind === 'start') {
        beforeShot = screenOrder(shotPrompts).find((entry) => Number(entry.sceneNumber) === position.scene) ?? null;
        afterShot = beforeShot ? previousInScreenOrder(shotPrompts, beforeShot.shot) : null;
        inferredSceneNumber = position.scene;
    } else {
        afterShot = shotPrompts.find(s => s.shot === position.shot) || screenOrder(shotPrompts).at(-1);
        beforeShot = afterShot ? nextInScreenOrder(shotPrompts, afterShot.shot) : null;
        inferredSceneNumber = Number.isFinite(afterShot?.sceneNumber)
            ? Number(afterShot?.sceneNumber)
            : (Number.isFinite(selectedSceneNumber) ? Number(selectedSceneNumber) : undefined);
    }

    const sceneIdAtStart = storyBible.scriptScenes?.find((record) => record.number === inferredSceneNumber)?.id;
    only(setIsGeneratingExtraShot)(true);
    setIsLoading("Generating extra shot...");
    const setting = openSetting('extra');
    try {
        const result = await inProject(generateExtraShotPrompt({
            script: storyBible.script,
            productionGuidelines: storyBible.productionGuidelines,
            stylePrompt,
            aspectRatio: referenceAspectRatio,
            idea,
            setting: setting.block,
            scene: scriptSceneBlocks.find((block) => block.sceneNumber === inferredSceneNumber),
            afterShot: afterShot ? { shot: afterShot.shot, description: afterShot.description, prompt: afterShot.prompt } : undefined,
            beforeShot: beforeShot ? { shot: beforeShot.shot, description: beforeShot.description, prompt: beforeShot.prompt } : undefined,
        }));
        setting.done();

        const newShot: ShotPrompt = {
            shot: 0,
            sceneNumber: inferredSceneNumber,
            description: result.shot.description,
            prompt: result.shot.prompt,
            characters: result.shot.characters || [],
            environment: result.shot.environment ?? null,
            products: result.shot.products || [],
            cameraPresetId,
            lensPresetId,
            cameraYaw: 0,
            cameraPitch: 0,
            angleKeepEverything: true,
            isAngleGenerating: false,
            cameraMovementPreset: 'none',
            contextReferences: [],
            motionPrompt: '',
            motionPromptIsGenerating: false,
            motionReferenceUrl: undefined,
            motionControlMode: 'std',
            motionControlOrientation: 'image',
            motionControlKeepSound: false,
            openPoseSourceUrl: undefined,
            openPoseReferenceUrl: undefined,
            openPoseIsGenerating: false,
            voiceoverText: '',
            voiceCharacterId: undefined,
            voiceChangerEnabled: true,
            voiceoverUrl: undefined,
            voiceoverIsGenerating: false,
        };
        const alignedShot = alignShotToConcept(result.shot.scriptPassages ? withPassages(newShot, result.shot.scriptPassages, references) : newShot, references);
        const finalShot = {
            ...alignedShot,
            contextReferences: buildContextReferencesFromConcept(alignedShot, references),
        };

        // The new shot gets the next number never used in this project, so the number we focus is
        // final; nobody else is renumbered (their numbers are referenced by saved frames,
        // reviews, Scene Wall links and Kling slots).
        // Its scene may have another number by now (#44).
        const sceneNow = (getScriptScenes?.() ?? []).find((record) => record.id === sceneIdAtStart)?.number;
        if (position.kind === 'start' && sceneIdAtStart && sceneNow == null) {
            setError('The scene of this extra shot is no longer in the script, so it was not added. Your idea is still in the box.');
            return;
        }
        const target = position.kind === 'start' ? { ...position, scene: sceneNow ?? position.scene } : { kind: 'after' as const, shot: afterShot?.shot ?? position.shot };
        // The list as it is now, not when the request started: shots deleted or edited while the
        // model answered must not come back or be lost (review 4, #7).
        const inserted = insertShotAt(latestShotsRef.current, finalShot, target, getHighestShotNumber?.() ?? 0);

        setShotPrompts(inserted.shots);
        setActiveInpaintShotId(null);
        setExtraShotIdea('');
        if (result.references?.length) {
            setExtraShotSuggestions(result.references);
        } else {
            setExtraShotSuggestions([]);
        }

        setExtraShotPosition(encodeInsertPosition({ kind: 'after', shot: inserted.shotNumber }));
        setStoryboardFocusShot(inserted.shotNumber);
        setShotSheetOpen(true);
    } catch (e) {
        handleError(e);
    } finally {
        only(setIsGeneratingExtraShot)(false);
        setIsLoading(false);
    }
};
