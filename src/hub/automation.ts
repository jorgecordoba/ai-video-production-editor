import type { ShotContinuityReview, ShotVideoReview, ShotVideoTakeComparison } from '../types';
import type { AspectRatioOption, ProjectHubStudioAutomationBindings } from './types.ts';
import type { FilmingVideoModel, OutfitImageModel, ReferenceImageModel } from './models.ts';
import { assertNotRemoved, stillOffered } from '../utils/removedModels';
import './projectChange.ts';
import { projectStore } from '../project/session.ts';
import { setError } from './status.ts';
import {
    angleModelLabel,
    ASPECT_RATIO_VALUES,
    FILMING_VIDEO_MODEL_OPTIONS,
    OUTFIT_MODEL_OPTIONS,
    outfitModelLabel,
    REFERENCE_MODEL_LABELS,
    REFERENCE_MODEL_OPTIONS,
} from './models.ts';
import { hub, setReferenceAspectRatio, setReferenceImageModel, setUseStoryboardContinuityAutoRefine, setVideoModel } from './state.ts';
import { rememberStart } from '../state/store.ts';
import { handleGenerateShotImage } from './shotImage.ts';
import { handleGenerateShotVideo } from './filmShot.ts';
import { generateReferenceAngleForYaw, reviewShotFrameVisually } from './continuity.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { reviewShotVideoTakes } from './takeReviews.ts';
import { creatureStepModels, renderCharacterSheet, runCreatureStep } from './characterSheets.ts';
import { buildShotVideoPromptContext } from './prompts/shotPromptText.ts';
import { isImageBeingMade } from './paidWork.ts';
import { projectSwitched, runPaidImagesForAgent } from './paidImages.ts';
import {
    collectOutfitReferenceUrls,
    generateOutfitImage,
    handleGenerateCharacterOutfits,
    outfitPromptFor,
    resolveOutfitModel,
    setOutfitImageModel,
    setOutfitImage,
} from './outfits.ts';
import { updateCharacterOutfit } from './references.ts';
import { regenerateReferenceImage } from './referenceRender.ts';
import { app } from '../app/appState.ts';
import { settingNote } from './setting.ts';
import { runImproveProjectScript, runWriteProjectScript } from './script.ts';
import { runGenerateProjectConcepts } from './concepts.ts';
import { generateAndStoreReferenceAngles, resolveAngleModel } from './angles.ts';
import { handleApplyDirectorToStoryboard, handleRunDirector } from './director.ts';
import { handleGenerateAllShotImages } from './storyboard.ts';
import { handleGenerateAllVideos } from './filmBatch.ts';

export const findEnvironmentTargets = (environmentName?: string) => {
    const { references } = projectStore.get();
    const environments = references.filter((ref) => ref.type === 'environment' && ref.imageUrl);
    const query = environmentName?.trim().toLowerCase();
    const targets = query
        ? environments.filter((ref) => (ref.name || '').toLowerCase().includes(query))
        : environments;
    if (targets.length === 0) {
        const available = environments.map((ref) => ref.name).filter(Boolean).join(', ');
        throw new Error(query
            ? `No environment with a base image matches "${environmentName}". Available: ${available || 'none'}.`
            : 'No environment has a base image yet. Generate the environment concepts first.');
    }
    return targets;
};

export const toOption = (option: { id: string; label: string; provider: string; goodFor?: string }) => ({ id: option.id, label: option.label, provider: option.provider, goodFor: option.goodFor });

export const getModelsTool: ProjectHubStudioAutomationBindings['getModels'] = () => {
    const { referenceImageModel, videoModel, referenceAspectRatio } = hub.get();
    return {
        image: { current: referenceImageModel, options: stillOffered(REFERENCE_MODEL_OPTIONS).map(toOption) },
        video: { current: videoModel, options: stillOffered(FILMING_VIDEO_MODEL_OPTIONS).map(toOption) },
        aspectRatio: { current: referenceAspectRatio, options: ASPECT_RATIO_VALUES },
    };
};

