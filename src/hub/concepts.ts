import type { ReferenceItem } from '../types';
import { conceptBatchSummary } from '../utils/conceptImageInputs';
import { generateReferenceDetails } from '../services/geminiService';
import { promptStyleGuide } from '../services/promptStyle';
import { TaskStillRunningError } from '../services/providerTasks';
import { isGeminiImageOutcomeError } from '../utils/geminiImageResponse';
import { hub, setActivePhase, setIsLoading, setVisualStyle } from './state.ts';
import { updateBible } from './storyBible.ts';
import { rememberStart } from '../state/store.ts';
import { conceptBusyIds, conceptSessionGuard, finalizeReferenceImage, generateReferenceImageWithAngles } from './referenceRender.ts';
import {
    getAgentConceptFallbackModel,
    getReferenceModelLabel,
    isReferenceModelBaseImageOnly,
    conceptInputs,
    isReferenceModelMultiAngleMode,
    projectImagePrice,
} from './referenceModels.ts';
import { claimPaidImages } from './paidWork.ts';
import { reviewGate } from './reviewGate.ts';
import { handleError, setError } from './status.ts';
import { applyReferenceVersion } from './versions.ts';
import { assertImageModelCanRun, REFERENCE_MODEL_LABELS } from './models.ts';
import { composeCharacterBaseReferencePrompt, composeReferencePrompt } from './prompts/references.ts';
import { projectStore } from '../project/session.ts';
import { getMoodboardItems } from './moodboard.ts';
import { getStylePrompt } from './personas.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { runScriptBreakdown } from './scriptBreakdown.ts';
import { app } from '../app/appState.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';

export const addPreset = (preset: string) => {
    const cleanPreset = preset.replace(/,/g, ';');
    setVisualStyle(prev => {
        const next = prev ? `${prev}; ${cleanPreset}` : cleanPreset;
        updateBible({ selectedStyle: next });
        return next;
    });
};

// --- Concept Phase Logic ---
type ConceptBatchResult = { generatedCount: number; fallbackCount?: number; reusedCount?: number; alreadyComplete?: boolean; error?: string };

export const generateAllConceptsInternal = async (sourceReferences?: ReferenceItem[], options?: ConceptBatchOptions): Promise<ConceptBatchResult> => {
    // One batch at a time, also while its review is open (#113).
    const release = claimPaidImages('concepts');
    if (!release) return { generatedCount: 0, error: 'The concept images are already being generated.' };
    try {
        return await generateConceptBatch(sourceReferences, options);
    } finally {
        release();
    }
};

type ConceptBatchOptions = { allowModelFallback?: boolean; review?: boolean };

