import { readableToSend } from '../utils/outsideFiles.ts';
import type { ShotPrompt } from '../types';
import type { StoryboardImageOutcome } from '../utils/storyboardImageReview';
import { shotListBatches, shotsAfterStoryboardGeneration, shotsReplacedByMerge } from '../utils/directorScenes';
import { shotMediaUrls, shotReplacementQuestion } from '../utils/shotEditing';
import { generateShotList, matchConceptReferencesForShots, reviewCinematography } from '../services/geminiService';
import { withPassages } from '../utils/scriptPassages';
import { placeInCurrentScenes, stampScenes } from '../utils/sceneIdentity';
import { buildSceneWallFromProjectContext } from '../data/sceneWallTypes';
import { appendConceptReferenceToShotContext } from '../utils/shotContextComposer';
import { fileToBase64, getBase64FromUrl } from '../utils/helpers';
import { generateOpenPose } from '../services/replicateService';
import { isGeminiEmbedding2Configured } from '../services/geminiEmbeddingService';
import { countGenerated, storyboardBatchSummary } from '../utils/storyboardImageReview';
import { rememberStart } from '../state/store.ts';
import { openSetting } from './setting.ts';
import { handleError, pushUiStatus, setError } from './status.ts';
import { archiveMediaOfShotsGone, confirmReplacingShots } from './shotEdit.ts';
import { hub, setIsLoading, setStoryboardSceneView } from './state.ts';
import { referencesInShot } from '../utils/shotAge.ts';
import { alignShotToConcept, buildContextReferencesFromConcept } from './conceptMatch.ts';
import { getHighestShotNumber, getProjectSession, projectStore } from '../project/session.ts';
import { app, setSceneWallState } from '../app/appState.ts';
import { formatSceneNumberRanges } from './sceneNumbers.ts';
import { getDirectorSceneScope, getDirectorSceneSelectionEnabled, getScriptSceneBlocks } from './sceneScope.ts';
import { formatShotLabel, getEffectiveSceneNumber, getStoryboardSceneFilteringAvailable } from './scenes.ts';
import { getStylePrompt } from './personas.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';
import { reviewGate } from './reviewGate.ts';
import { projectImagePrice } from './referenceModels.ts';
import { handleGenerateShotImage } from './shotImage.ts';
import { assertImageModelCanRun, REFERENCE_MODEL_LABELS, STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS } from './models.ts';