export const setModelsTool: ProjectHubStudioAutomationBindings['setModels'] = ({ imageModel, videoModel: nextVideoModel, aspectRatio }) => {
    const { referenceImageModel, videoModel } = hub.get();
    if (aspectRatio !== undefined) {
        if (aspectRatio !== '239:100' && !ASPECT_RATIO_VALUES.includes(aspectRatio as AspectRatioOption)) throw new Error(`Unknown aspect ratio: ${aspectRatio}. Use one of ${ASPECT_RATIO_VALUES.join(', ')}.`);
        setReferenceAspectRatio(aspectRatio as AspectRatioOption);
    }
    if (imageModel !== undefined) {
        if (!REFERENCE_MODEL_OPTIONS.some((option) => option.id === imageModel)) throw new Error(`Unknown image model: ${imageModel}. Use project_list_models.`);
        assertNotRemoved(imageModel);
        setReferenceImageModel(imageModel as ReferenceImageModel);
    }
    if (nextVideoModel !== undefined) {
        if (!FILMING_VIDEO_MODEL_OPTIONS.some((option) => option.id === nextVideoModel)) throw new Error(`Unknown video model: ${nextVideoModel}. Use project_list_models.`);
        assertNotRemoved(nextVideoModel);
        setVideoModel(nextVideoModel as FilmingVideoModel);
    }
    return {
        imageModel: imageModel ?? referenceImageModel,
        videoModel: nextVideoModel ?? videoModel,
        aspectRatio: hub.now().referenceAspectRatio,
    };
};

export const generateShotImageTool: ProjectHubStudioAutomationBindings['generateShotImage'] = async ({ shot }) => {
    const { referenceImageModel } = hub.get();
    const asStarted = rememberStart();
    // Its own outcome: the error on the screen can be of another image.
    const outcome = await asStarted(() => handleGenerateShotImage(shot));
    if (outcome.status !== 'generated') throw new Error(outcome.status === 'failed' ? outcome.error : 'Another project was opened; the image was not added.');
    return { detail: `Shot ${shot} rendered with ${REFERENCE_MODEL_LABELS[referenceImageModel] || referenceImageModel}.` };
};

export const generateShotVideoTool: ProjectHubStudioAutomationBindings['generateShotVideo'] = async ({ shot }) => {
    const { videoModel } = hub.get();
    const asStarted = rememberStart();
    const filmed = await asStarted(() => handleGenerateShotVideo(shot)); // It throws what goes wrong.
    if (!filmed) throw new Error(`Shot ${shot} was not filmed: it needs a storyboard or start frame for this model.`);
    return { detail: `Shot ${shot} filmed with ${FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label || videoModel}.` };
};

export const reviewContinuityTool: ProjectHubStudioAutomationBindings['reviewContinuity'] = async ({ shots }) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const asStarted = rememberStart();
    const results: Array<{ shot: number; review?: ShotContinuityReview; error?: string }> = [];
    for (const shotNumber of shots) {
        let review: ShotContinuityReview;
        try {
            review = await asStarted(() => reviewShotFrameVisually(shotNumber));
        } catch (reviewError) {
            results.push({ shot: shotNumber, error: reviewError instanceof Error ? reviewError.message : String(reviewError) });
            continue;
        }
        results.push({ shot: shotNumber, review });
        setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber ? { ...entry, continuityReview: review } : entry)));
    }
    return results;
};

export const reviewVideosTool: ProjectHubStudioAutomationBindings['reviewVideos'] = async ({ shots, compareVersions, selectBest, force, isCancelled }) => {
    const asStarted = rememberStart();
    const results: Array<{ shot: number; error?: string; takes?: string[]; reviews?: ShotVideoReview[]; comparison?: ShotVideoTakeComparison | null; selectedVideoUrl?: string }> = [];
    for (const shotNumber of shots) {
        if (isCancelled?.()) break;
        try {
            results.push(await asStarted(() => reviewShotVideoTakes(shotNumber, { compareVersions, selectBest, force, isCancelled })));
        } catch (reviewError) {
            results.push({ shot: shotNumber, error: reviewError instanceof Error ? reviewError.message : String(reviewError) });
        }
    }
    return results;
};