const generateConceptBatch = async (sourceReferences?: ReferenceItem[], options?: ConceptBatchOptions): Promise<ConceptBatchResult> => {
    const { references, storyBible } = projectStore.get();
    const { referenceImageModel, referenceAspectRatio } = hub.get();
    const referenceModelLabel = getReferenceModelLabel();
    const moodboardItems = getMoodboardItems();
    const stylePrompt = getStylePrompt();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    const referencesToProcess = sourceReferences || references;
    if (referencesToProcess.length === 0) {
        return { generatedCount: 0, error: 'No concept references available.' };
    }
    const pendingReferences = referencesToProcess.filter((ref) => !ref.imageUrl);
    if (pendingReferences.length === 0) {
        return {
            generatedCount: 0,
            reusedCount: referencesToProcess.length,
            alreadyComplete: true,
        };
    }
    // The project this batch belongs to: it stops if another one is opened (#54 review).
    const sameProject = conceptSessionGuard();
    if (options?.review) {
        // A model that cannot run, or needs a base image these cards lack, stops before the confirmation.
        assertImageModelCanRun(referenceImageModel, REFERENCE_MODEL_LABELS[referenceImageModel]);
        if (isReferenceModelBaseImageOnly(referenceImageModel) && !options?.allowModelFallback) {
            throw new Error(`${referenceModelLabel} edits an existing image, and these references have none. Upload images or pick another model.`);
        }
        // Asked once, also after "Don't ask again" (that skips only the single review), like Storyboard.
        const approved = await reviewGate.askBatch(conceptBatchSummary(
            pendingReferences.map((ref) => ({ type: ref.type, name: ref.name, needsPrompt: !ref.prompt })),
            referenceModelLabel,
            // These cards have no image yet: only the moodboard goes along.
            projectImagePrice(referenceImageModel, referenceAspectRatio, conceptInputs(referenceImageModel, undefined, moodboardItems.map((item) => item.url)).length),
        ), 'image');
        if (!approved || !sameProject()) return { generatedCount: 0, error: 'Cancelled.' };
    }
    setIsLoading("Generating Concept Art...");
    let generatedCount = 0;
    let fallbackCount = 0;
    let blockedError: string | null = null;
    let lateAfterSwitch = false;
    for (const { id } of pendingReferences) {
        if (!sameProject()) break;
        // As it is now: it may have been removed, or made on its own while the review was open.
        const ref = projectStore.now().references.find((entry) => entry.id === id);
        if (!ref || ref.imageUrl) continue;
        // A card already rendering on its own is left to that render.
        const busyIds = conceptBusyIds.current;
        if (busyIds.has(ref.id)) continue;
        busyIds.add(ref.id);
        try {
            let currentRef = ref;
            if (!currentRef.prompt) {
                const { prompt, tags } = await generateReferenceDetails(
                    ref.type,
                    ref.name,
                    ref.description,
                    storyBible.script,
                    `${stylePrompt}\n${promptStyleGuide(referenceImageModel, 'image')}`
                );
                if (!sameProject()) break;
                currentRef = { ...currentRef, prompt: stylePrompt ? `${stylePrompt}. ${prompt}` : prompt, tags };
                setReferences(prev => prev.map(r => r.id === ref.id ? currentRef : r));
            }
            const needsBaseImage = isReferenceModelBaseImageOnly(referenceImageModel) && !currentRef.imageUrl;
            const effectiveModel = needsBaseImage && options?.allowModelFallback
                ? getAgentConceptFallbackModel()
                : referenceImageModel;
            const usedFallbackModel = effectiveModel !== referenceImageModel;
            if (needsBaseImage && !options?.allowModelFallback) {
                blockedError = `${referenceModelLabel} needs a base image for concept generation. Upload a reference image or switch to ${REFERENCE_MODEL_LABELS[getAgentConceptFallbackModel()]}.`;
                setError(blockedError);
                continue;
            }
            setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, isGenerating: true } : r));
            const useCameraPrompt = isReferenceModelMultiAngleMode(effectiveModel);
            const imagePrompt = currentRef.type === 'character'
                ? composeCharacterBaseReferencePrompt(currentRef, { includeCamera: useCameraPrompt })
                : composeReferencePrompt(currentRef, { includeCamera: useCameraPrompt });
            const { image, angleUrls } = await asStarted(() => generateReferenceImageWithAngles(
                currentRef,
                imagePrompt,
                referenceAspectRatio,
                currentRef.imageUrl || undefined,
                effectiveModel,
            ));
            if (!sameProject()) { lateAfterSwitch = true; break; }
            const finalImage = await finalizeReferenceImage(currentRef, image, angleUrls);
            if (!sameProject()) { lateAfterSwitch = true; break; }
            const effectiveModelLabel = REFERENCE_MODEL_LABELS[effectiveModel] || effectiveModel;
            setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, ...applyReferenceVersion(r, finalImage.imageUrl, finalImage.multiAngleUrls, effectiveModelLabel), isGenerating: false } : r));
            if (usedFallbackModel) {
                fallbackCount += 1;
            }
            generatedCount += 1;
        } catch (e) {
            console.error(e);
            if (!sameProject()) break;
            setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, isGenerating: false } : r));
            const msg = e instanceof Error ? e.message : String(e);
            blockedError = blockedError || msg;
            // A paid task still running (Runway: collect it in Images) must be said even when other concepts worked (#35 review).
            if (e instanceof TaskStillRunningError) setError(msg);
            if (!isGeminiImageOutcomeError(e) && (msg.includes('403') || msg.includes('PERMISSION_DENIED'))) {
                handleError(e);
                break;
            }
        } finally {
            busyIds.delete(ref.id);
        }
    }
    if (!sameProject()) {
        // Another project is open now: nothing is written there (the late image is not added).
        console.warn(`Concept "Generate All" stopped: another project was opened.${lateAfterSwitch ? ' An image that finished after the switch was not added.' : ''}`);
        return { generatedCount, fallbackCount, error: 'Another project was opened.' };
    }
    setIsLoading(false);
    return { generatedCount, fallbackCount, error: generatedCount === 0 ? blockedError || 'No concept images were generated.' : undefined };
};