export const handleGenerateStoryboard = async () => {
    const { storyBible, shotPrompts, references } = projectStore.get();
    const { referenceAspectRatio, cameraPresetId, lensPresetId } = hub.get();
    const { apiKeyReady, sceneWallState } = app.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const directorSceneSelectionEnabled = getDirectorSceneSelectionEnabled();
    const directorSceneScope = getDirectorSceneScope();
    const stylePrompt = getStylePrompt();
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const getScriptScenes = getSessionWriters().getScriptScenes;
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const storyboardSceneFilteringAvailable = getStoryboardSceneFilteringAvailable();
    const asStarted = rememberStart();
    // The scene on screen decides, so the button does what it says; under "All", the range set in Director.
    const onScreen = scriptSceneBlocks.find((block) => block.sceneNumber === effectiveSceneNumber);
    if (effectiveSceneNumber !== null && !onScreen) { setError(`Scene ${effectiveSceneNumber} is not in the script.`); return; }
    const scope: { isScoped: boolean; scopedScript: string; selectedSceneNumbers: number[]; summary: string; parseError?: string } = onScreen
        ? { isScoped: true, scopedScript: onScreen.text, selectedSceneNumbers: [onScreen.sceneNumber], summary: `scene ${onScreen.sceneNumber}` }
        : directorSceneSelectionEnabled ? { ...directorSceneScope, parseError: directorSceneScope.parseError || undefined } : { ...directorSceneScope, isScoped: false };
    const scopedForFeature = scope.isScoped;
    if (scope.parseError) {
        setError(scope.parseError);
        return;
    }
    const scriptForStoryboard = scopedForFeature
        ? scope.scopedScript
        : (storyBible.script || '').trim();
    if (!scriptForStoryboard) {
        setError('Please write or generate a script first.');
        return;
    }

    const storyboardScenes = scopedForFeature ? scope.selectedSceneNumbers : null;
    // The whole list: every scene of the script, and shots that never had a scene. Those of a scene
    // removed from the script wait for it (#44 review).
    const scenesReplacedBy = (shots: ShotPrompt[], sceneNumbers: number[], whole: boolean, failed: number[] = []) => (whole
        ? [...new Set([...sceneNumbers, ...shots.filter((shot) => !shot.sceneId && Number.isFinite(shot.sceneNumber) && !failed.includes(Number(shot.sceneNumber))).map((shot) => Number(shot.sceneNumber))])]
        : sceneNumbers);
    const shotsToReplace = (shots: ShotPrompt[]) => (storyboardScenes
        ? shotsReplacedByMerge(shots, storyboardScenes)
        : shotsReplacedByMerge(shots, scenesReplacedBy(shots, scriptSceneBlocks.map((block) => block.sceneNumber), true), { replaceUnnumbered: true }));
    const regenerateLabel = scopedForFeature ? `Regenerating ${scope.summary}` : 'Regenerating the shot list';
    const askBeforeStart = shotReplacementQuestion(
        scopedForFeature ? `Regenerate ${scope.summary}` : 'Regenerate the whole shot list',
        shotsToReplace(shotPrompts),
        scopedForFeature ? 'Other scenes stay as they are.' : 'Select a scene in the strip first to redo only that scene.',
    );
    const scenesToWrite = scopedForFeature
        ? scriptSceneBlocks.filter((block) => scope.selectedSceneNumbers.includes(block.sceneNumber))
        : scriptSceneBlocks;
    if (!confirmReplacingShots(shotsToReplace(shotPrompts), regenerateLabel, askBeforeStart)) return;
    const aiCalls = shotListBatches(scenesToWrite).length;
    if (aiCalls > 5 && !window.confirm(`This script needs ${aiCalls} AI text calls, one after another (about five scenes each). Continue? Select a scene in the strip to do only that one.`)) return;
    const mediaAtStart = shotMediaUrls(shotsToReplace(shotPrompts));
    const pendingAtStart = new Set(shotsToReplace(shotPrompts).flatMap((shot) => (shot.runwayPendingTasks || []).map((task) => task.taskId)));
    setIsLoading(scopedForFeature
        ? `Generating Context-Aware Shot List for ${scope.summary}...`
        : 'Generating Context-Aware Shot List...');
    const scenesAtStart = storyBible.scriptScenes || [];
    const setting = openSetting('shots');
    try {
        const generated = await generateShotList(
            scenesToWrite,
            storyBible.productionGuidelines,
            stylePrompt,
            referenceAspectRatio,
            setIsLoading,
            () => isProjectSessionCurrent?.() !== false,
            setting.block,
        );
        if (isProjectSessionCurrent?.() === false) { setIsLoading(false); return; }
        setting.done();
        // Already numbered 1..n, each shot with its scene.
        const normalized = generated.shots;
        let aiMatches: Map<number, { characterIds: string[]; environmentId: string | null; productIds: string[]; propIds: string[] }> | null = null;
        if (apiKeyReady && references.length > 0) {
            try {
                const aiResult = await matchConceptReferencesForShots({
                    shots: normalized.map((shot) => ({
                        shot: shot.shot,
                        description: shot.description || '',
                        prompt: shot.prompt || '',
                    })),
                    references,
                });
                aiMatches = new Map(aiResult.shots.map(entry => [entry.shot, entry]));
            } catch (e) {
                console.warn('AI concept matching failed, falling back to local matching.', e);
            }
        }
        const refById = new Map(references.map(ref => [ref.id, ref]));
        const uniqueNames = (ids: string[]) => {
            const names = ids
                .map(id => refById.get(id)?.name || '')
                .map(name => name.trim())
                .filter(Boolean);
            return Array.from(new Set(names));
        };
        const generatedShots: ShotPrompt[] = normalized.map((p): ShotPrompt => {
            const normalizedShot = {
                ...p,
                characters: p.characters || [],
                environment: p.environment ?? null,
                products: p.products || [],
                description: p.description || p.prompt || '',
            };
            const aiMatch = aiMatches?.get(normalizedShot.shot);
            const aiCharacters = aiMatch ? uniqueNames(aiMatch.characterIds || []) : [];
            const aiProducts = aiMatch ? uniqueNames([...(aiMatch.productIds || []), ...(aiMatch.propIds || [])]) : [];
            const aiEnvironment = aiMatch?.environmentId ? (refById.get(aiMatch.environmentId)?.name?.trim() || null) : null;
            const alignedShot = alignShotToConcept(normalizedShot, references);
            const resolvedCharacters = aiMatch ? aiCharacters : alignedShot.characters;
            const resolvedProducts = aiMatch ? aiProducts : alignedShot.products;
            const resolvedEnvironment = aiMatch ? aiEnvironment : alignedShot.environment;
            return {
                ...normalizedShot,
                ...(p.scriptPassages ? (({ voiceoverText, voiceCharacterId }) => ({ voiceoverText, voiceCharacterId }))(withPassages(p, p.scriptPassages, references)) : {}),
                characters: resolvedCharacters,
                environment: resolvedEnvironment,
                products: resolvedProducts,
                cameraPresetId,
                lensPresetId,
                cameraYaw: 0,
                cameraPitch: 0,
                angleKeepEverything: true,
                isAngleGenerating: false,
                cameraMovementPreset: 'none',
                // Initialize empty contextReferences (manual list starts empty)
                // Auto-matches are handled via characters/products/environment fields
                contextReferences: [],
                motionPrompt: '',
                motionPromptIsGenerating: false,
                motionReferenceUrl: undefined,
                motionControlMode: 'std' as const,
                motionControlOrientation: 'image' as const,
                motionControlKeepSound: false,
                openPoseSourceUrl: undefined,
                openPoseReferenceUrl: undefined,
                openPoseIsGenerating: false,
                voiceChangerEnabled: true,
                voiceoverUrl: undefined,
                voiceoverIsGenerating: false,
            };
        });
        // New shots get final numbers above every number the project has used (the ones they
        // replace included); the Scene Wall is linked with those same numbers.
        const highestEver = getHighestShotNumber?.() ?? 0;
        // Another project was opened meanwhile: this list is not for it (#43 review).
        if (isProjectSessionCurrent?.() === false) { setIsLoading(false); return; }
        const placed = placeInCurrentScenes(stampScenes(generatedShots, scenesAtStart), getScriptScenes?.() ?? scenesAtStart);
        const nextShotPrompts = placed.shots;
        if (!nextShotPrompts.length) throw new Error('The scenes of this shot list are no longer in the script; nothing was changed.');
        // This ran for minutes: a replaced shot may have started filming, or got a paid task, since.
        // Scenes the AI gave no shots for keep the ones they have.
        const scenesToReplace = scenesReplacedBy(latestShotsRef.current, [...new Set(nextShotPrompts.map((shot) => Number(shot.sceneNumber)))], !scopedForFeature, generated.failed);
        const replaceUnnumbered = !scopedForFeature && !generated.failed.length;
        const replacedNow = shotsReplacedByMerge(latestShotsRef.current, scenesToReplace, { replaceUnnumbered });
        // Frames or takes made meanwhile were not in the first question (#43 review).
        const askAgain = [...shotMediaUrls(replacedNow)].some((url) => !mediaAtStart.has(url))
            ? shotReplacementQuestion(`The new shot list is ready, and shots got frames or videos meanwhile. Replace them`, replacedNow)
            : null;
        if (!asStarted(() => confirmReplacingShots(replacedNow, regenerateLabel, askAgain, pendingAtStart))) {
            setIsLoading(false);
            return;
        }
        // One list for the shots and the Scene Wall: a scoped run keeps the other scenes' shots
        // (and their Scene Wall links).
        // From the list as it is now (review 4, #7): this ran for minutes, and the shots captured
        // when it started would bring back deleted shots and drop edits made meanwhile.
        const withNewShots = (list: ShotPrompt[]) => shotsAfterStoryboardGeneration(list, nextShotPrompts, {
            scopedSceneNumbers: scenesToReplace,
            replaceUnnumbered,
            highestEver,
        });
        const finalShotPrompts = withNewShots(latestShotsRef.current);
        asStarted(() => archiveMediaOfShotsGone(latestShotsRef.current, finalShotPrompts, 'replaced'));
        setShotPrompts(withNewShots);
        // The script changed meanwhile: the Scene Wall follows the new one by itself, not this older copy.
        if (canUseSceneWall && sceneWallEnabled && setSceneWallState && (getScriptScenes?.() ?? scenesAtStart) === scenesAtStart) {
            const nextSceneWall = buildSceneWallFromProjectContext({
                scriptText: storyBible.script || '',
                sceneRecords: storyBible.scriptScenes,
                shotPrompts: finalShotPrompts,
                references,
                existing: sceneWallState || null,
                enabled: true,
                vfxPrefix: sceneWallState?.vfxPrefix,
                autoLinkStoryboard: sceneWallState?.autoLinkStoryboard,
                autoLinkConcept: sceneWallState?.autoLinkConcept,
                autoSyncFromScriptContext: sceneWallState?.autoSyncFromScriptContext,
                scriptSourceName: sceneWallState?.scriptSourceName || 'Storyboard Generation',
            });
            setSceneWallState(nextSceneWall);
        }
        if (storyboardSceneFilteringAvailable) {
            setStoryboardSceneView('selected');
        }
        setIsLoading(false);
        if (generated.failed.length) {
            setError(`No new shots for scene${generated.failed.length === 1 ? '' : 's'} ${formatSceneNumberRanges(generated.failed)}; the current ones stay.${generated.error ? ` ${generated.error}` : ''}`);
        }
    } catch (e) { handleError(e); }
};