export const generateReferenceAngleTool: ProjectHubStudioAutomationBindings['generateReferenceAngle'] = async ({ referenceId, yaw, note }) => {
    const { references } = projectStore.get();
    const reference = references.find((ref) => ref.id === referenceId);
    if (!reference) throw new Error('Unknown reference.');
    return { url: await runPaidImagesForAgent(`angles:${referenceId}`, () => generateReferenceAngleForYaw(reference, yaw, note)) };
};

export const generateCharacterSheetTool: ProjectHubStudioAutomationBindings['generateCharacterSheet'] = async ({ referenceId, model }) => {
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const reference = references.find((ref) => ref.id === referenceId);
    if (!reference) throw new Error('Unknown reference.');
    return runPaidImagesForAgent(`sheet:${referenceId}`, async () => {
        const url = await renderCharacterSheet(reference, model);
        setReferences((prev) => prev.map((ref) => (ref.id === referenceId
            ? { ...ref, characterSheetUrl: url, characterSheetVersions: [...(ref.characterSheetVersions || []), url] }
            : ref)));
        return { url };
    });
};

export const getShotVideoPromptContextTool: ProjectHubStudioAutomationBindings['getShotVideoPromptContext'] = ({ shot }) => {
    const { shotPrompts } = projectStore.get();
    const entry = shotPrompts.find((item) => item.shot === shot);
    return entry ? buildShotVideoPromptContext(entry) : null;
};

export const runCreatureStepTool: ProjectHubStudioAutomationBindings['runCreatureStep'] = async ({ referenceId, creature, step, materialId }) => {
    const { references } = projectStore.get();
    const reference = references.find((ref) => ref.id === referenceId);
    if (!reference) throw new Error('Unknown reference.');
    return runCreatureStep(reference, creature, step, { materialId });
};

export const isCreatureBusyTool: ProjectHubStudioAutomationBindings['isCreatureBusy'] = (referenceId) => isImageBeingMade(`creature:${referenceId}`);

export const creatureStepModelsTool: ProjectHubStudioAutomationBindings['creatureStepModels'] = () => creatureStepModels();

export const getStoryboardOptionsTool: ProjectHubStudioAutomationBindings['getStoryboardOptions'] = () => {
    const { useStoryboardContinuityAutoRefine } = hub.get();
    return { autoRefine: useStoryboardContinuityAutoRefine };
};

export const setStoryboardOptionsTool: ProjectHubStudioAutomationBindings['setStoryboardOptions'] = ({ autoRefine }) => {
    if (typeof autoRefine === 'boolean') setUseStoryboardContinuityAutoRefine(autoRefine);
};

export const getOutfitModelsTool: ProjectHubStudioAutomationBindings['getOutfitModels'] = () => {
    const { outfitImageModel } = hub.get();
    return {
        current: outfitImageModel,
        resolved: resolveOutfitModel(),
        options: stillOffered(OUTFIT_MODEL_OPTIONS).map((option) => ({ id: option.id, label: option.label, group: option.group || 'auto' })),
    };
};

export const setOutfitModelTool: ProjectHubStudioAutomationBindings['setOutfitModel'] = (model) => {
    if (!OUTFIT_MODEL_OPTIONS.some((option) => option.id === model)) throw new Error(`Unknown outfit model: ${model}. Use project_list_outfit_models.`);
    assertNotRemoved(model);
    setOutfitImageModel(model as OutfitImageModel);
};