export const handleGenerateAllConcepts = async () => {
    try {
        const result = await generateAllConceptsInternal(undefined, { review: true });
        if (result.error && !['Cancelled.', 'Another project was opened.'].includes(result.error) && result.generatedCount === 0) setError(result.error);
    } catch (error) {
        handleError(error);
    }
};

export const runGenerateProjectConcepts = async (payload?: { limit?: number }) => {
    const { storyBible, references } = projectStore.get();
    const { sceneWallState } = app.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const referenceModelLabel = getReferenceModelLabel();
    const asStarted = rememberStart();
    const scriptText = (storyBible.script || '').trim();
    if (!scriptText) {
        throw new Error('Write or generate a script first.');
    }

    setActivePhase('concept');

    let sourceReferences = references;
    if (sourceReferences.length === 0) {
        setIsLoading('Creating concept references from the script...');
        sourceReferences = await runScriptBreakdown(scriptText, {
            syncSceneWall: canUseSceneWall && sceneWallEnabled,
            sceneWallSourceName: sceneWallState?.scriptSourceName || 'Script Analysis',
        });
    }

    const limit = typeof payload?.limit === 'number' && payload.limit > 0
        ? Math.max(1, Math.floor(payload.limit))
        : null;
    const scopedReferences = limit ? sourceReferences.slice(0, limit) : sourceReferences;
    const result = await asStarted(() => generateAllConceptsInternal(scopedReferences, { allowModelFallback: true }));
    if (result.alreadyComplete) {
        const reusedCount = result.reusedCount || scopedReferences.length;
        return {
            detail: `Concept phase already has ${reusedCount} reference image${reusedCount === 1 ? '' : 's'}.`,
            generatedCount: reusedCount,
        };
    }
    if (!result.generatedCount) {
        throw new Error(result.error || 'No concept images were generated.');
    }
    const fallbackCount = result.fallbackCount || 0;
    const fallbackDetail = fallbackCount > 0
        ? ` Used ${REFERENCE_MODEL_LABELS[getAgentConceptFallbackModel()]} as a fallback for ${fallbackCount} reference${fallbackCount === 1 ? '' : 's'} because ${referenceModelLabel} requires a base image first.`
        : '';
    return {
        detail: `Concept phase generated ${result.generatedCount} reference image${result.generatedCount === 1 ? '' : 's'}.${fallbackDetail}`,
        generatedCount: result.generatedCount,
    };
};

export const handleGenerateAllPrompts = async () => {
    const { references, storyBible } = projectStore.get();
    const { referenceImageModel } = hub.get();
    const stylePrompt = getStylePrompt();
    const setReferences = getSessionWriters().setReferences;
    setIsLoading("Writing prompts for all assets...");
    for (const ref of references) {
        if (!ref.prompt || ref.prompt === ref.description) {
            try {
                const { prompt, tags } = await generateReferenceDetails(
                    ref.type,
                    ref.name,
                    ref.description,
                    storyBible.script,
                    `${stylePrompt}\n${promptStyleGuide(referenceImageModel, 'image')}`
                );
                setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, prompt, tags } : r));
            } catch (e) { console.error(e); }
        }
    }
    setIsLoading(false);
};