export const handleSyncContextWithConcept = () => {
    const { references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts(prev => prev.map((shot) => {
        const alignedShot = alignShotToConcept(shot, references);
        return {
            ...shot,
            characters: alignedShot.characters,
            environment: alignedShot.environment,
            products: alignedShot.products,
            contextReferences: buildContextReferencesFromConcept(alignedShot, referencesInShot(shot, references)),
        };
    }));
    setError('Context references synced with Concept.');
    window.setTimeout(() => setError(''), 2500);
};

export const handleSyncContextWithConceptAI = async () => {
    const { apiKeyReady } = app.get();
    const { references, shotPrompts } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    if (!apiKeyReady) {
        setError('Add API keys in Settings to use AI matching.');
        return;
    }
    if (references.length === 0 || shotPrompts.length === 0) {
        setError('Add concept references and storyboard shots first.');
        return;
    }
    setIsLoading('AI matching concept references...');
    try {
        const response = await matchConceptReferencesForShots({
            shots: shotPrompts.map((shot) => ({
                shot: shot.shot,
                description: shot.description || '',
                prompt: shot.prompt || '',
            })),
            references,
        });
        const refById = new Map(references.map(ref => [ref.id, ref]));
        const matchesByShot = new Map(response.shots.map(entry => [entry.shot, entry]));

        setShotPrompts(prev => prev.map((shot) => {
            const match = matchesByShot.get(shot.shot);
            if (!match) return shot;
            const uniqueNames = (ids: string[]) => {
                const names = ids
                    .map(id => refById.get(id)?.name || '')
                    .map(name => name.trim())
                    .filter(Boolean);
                return Array.from(new Set(names));
            };
            const matchedCharacters = uniqueNames(match.characterIds || []);
            const matchedProducts = uniqueNames([...(match.productIds || []), ...(match.propIds || [])]);
            const characters = matchedCharacters.length > 0 ? matchedCharacters : shot.characters;
            const products = matchedProducts.length > 0 ? matchedProducts : (shot.products || []);
            const environment = match.environmentId ? (refById.get(match.environmentId)?.name?.trim() || shot.environment || null) : shot.environment;
            const alignedShot = {
                ...shot,
                characters,
                products,
                environment,
            };
            return {
                ...shot,
                characters,
                products,
                environment,
                contextReferences: buildContextReferencesFromConcept(alignedShot, referencesInShot(shot, references)),
            };
        }));
        setError('AI context sync complete.');
        window.setTimeout(() => setError(''), 2500);
    } catch (e) {
        const msg = e instanceof Error ? e.message : 'AI context matching failed.';
        setError(msg);
    } finally {
        setIsLoading(false);
    }
};

export const handleAddConceptReferenceToShot = (
    shotNumber: number,
    referenceId: string,
) => {
    const { references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const reference = references.find(ref => ref.id === referenceId);
    if (!reference) return;
    setShotPrompts(prev => prev.map(shot => (
        shot.shot === shotNumber
            ? appendConceptReferenceToShotContext(shot, reference)
            : shot
    )));
    pushUiStatus(`Added ${reference.name || 'reference'} to Shot ${formatShotLabel({ shot: shotNumber } as ShotPrompt)} context.`);
};

export const handleGenerateOpenPose = async (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const shot = shotPrompts.find(s => s.shot === shotNumber);
    if (!shot?.openPoseSourceUrl) {
        setError('Upload a pose source image first.');
        return;
    }
    setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, openPoseIsGenerating: true } : s));
    try {
        const source = await getBase64FromUrl(shot.openPoseSourceUrl);
        const pose = await generateOpenPose(source);
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? {
            ...s,
            openPoseReferenceUrl: pose.url,
            openPoseIsGenerating: false
        } : s));
    } catch (e) {
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, openPoseIsGenerating: false } : s));
        handleError(e);
    }
};