export const renderOutfitTool: ProjectHubStudioAutomationBindings['renderOutfit'] = async ({ characterId, outfitId }) => {
    const { references } = projectStore.get();
    const asStarted = rememberStart();
    const character = references.find((ref) => ref.id === characterId);
    const outfit = character?.outfits?.find((item) => item.id === outfitId);
    if (!character || !outfit) throw new Error('Unknown character or outfit.');
    if (!character.imageUrl) throw new Error(`${character.name} has no base reference image yet; render it first.`);
    await runPaidImagesForAgent(`outfit:${outfitId}`, async () => {
        updateCharacterOutfit(characterId, outfitId, { isGenerating: true });
        try {
            const outfitPrompt = outfitPromptFor(character, outfit, collectOutfitReferenceUrls(character, outfit));
            const imageMedia = await generateOutfitImage(character, outfit, outfitPrompt);
            asStarted(() => setOutfitImage(characterId, outfitId, imageMedia.url, outfitPrompt));
        } catch (error) {
            asStarted(() => updateCharacterOutfit(characterId, outfitId, { isGenerating: false }));
            throw error;
        }
    });
    return { detail: `${outfit.name} rendered from ${character.name}'s base reference with ${outfitModelLabel(asStarted(() => resolveOutfitModel()))}.` };
};

export const planOutfitsTool: ProjectHubStudioAutomationBindings['planOutfits'] = async ({ characterId, count }) => {
    const asStarted = rememberStart();
    await asStarted(() => handleGenerateCharacterOutfits(characterId, { count, review: false }));
    return { detail: 'Outfits planned from the script and rendered.' };
};

export const generateReferenceImageTool: ProjectHubStudioAutomationBindings['generateReferenceImage'] = async ({ referenceId, instruction, useSetting = true }) => {
    const { referenceImageModel } = hub.get();
    const asStarted = rememberStart();
    // Only where AI writes its prompt first.
    const isWritten = app.now().apiKeyReady && !projectStore.now().references.find(({ id }) => id === referenceId)?.prompt?.trim();
    const note = settingNote(useSetting);
    await asStarted(() => regenerateReferenceImage(referenceId, { ...(instruction ? { promptSuffix: instruction } : {}), review: false, useSetting }));
    return { detail: `Reference image rendered with ${REFERENCE_MODEL_LABELS[referenceImageModel] || referenceImageModel}.${isWritten ? note : ''}` };
};

export const writeProjectScriptTool: ProjectHubStudioAutomationBindings['writeProjectScript'] = async ({ prompt, length, mode, useSetting = true }) => {
    const note = settingNote(useSetting);
    const result = await runWriteProjectScript({ prompt, length, mode, useSetting });
    return { ...result, detail: `${result.detail}${note}` };
};

export const improveProjectScriptTool: ProjectHubStudioAutomationBindings['improveProjectScript'] = async (payload) => {
    return runImproveProjectScript(payload);
};

export const generateProjectConceptsTool: ProjectHubStudioAutomationBindings['generateProjectConcepts'] = async (payload) => {
    return runGenerateProjectConcepts(payload);
};

