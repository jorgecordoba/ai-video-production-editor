import type { ReferenceItem } from '../types';
import { redactSecrets } from '../utils/rejectionBar';
import type { BatchRun } from './types.ts';
import type { ReferenceImageModel } from './models.ts';
import { isWritingPrompt, needsPrompt, writeReferencePromptWithAi } from './promptWriting.ts';
import { TaskStillRunningError } from '../services/providerTasks';
import { isGeminiImageOutcomeError } from '../utils/geminiImageResponse';
import { hub, setActivePhase, setIsLoading, setVisualStyle } from './state.ts';
import { updateBible } from './storyBible.ts';
import { rememberStart } from '../state/store.ts';
import { swimwearProblem } from '../utils/characterAge';
import { openSetting, settingNote } from './setting.ts';
import { conceptBusyIds, conceptSessionGuard, composeReferenceImagePrompt, finalizeReferenceImage, generateReferenceImageWithAngles } from './referenceRender.ts';
import {
    getAgentConceptFallbackModel,
    getReferenceModelLabel,
    isReferenceModelBaseImageOnly,
    isReferenceModelMultiAngleMode,
} from './referenceModels.ts';
import { claimPaidImages } from './paidWork.ts';
import { handleError, setError } from './status.ts';
import { applyReferenceVersion } from './versions.ts';
import { REFERENCE_MODEL_LABELS } from './models.ts';
import { composeCharacterBaseReferencePrompt } from './prompts/references.ts';
import { projectStore } from '../project/session.ts';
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

type ConceptBatchOptions = {
    allowModelFallback?: boolean;
    useSetting?: boolean;
    /** From the Batch window (#237): these references, also those that have an image, as they were approved. */
    run?: BatchRun;
};

/** The picture an image starts from: only where the model edits one. For the others it is a new take, as from its card. */
export const conceptBase = (reference: ReferenceItem, model: ReferenceImageModel) => (isReferenceModelBaseImageOnly(model) ? reference.imageUrl || undefined : undefined);

/** The text an image of Concept is made from. */
export const composeConceptPrompt = (reference: ReferenceItem, model: ReferenceImageModel) => {
    const includeCamera = isReferenceModelMultiAngleMode(model);
    return reference.type === 'character' ? composeCharacterBaseReferencePrompt(reference, { includeCamera }) : composeReferenceImagePrompt(reference, { includeCamera });
};