export const handleGenerateAllShotImages = async (shots?: ShotPrompt[], opts: { review?: boolean } = {}) => {
    const { shotPrompts } = projectStore.get();
    const { referenceImageModel, useStoryboardContinuityAutoRefine, useGeminiContextMemory, referenceAspectRatio } = hub.get();
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const latestShotsRef = getLatestShotsRef();
    const asStarted = rememberStart();
    const sourceShots = shots ?? shotPrompts;
    if (sourceShots.length === 0) {
        const message = 'No shots match the selected director persona.';
        setError(message);
        return { generatedCount: 0, error: message };
    }
    const shotsToGenerate = sourceShots.filter(s => !s.imageUrl && !s.isGenerating);
    if (shotsToGenerate.length === 0) {
        const message = "No pending shots to generate.";
        setError(message);
        return { generatedCount: 0, error: message };
    }

    // A user's click: one summary of every shot before anything is sent (#33), also after "Don't
    // ask again" (that skips the single-image review only). Agents skip it.
    const batchProject = getProjectSession();
    // A model that cannot run, such as one that left the app (#107), stops before the confirmation.
    try {
        assertImageModelCanRun(referenceImageModel, REFERENCE_MODEL_LABELS[referenceImageModel]);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setError(message);
        return { generatedCount: 0, error: message };
    }
    if (opts.review) {
        const modelLabel = referenceImageModel === 'auto' ? 'Auto (picked per shot)' : (REFERENCE_MODEL_LABELS[referenceImageModel] || referenceImageModel);
        const selfRefine = useStoryboardContinuityAutoRefine && useGeminiContextMemory && isGeminiEmbedding2Configured();
        const approved = await reviewGate.askBatch(storyboardBatchSummary(
            shotsToGenerate.map((shot) => ({
                shotLabel: `Shot ${formatShotLabel(shot)}`,
                modelLabel,
                price: projectImagePrice(referenceImageModel, referenceAspectRatio, 0),
            })),
            selfRefine ? STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1 : 0,
            useGeminiContextMemory && isGeminiEmbedding2Configured(),
        ), 'image');
        if (!approved) return { generatedCount: 0, error: 'Cancelled in the review.' };
    }
    // Cards show their own spinners; no hub-wide overlay, so the rest of the app stays usable.
    const parallel = 2;
    const outcomes: StoryboardImageOutcome[] = [];
    const pending = [...shotsToGenerate];
    const worker = async () => {
        while (pending.length > 0) {
            // Another project opened: the rest of the batch is not sent (#33).
            if (getProjectSession() !== batchProject || isProjectSessionCurrent?.() === false) return;
            const shot = pending.shift();
            if (!shot) return;
            // Checked right before each shot: one given an image or started meanwhile (an agent, a
            // click while the summary was open) is not paid for twice (#33).
            const latest = latestShotsRef.current.find((entry) => entry.shot === shot.shot);
            if (!latest || latest.imageUrl || latest.isGenerating) continue;
            outcomes.push(await asStarted(() => handleGenerateShotImage(shot.shot)));
        }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, pending.length) }, () => worker()));
    // Failed shots are not counted as generated (#33).
    const { generated, failed } = countGenerated(outcomes);
    if (failed > 0) {
        const firstError = outcomes.find((outcome) => outcome.status === 'failed');
        const message = `${generated} of ${shotsToGenerate.length} images generated; ${failed} failed${firstError && firstError.status === 'failed' ? ` (first: ${firstError.error})` : ''}.`;
        setError(message);
        return { generatedCount: generated, error: message };
    }
    return { generatedCount: generated };
};

export const applyCameraLensToAllShots = () => {
    const { cameraPresetId, lensPresetId } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts(prev => prev.map(shot => ({
        ...shot,
        cameraPresetId,
        lensPresetId
    })));
};

export const handleReviewShotCinematography = async (shotNumber: number) => {
    const { shotPrompts, storyBible } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const shot = shotPrompts.find(s => s.shot === shotNumber);
    if (!shot || !shot.imageUrl) return;

    setIsLoading(`Analyzing Shot ${shotNumber} cinematography...`);
    try {
        const res = await fetch(readableToSend(shot.imageUrl));
        const blob = await res.blob();
        const base64 = await fileToBase64(new File([blob], 'shot.png', { type: blob.type }));

        const critique = await reviewCinematography({ base64, mimeType: blob.type }, storyBible.script, shot.description);
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, cinematographyCritique: critique } : s));
    } catch (e) {
        handleError(e);
    } finally {
        setIsLoading(false);
    }
};