export const generateEnvironmentAnglesTool: ProjectHubStudioAutomationBindings['generateEnvironmentAngles'] = async (payload) => {
    const asStarted = rememberStart();
    const targets = findEnvironmentTargets(payload?.environmentName);
    let generatedCount = 0;
    const failures: string[] = [];
    for (const reference of targets) {
        try {
            generatedCount += await asStarted(() => runPaidImagesForAgent(`angles:${reference.id}`, async (sameProject) => {
                if (!sameProject()) throw projectSwitched();
                return generateAndStoreReferenceAngles(reference);
            }));
        } catch (error) {
            failures.push(`${reference.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    if (generatedCount === 0) throw new Error(failures.join('; ') || 'No environment angles were generated.');
    return {
        detail: `Generated ${generatedCount} angles for ${targets.length - failures.length} environment(s) with ${angleModelLabel(asStarted(() => resolveAngleModel()))}.${failures.length ? ` Failed: ${failures.join('; ')}` : ''}`,
        generatedCount,
    };
};

export const runDirectorPassTool: ProjectHubStudioAutomationBindings['runDirectorPass'] = async ({ useSetting = true } = {}) => {
    const note = settingNote(useSetting);
    const treatment = await handleRunDirector({ useSetting });
    if (!treatment) {
        throw new Error('Director pass did not produce a treatment.');
    }
    return {
        detail: `Director treatment prepared with ${treatment.shots.length || 0} shots.${note}`,
        shotCount: treatment.shots.length || 0,
    };
};

export const applyDirectorTreatmentTool: ProjectHubStudioAutomationBindings['applyDirectorTreatment'] = async () => {
    const result = handleApplyDirectorToStoryboard();
    if (!result.shotCount) {
        throw new Error('Director treatment could not be applied.');
    }
    return {
        detail: `Applied director treatment to storyboard with ${result.shotCount} shots.`,
        shotCount: result.shotCount,
    };
};

export const generateStoryboardImagesTool: ProjectHubStudioAutomationBindings['generateStoryboardImages'] = async (payload) => {
    const { shotPrompts } = projectStore.get();
    const limit = typeof payload?.limit === 'number' && payload.limit > 0
        ? Math.max(1, Math.floor(payload.limit))
        : null;
    const sourceShots = limit
        ? shotPrompts.filter((shot) => !shot.imageUrl && !shot.isGenerating).slice(0, limit)
        : undefined;
    const result = await handleGenerateAllShotImages(sourceShots);
    if (!result.generatedCount) {
        if (result.error === 'No pending shots to generate.') {
            setError(null);
            return {
                detail: 'Storyboard images are already generated for all pending shots.',
                generatedCount: 0,
            };
        }
        throw new Error(result.error || 'No storyboard shots were generated.');
    }
    return {
        detail: `Queued storyboard generation for ${result.generatedCount} shots.`,
        generatedCount: result.generatedCount,
    };
};

export const generateStoryboardVideosTool: ProjectHubStudioAutomationBindings['generateStoryboardVideos'] = async (payload) => {
    const { shotPrompts } = projectStore.get();
    const limit = typeof payload?.limit === 'number' && payload.limit > 0
        ? Math.max(1, Math.floor(payload.limit))
        : null;
    const sourceShots = limit
        ? shotPrompts
            .filter((shot) => (shot.imageUrl || shot.startFrameUrl) && !shot.videoUrl)
            .slice(0, limit)
        : undefined;
    const result = await handleGenerateAllVideos(sourceShots);
    if (!result.generatedCount) {
        if (result.error === 'All ready shots have already been filmed.') {
            setError(null);
            return {
                detail: 'Storyboard videos already exist for all ready shots.',
                generatedCount: 0,
            };
        }
        throw new Error(result.error || 'No storyboard videos were generated.');
    }
    return {
        detail: `Queued video generation for ${result.generatedCount} storyboard shots.`,
        generatedCount: result.generatedCount,
    };
};

/** What the agents' project tools run. Needs no page: the shot sheets and panels only show what it changes. */
export const projectAutomation: ProjectHubStudioAutomationBindings = {
    getModels: getModelsTool,
    setModels: setModelsTool,
    generateShotImage: generateShotImageTool,
    generateShotVideo: generateShotVideoTool,
    reviewContinuity: reviewContinuityTool,
    reviewVideos: reviewVideosTool,
    generateReferenceAngle: generateReferenceAngleTool,
    generateCharacterSheet: generateCharacterSheetTool,
    getShotVideoPromptContext: getShotVideoPromptContextTool,
    runCreatureStep: runCreatureStepTool,
    isCreatureBusy: isCreatureBusyTool,
    creatureStepModels: creatureStepModelsTool,
    getStoryboardOptions: getStoryboardOptionsTool,
    setStoryboardOptions: setStoryboardOptionsTool,
    getOutfitModels: getOutfitModelsTool,
    setOutfitModel: setOutfitModelTool,
    renderOutfit: renderOutfitTool,
    planOutfits: planOutfitsTool,
    generateReferenceImage: generateReferenceImageTool,
    writeProjectScript: writeProjectScriptTool,
    improveProjectScript: improveProjectScriptTool,
    generateProjectConcepts: generateProjectConceptsTool,
    generateEnvironmentAngles: generateEnvironmentAnglesTool,
    runDirectorPass: runDirectorPassTool,
    applyDirectorTreatment: applyDirectorTreatmentTool,
    generateStoryboardImages: generateStoryboardImagesTool,
    generateStoryboardVideos: generateStoryboardVideosTool,
};