const generateConceptBatch = async (sourceReferences?: ReferenceItem[], options?: ConceptBatchOptions): Promise<ConceptBatchResult> => {
    const { references } = projectStore.get();
    const { referenceImageModel, referenceAspectRatio } = hub.get();
    const referenceModelLabel = getReferenceModelLabel();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    const referencesToProcess = sourceReferences || references;
    if (referencesToProcess.length === 0) {
        return { generatedCount: 0, error: 'No concept references available.' };
    }
    const run = options?.run;
    const pendingReferences = run ? referencesToProcess : referencesToProcess.filter((ref) => !ref.imageUrl);
    if (pendingReferences.length === 0) {
        return {
            generatedCount: 0,
            reusedCount: referencesToProcess.length,
            alreadyComplete: true,
        };
    }
    // The project this batch belongs to: it stops if another one is opened (#54 review).
    const sameProject = conceptSessionGuard();
    if (!run) setIsLoading("Generating Concept Art...");
    // One answer for all the prompts that are written on the way.
    const { block, done } = openSetting('prompts', options?.useSetting);
    const prompts = { written: 0, missing: 0 };
    let generatedCount = 0;
    let fallbackCount = 0;
    let blockedError: string | null = null;
    let lateAfterSwitch = false;
    for (const { id, imageUrl: before } of pendingReferences) {
        if (!sameProject() || run?.isStopped()) break;
        // As it is now: it may have been removed, or made on its own meanwhile.
        const ref = projectStore.now().references.find((entry) => entry.id === id);
        if (!ref || (ref.imageUrl || '') !== (before || '') || run?.isWanted(id) === false) { run?.skipped(); continue; }
        // A card already rendering on its own is left to that render.
        const busyIds = conceptBusyIds.current;
        run?.next(ref.id, ref.name);
        if (busyIds.has(ref.id)) {
            run?.failed(ref.id, ref.name, 'Its image was already being made.');
            continue;
        }
        busyIds.add(ref.id);
        try {
            let currentRef = ref;
            if (isWritingPrompt(ref.id)) throw new Error(`The prompt of ${ref.name || 'a reference'} is still being written. Generate its image afterwards.`);
            if (needsPrompt(currentRef)) {
                if (run && !run.writeEmpty) throw new Error('It has no prompt.');
                const outcome = await writeReferencePromptWithAi(ref.id, { block, done: () => undefined });
                prompts[outcome === 'written' ? 'written' : 'missing'] += 1;
                if (!sameProject() || run?.isStopped()) break;
                const written = projectStore.now().references.find((entry) => entry.id === ref.id);
                if (!written || outcome === 'cancelled') { run?.skipped(true); continue; }
                // Never paid for with a text nobody saw.
                if (!written.prompt?.trim()) throw new Error(`The prompt of ${ref.name || 'a reference'} was not written${outcome === 'failed' || outcome === 'late' ? '; its card says why' : ''}.`);
                currentRef = written;
            }
            const needsBaseImage = isReferenceModelBaseImageOnly(referenceImageModel) && !currentRef.imageUrl;
            const effectiveModel = needsBaseImage && options?.allowModelFallback
                ? getAgentConceptFallbackModel()
                : referenceImageModel;
            const usedFallbackModel = effectiveModel !== referenceImageModel;
            if (needsBaseImage && !options?.allowModelFallback) {
                blockedError = `${referenceModelLabel} needs a base image for concept generation. Upload a reference image or switch to ${REFERENCE_MODEL_LABELS[getAgentConceptFallbackModel()]}.`;
                if (run) run.failed(ref.id, ref.name, blockedError);
                else setError(blockedError);
                continue;
            }
            setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, isGenerating: true } : r));
            const imagePrompt = composeConceptPrompt(currentRef, effectiveModel);
            const refused = swimwearProblem(currentRef, imagePrompt);
            if (refused) { if (!run) setError(refused); throw new Error(refused); }
            const { image, angleUrls } = await asStarted(() => generateReferenceImageWithAngles(
                currentRef,
                imagePrompt,
                referenceAspectRatio,
                conceptBase(currentRef, effectiveModel),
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
            run?.made(ref.id);
        } catch (e) {
            console.error(e);
            if (!sameProject()) break;
            setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, isGenerating: false } : r));
            const msg = e instanceof Error ? e.message : String(e);
            blockedError = blockedError || msg;
            run?.failed(ref.id, ref.name, redactSecrets(msg).slice(0, 300), e instanceof TaskStillRunningError);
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
    if (prompts.written > 0 && prompts.missing === 0 && !run?.isStopped()) done();
    if (!run) setIsLoading(false);
    return { generatedCount, fallbackCount, error: generatedCount === 0 ? blockedError || 'No concept images were generated.' : undefined };
};

export const runGenerateProjectConcepts = async (payload?: { limit?: number; useSetting?: boolean }) => {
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
    // Told only when AI writes a prompt, which is what reads it; as it is now, not after the images.
    const note = scopedReferences.some((reference) => !reference.imageUrl && needsPrompt(reference)) ? settingNote(payload?.useSetting) : '';
    const result = await asStarted(() => generateAllConceptsInternal(scopedReferences, { allowModelFallback: true, useSetting: payload?.useSetting ?? true }));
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
        detail: `Concept phase generated ${result.generatedCount} reference image${result.generatedCount === 1 ? '' : 's'}.${fallbackDetail}${note}`,
        generatedCount: result.generatedCount,
    };
};
