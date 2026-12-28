import type { StoryboardImageOutcome, StoryboardPromptBit, StoryboardSuffixKind } from '../utils/storyboardImageReview';
import type { MediaItem, ReferenceItem, ShotContinuityReview, ShotPrompt } from '../types';
import type { FilmingReviewImage, FilmingReviewRequest, FilmingTakeRecord } from '../utils/filmingReview';
import type { RunwayImageModelId } from '../services/runwayImageRequest';
import type { ReferenceImageModel } from './models.ts';
import { providerJobs } from '../services/providerTasks';
import { establishingShotOf, previousInScreenOrder } from '../utils/shotOrder';
import {
    GEMINI_NANO_BANANA_21_IMAGE_MODEL,
    GEMINI_NANO_BANANA_3_IMAGE_MODEL,
    generateImageWithImagen,
    generateImageWithReferences,
    refineStoryboardPromptForContinuity,
    shouldUsePreviousShotContext,
} from '../services/geminiService';
import { isGeminiEmbedding2Configured } from '../services/geminiEmbeddingService';
import { castFitsShot, withoutCastIdentityCopies, withoutOffCastCharacters } from '../utils/shotCast';
import { describeLocationView, pickReferenceAngleForYaw, pickReferenceImageForYaw, yawDistance } from '../utils/environmentAngles';
import { fileToBase64, getBase64FromUrl } from '../utils/helpers';
import { SHOT_TYPE_PRESETS } from '../data/shotTypeData';
import { LIGHTING_PRESETS } from '../data/lightingData';
import {
    composeStoryboardPrompt,
    isGeminiStoryboardModel,
    keptReferenceUrls,
    previousShotChoice,
    storyboardOutputSize,
    storyboardPromptSuffix,
    storyboardSentInputs,
} from '../utils/storyboardImageReview';
import { adaptPromptForModel } from '../services/promptStyle';
import { isDrawThingsEditModel, probeDrawThings } from '../services/drawThingsService';
import { imagePriceTitle } from '../utils/imagePrices';
import { isRunwayImageModel, runwayImageRequestProblem } from '../services/runwayImageRequest';
import { excludableUrls, filmingTakeRecord, reviewPromptOverride, withTakeRecords } from '../utils/filmingReview';
import { generateImageWithRunway } from '../services/runwayService';
import {
    editImageWithFireRed,
    editImageWithQwen,
    editImageWithQwenMultiAngle,
    generateImageWithFlux,
    generateImageWithFlux2Turbo,
    generateImageWithFluxKlein,
    generateImageWithGptImage15,
    generateImageWithQwenImage,
    generateImageWithSeedream,
    generateImageWithSeedreamReferences,
    generateImageWithWan27ImagePro,
    generateImageWithZImage,
    generateImageWithZTurbo,
} from '../services/replicateService';
import {
    editImageWithFalFlux3,
    editImageWithFalGptImage2,
    editImageWithFalKrea3,
    editImageWithFalNanoBanana2,
    editImageWithFalSeedreamV5Pro,
    editImageWithFalWanV27Pro,
    generateImageWithFalFlux3,
    generateImageWithFalGptImage2,
    generateImageWithFalGrokImagine,
    generateImageWithFalIdeogramV4,
    generateImageWithFalKrea2,
    generateImageWithFalKrea3,
    generateImageWithFalNanoBanana2,
    generateImageWithFalQwenImageMax,
    generateImageWithFalSeedreamV5Lite,
    generateImageWithFalSeedreamV5Pro,
    generateImageWithFalWanV27Pro,
    toFlux3Options,
} from '../services/falAiService';
import { generateImageWithHiggsfield, isHiggsfieldImageModel } from '../services/higgsfieldService';
import { generateImageWithGrok } from '../services/xaiService';
import { isGeminiImageOutcomeError } from '../utils/geminiImageResponse';
import { rememberStart } from '../state/store.ts';
import { askFilmingReview, filmingReviewScope, pendingReverseRendersRef } from './reviews.ts';
import {
    handleSuggestGeminiContextForShot,
    mergeShotContextReferences,
    upsertContinuityAutoRefineNote,
    upsertGeminiContinuityReviewNote,
} from './contextMemory.ts';
import { alignShotToConcept, buildContextReferencesFromConcept, findRefByName, matchesRefName } from './conceptMatch.ts';
import { getOutfitLabelsForShot, resolveOutfitSelectionsForShot, resolveShotCharacterViews, resolveShotReferenceImages } from './wardrobe.ts';
import { formatShotLabel } from './scenes.ts';
import { projectImagePrice } from './referenceModels.ts';
import { hub, setSkipImageReview } from './state.ts';
import { editImageReview, editMultiAngleImages } from './referenceRender.ts';
import { generateWithLocalImageModel, renderMachgenImage, renderQwenImage21 } from './editModels.ts';
import { generateReferenceAngleForYaw, handleRunGeminiContinuityReview } from './continuity.ts';
import { handleError, pushUiStatus, setError } from './status.ts';
import { applyShotVersion, buildVersionList } from './versions.ts';
import {
    angleModelLabel,
    assertImageModelCanRun,
    isLocalImageModel,
    pickAutoReferenceModel,
    REFERENCE_MODEL_LABELS,
    resolveModelAspectRatio,
    seedreamVersionOf,
    STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS,
} from './models.ts';
import { CAMERA_PRESETS, LENS_PRESETS } from './prompts/presets.ts';
import { buildAspectRatioPromptHint, resolveLightingPresetId, resolveShotTypePresetId } from './prompts/style.ts';
import { formatCameraAngleHintFromAngles } from './prompts/references.ts';
import { applyCinemascopeCrop } from './images.ts';
import { projectStore } from '../project/session.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getStylePrompt } from './personas.ts';
import { getSeedreamSize } from './filmingSettings.ts';
import { reviewDirectImage, runPaidImages } from './paidImages.ts';

/**
 * One storyboard image. `review` (a user's click) opens "What will be sent" first (#33): model
 * (Auto's pick pinned), final text, references with ticks, output and the paid images it may
 * cost. Gemini's helpers (previous shot, context memory) are suggestions there; nothing they
 * decide is saved unless the image is generated. Batches and agents never open a panel.
 */
export const handleGenerateShotImage = async (
    shotNumber: number,
    opts: { review?: boolean; carried?: { excludedUrls: string[]; model: ReferenceImageModel } } = {},
): Promise<StoryboardImageOutcome> => {
    const {
        referenceImageModel,
        useGeminiContextMemory,
        cameraPresetId,
        lensPresetId,
        referenceAspectRatio,
        useStoryboardContinuityAutoRefine,
        skipImageReview,
        imageSize,
        referenceLoraUrl,
        referenceLoraScale,
    } = hub.get();
    const { storyBible, references, shotPrompts } = projectStore.get();
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const stylePrompt = getStylePrompt();
    const seedreamSize = getSeedreamSize();
    const asStarted = rememberStart();
    // The shot as it is now (a batch may start it after its summary was approved).
    const shot = latestShotsRef.current.find(s => s.shot === shotNumber);
    if (!shot) return { status: 'failed', error: `Shot ${shotNumber} was not found.` };

    setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isGenerating: true, isEditing: false } : s));
    // The project this render belongs to: a review is not opened or approved after a switch.
    const reviewScopeAtStart = filmingReviewScope.current;
    // The project session now, for paid tasks this render starts (#35 review).
    const jobScope = providerJobs.scope();
    // The ref alone misses a switch made after leaving Project Hub; App's session check does not.
    const sameProject = () => filmingReviewScope.current === reviewScopeAtStart && (isProjectSessionCurrent?.() ?? true);
    // After a project switch the shot number belongs to another project: it is not touched (#33).
    const stopGenerating = () => {
        if (sameProject()) setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isGenerating: false } : s));
    };
    let geminiHelpersRan = false;

    try {
        // Before the paid context helpers below: stop when the storyboard model cannot run.
        assertImageModelCanRun(referenceImageModel, REFERENCE_MODEL_LABELS[referenceImageModel]);
        // The shot before this one on screen (not the next-lower shot number).
        const previousShot = previousInScreenOrder(latestShotsRef.current, shotNumber) || undefined;
        let usePreviousShotContext = shot.usePreviousShotContext;
        let previousShotReason = shot.previousShotContextReason;

        if (previousShot?.imageUrl && usePreviousShotContext === undefined) {
            geminiHelpersRan = true;
            try {
                const decision = await shouldUsePreviousShotContext({
                    script: storyBible.script,
                    previousShot: {
                        description: previousShot.description,
                        prompt: previousShot.prompt,
                        environment: previousShot.environment
                    },
                    currentShot: {
                        description: shot.description,
                        prompt: shot.prompt,
                        environment: shot.environment
                    }
                });
                // A suggestion: saved on the shot only when the image is generated (#33).
                usePreviousShotContext = decision.usePreviousShot;
                previousShotReason = decision.reason;
            } catch (error) {
                console.warn('Continuity check failed, skipping previous shot context.', error);
            }
        }

        let geminiContextReferences: NonNullable<ShotPrompt['contextReferences']> = [];
        if (useGeminiContextMemory && isGeminiEmbedding2Configured()) {
            geminiHelpersRan = true;
            try {
                const contextResult = await asStarted(() => handleSuggestGeminiContextForShot(shotNumber, { persist: false }));
                geminiContextReferences = contextResult.suggestions || [];
            } catch (contextError) {
                console.warn(`Gemini Context Memory failed for shot ${shotNumber}.`, contextError);
            }
        }

        const effectiveShot = {
            ...shot,
            usePreviousShotContext,
            previousShotContextReason: previousShotReason,
            contextReferences: mergeShotContextReferences(shot.contextReferences, geminiContextReferences),
        };

        const alignedShot = alignShotToConcept(effectiveShot, references);
        const outfitSelectionResult = asStarted(() => resolveOutfitSelectionsForShot(shot, alignedShot));
        const outfitSelections = outfitSelectionResult.selections;
        // The automatic outfit pick is saved with the generated image, not before the review (#33).
        const autoContextReferences = buildContextReferencesFromConcept(alignedShot, references);

        // Merge manual and auto references unique by ID
        // Saved Context References that name a character outside the shot's cast are not sent.
        const manualReferences = withoutOffCastCharacters(effectiveShot.contextReferences, references, alignedShot.characters);
        const mergedReferences = [...manualReferences];
        const seenIds = new Set(manualReferences.map(r => r.id));

        autoContextReferences.forEach(ref => {
            if (!seenIds.has(ref.id)) {
                mergedReferences.push(ref);
                seenIds.add(ref.id);
            }
        });

        // The app's own identity copies of cast characters are not sent: Concept sends each one (#66).
        const contextReferences = withoutCastIdentityCopies(mergedReferences, references, alignedShot.characters);

        // We do NOT update setShotPrompts here to avoid populating the manual list automatically
        const activeRefs: ReferenceItem[] = [];
        const findActiveRefByName = (type: ReferenceItem['type'], name: string) =>
            findRefByName(references, name, (r) => Boolean(r.imageUrl) && r.type === type);
        const wardrobeLabels: string[] = [];

        // Match Characters
        alignedShot.characters.forEach(charName => {
            const ref = findActiveRefByName('character', charName);
            if (ref && !activeRefs.some(r => r.id === ref.id)) activeRefs.push(ref);
            if (ref?.outfits?.length) {
                const selectedOutfitId = outfitSelections?.[ref.id];
                const selectedOutfit = selectedOutfitId ? ref.outfits.find(outfit => outfit.id === selectedOutfitId) : null;
                if (selectedOutfit) {
                    const description = selectedOutfit.description ? ` - ${selectedOutfit.description}` : '';
                    wardrobeLabels.push(`${ref.name}: ${selectedOutfit.name}${description}`);
                }
            }
        });

        // Match Environment
        if (alignedShot.environment) {
            const envRef = findActiveRefByName('environment', alignedShot.environment);
            if (envRef && !activeRefs.some(r => r.id === envRef.id)) activeRefs.push(envRef);
        }

        // Match Products and Props
        if (alignedShot.products) {
            alignedShot.products.forEach(prodName => {
                const prodRef = findActiveRefByName('product', prodName) || findActiveRefByName('prop', prodName);
                if (prodRef && !activeRefs.some(r => r.id === prodRef.id)) activeRefs.push(prodRef);
            });
        }

        // Identity references go first so models that take only a few images keep the cast and the location.
        // Every image keeps a label, purpose and source for the review (#33).
        const referenceMeta = new Map<string, Omit<FilmingReviewImage, 'url' | 'kind'>>();
        const conceptKindPurpose: Record<string, string> = { character: 'Identity', outfit: 'Wardrobe', environment: 'Location', prop: 'Prop' };
        const orderedReferenceUrls: string[] = [];
        const pushReferenceUrl = (url: string | null | undefined, meta: Omit<FilmingReviewImage, 'url' | 'kind'>) => {
            if (!url || orderedReferenceUrls.includes(url)) return;
            orderedReferenceUrls.push(url);
            referenceMeta.set(url, meta);
        };
        asStarted(() => resolveShotReferenceImages(shot, alignedShot, outfitSelections)).forEach((item) => pushReferenceUrl(item.url, {
            label: item.label,
            purpose: conceptKindPurpose[item.kind] || 'Reference',
            source: 'Concept (shot cast, location, props)',
        }));
        // Prompt sentences that exist because of an image name its URL: unticking it drops them.
        const contextPromptBits: StoryboardPromptBit[] = [];

        // A reverse angle (camera turned ≥90° from the previous shot) must not copy the previous
        // frame's camera placement or background — that is what flipped reverse shots across the line.
        const isReverseOfPrevious = Boolean(previousShot && alignedShot.environment
            && previousShot.environment === alignedShot.environment
            && yawDistance(shot.cameraYaw ?? 0, previousShot.cameraYaw ?? 0) >= 90);
        let previousShotOffered = false;
        if (isReverseOfPrevious) {
            contextPromptBits.push({ text: 'Reverse angle: the camera faces the opposite way from the previous shot. Use the location image for this camera direction as the background, keep wardrobe, lighting and where everyone stands in the room, and follow this prompt for who is on the left and right of frame' });
        } else if (usePreviousShotContext && previousShot?.imageUrl && castFitsShot(alignShotToConcept(previousShot, references).characters, alignedShot.characters, references)) {
            previousShotOffered = true;
            pushReferenceUrl(previousShot.imageUrl, {
                label: `Shot ${asStarted(() => formatShotLabel(previousShot))} (previous shot)`,
                purpose: 'Continuity: lighting, time of day, camera placement',
                source: shot.usePreviousShotContext === undefined
                    ? `suggested by Gemini${previousShotReason ? `: ${previousShotReason}` : ''}`
                    : 'saved choice on the shot',
            });
            contextPromptBits.push({ text: 'Maintain continuity with the previous shot: match lighting, time of day, and camera placement.', url: previousShot.imageUrl });
        }
        // Close shots need the scene's geography: who kneels where, where the crowd stands.
        const establishingForRender = establishingShotOf(shotPrompts, shotNumber, (entry) => Boolean(entry.imageUrl));
        // Only when everyone it shows is in this shot: a wide of the cast would put them in an empty shot.
        if (establishingForRender?.imageUrl && establishingForRender.shot !== previousShot?.shot
            && castFitsShot(alignShotToConcept(establishingForRender, references).characters, alignedShot.characters, references)) {
            pushReferenceUrl(establishingForRender.imageUrl, {
                label: `Shot ${asStarted(() => formatShotLabel(establishingForRender))} (establishing wide)`,
                purpose: 'Scene geography: positions, postures, crowd, light',
                source: 'the scene\'s establishing shot',
            });
            contextPromptBits.push({ text: 'One reference image is the establishing wide shot of this scene: keep where everyone stands, sits or kneels, their postures, the crowd and the light consistent with it, but frame this shot as described', url: establishingForRender.imageUrl });
        }
        const shotEnvironmentRef = alignedShot.environment
            ? references.find((r) => r.type === 'environment' && r.imageUrl && matchesRefName(r.name, alignedShot.environment || ''))
            : undefined;
        // Image models follow the text over the image: say what the turned view shows.
        const locationViewText = shotEnvironmentRef ? describeLocationView(shotEnvironmentRef.name, pickReferenceAngleForYaw(shotEnvironmentRef, shot.cameraYaw)) : '';
        if (locationViewText) contextPromptBits.push({ text: locationViewText, url: pickReferenceImageForYaw(shotEnvironmentRef!, shot.cameraYaw) || undefined });

        const tagBuckets: Record<string, Array<{ text: string; url?: string }>> = {
            lighting: [],
            wardrobe: [],
            props: [],
            other: [],
        };
        if (wardrobeLabels.length > 0) {
            tagBuckets.wardrobe.push(...wardrobeLabels.map((text) => ({ text })));
        }

        const formatContextLabel = (ref: { name: string; purpose: string }) => {
            const name = ref.name?.trim() || 'Reference';
            const purpose = ref.purpose?.trim();
            return purpose ? `${name} - ${purpose}` : name;
        };
        const geminiSuggestedIds = new Set(geminiContextReferences.map((ref) => ref.id));
        const ownContextIds = new Set((shot.contextReferences || []).map((ref) => ref.id));

        for (const ref of contextReferences) {
            const tag = ref.tag || 'other';
            // The shot's own location always comes in as the view for its camera yaw, never its default view again.
            const isShotEnvironment = shotEnvironmentRef && (matchesRefName(shotEnvironmentRef.name, ref.name || '') || ref.imageUrl === shotEnvironmentRef.imageUrl);
            const url = isShotEnvironment
                ? pickReferenceImageForYaw(shotEnvironmentRef, shot.cameraYaw)
                : ref.imageUrl || (ref.name ? references.find(r => r.imageUrl && matchesRefName(r.name, ref.name))?.imageUrl : undefined);
            const suggested = geminiSuggestedIds.has(ref.id) && !ownContextIds.has(ref.id);
            pushReferenceUrl(url, {
                label: ref.name?.trim() || 'Reference',
                purpose: ref.purpose?.trim() || 'Context',
                source: suggested ? 'suggested by Gemini context memory' : ownContextIds.has(ref.id) ? 'the shot\'s Context References' : 'Concept match',
            });
            (tagBuckets[tag] || tagBuckets.other).push({ text: formatContextLabel(ref), url: url || undefined });
        }

        // The cast's Concept views come last, so a model's limit drops them before continuity images (#66).
        const characterViews = asStarted(() => resolveShotCharacterViews(alignedShot)).filter((view) => !orderedReferenceUrls.includes(view.url));
        characterViews.forEach((view) => pushReferenceUrl(view.url, { label: view.label, purpose: 'Identity · another angle', source: 'Concept (character views)' }));
        const tagOrder: Array<'lighting' | 'wardrobe' | 'props' | 'other'> = ['lighting', 'wardrobe', 'props', 'other'];
        const tagLabels: Record<'lighting' | 'wardrobe' | 'props' | 'other', string> = {
            lighting: 'Lighting references',
            wardrobe: 'Wardrobe references',
            props: 'Props references',
            other: 'Additional references',
        };
        for (const tag of tagOrder) {
            const items = tagBuckets[tag];
            if (items && items.length > 0) {
                contextPromptBits.push({ label: tagLabels[tag], entries: items });
            }
        }
        // Extra views of a character are the same person from another angle, never another person (#66).
        if (characterViews.length > 0) {
            contextPromptBits.push({
                label: 'Character views (the same person seen from another angle, not extra people)',
                entries: characterViews.map((view) => ({ text: view.label, url: view.url })),
            });
        }

        let poseData: { base64: string; mimeType: string } | undefined;
        if (shot.openPoseReferenceUrl) {
            poseData = await getBase64FromUrl(shot.openPoseReferenceUrl);
            contextPromptBits.push({ text: 'Match the pose from the provided OpenPose map for body position and limb angles.' });
        }

        let sketchData: { base64: string; mimeType: string } | undefined;
        if (shot.sketchUrl) {
            const res = await fetch(shot.sketchUrl);
            const blob = await res.blob();
            const base64 = await fileToBase64(new File([blob], 'sketch.png', { type: 'image/png' }));
            sketchData = { base64, mimeType: 'image/png' };
        }

        const cameraPreset = CAMERA_PRESETS.find(preset => preset.id === (shot.cameraPresetId || cameraPresetId));
        const lensPreset = LENS_PRESETS.find(preset => preset.id === (shot.lensPresetId || lensPresetId));
        const effectiveAspectRatio = lensPreset?.aspectRatioOverride || referenceAspectRatio;
        const modelAspectRatio = resolveModelAspectRatio(effectiveAspectRatio);
        const aspectRatioHint = buildAspectRatioPromptHint(effectiveAspectRatio, lensPreset?.aspectRatioHint);
        const cameraLensPrompt = [cameraPreset?.prompt, lensPreset?.prompt].filter(Boolean).join(', ');
        const shotYaw = shot.cameraYaw ?? 0;
        const shotPitch = shot.cameraPitch ?? 0;
        const angleHint = (shotYaw !== 0 || shotPitch !== 0)
            ? formatCameraAngleHintFromAngles(shotYaw, shotPitch)
            : '';
        const resolvedShotType = resolveShotTypePresetId(shot.shotTypePresetId) || shot.shotTypePresetId;
        const resolvedLighting = resolveLightingPresetId(shot.lightingPresetId) || shot.lightingPresetId;
        const shotTypePrompt = SHOT_TYPE_PRESETS.find((preset) => preset.id === resolvedShotType)?.prompt || '';
        const lightingPrompt = LIGHTING_PRESETS.find((preset) => preset.id === resolvedLighting)?.prompt || '';
        const directorAngleHint = shot.cameraAngle ? `camera angle: ${shot.cameraAngle}` : '';
        const visualTriggerHint = shot.visualTriggers && shot.visualTriggers.length > 0
            ? `visual triggers: ${shot.visualTriggers.join(', ')}`
            : '';
        const basePrompt = shot.continuityRefinedPrompt?.trim() || shot.prompt || shot.description || '';
        const buildStoryboardPrompt = (promptCore: string, excluded: readonly string[] = []) => composeStoryboardPrompt([
            stylePrompt,
            promptCore,
            shotTypePrompt,
            lightingPrompt,
            directorAngleHint,
            cameraLensPrompt,
            aspectRatioHint,
            angleHint,
            visualTriggerHint,
        ], contextPromptBits, excluded);
        // A prompt saved by an earlier self-refine pass is sent as it was saved.
        const firstPromptFor = (excluded: readonly string[]) => shot.continuityRefinedPrompt?.trim() || buildStoryboardPrompt(basePrompt, excluded);
        // The models are told about references by count, as in the render below.
        const referenceCountFor = (sentReferences: number) => sentReferences + (poseData && sketchData ? 1 : 0);
        // Auto's pick is made once, shown in the review and used for every pass (#33).
        const pinnedModel: ReferenceImageModel = opts.carried ? opts.carried.model : referenceImageModel === 'auto'
            ? pickAutoReferenceModel({ prompt: firstPromptFor([]), hasReferences: orderedReferenceUrls.length > 0 || Boolean(poseData || sketchData) })
            : referenceImageModel;
        const pinnedModelLabel = REFERENCE_MODEL_LABELS[pinnedModel] || pinnedModel;
        if (referenceImageModel === 'auto') console.info(`Auto model: ${pinnedModel}`);
        const shapeFor = (rawPrompt: string, sentReferences: number) => adaptPromptForModel(pinnedModel, rawPrompt, { kind: 'image', aspectRatio: effectiveAspectRatio, hasReferences: referenceCountFor(sentReferences) > 0 });
        const selfRefineAvailable = !opts.carried
            && useStoryboardContinuityAutoRefine
            && useGeminiContextMemory
            && isGeminiEmbedding2Configured();

        // The images in send order: pose map, sketch, then references.
        const compositionItems: FilmingReviewImage[] = [
            ...(poseData && shot.openPoseReferenceUrl ? [{ url: shot.openPoseReferenceUrl, label: 'Pose map', purpose: 'Body position and limb angles', kind: 'composition' as const }] : []),
            ...(sketchData && shot.sketchUrl ? [{ url: shot.sketchUrl, label: 'Sketch', purpose: 'Composition', kind: 'composition' as const }] : []),
        ];
        const reviewReferences: FilmingReviewImage[] = orderedReferenceUrls.map((url) => ({ url, kind: 'reference' as const, ...(referenceMeta.get(url) || { label: 'Reference', purpose: 'Reference' }) }));
        const suffixFor = (kind: StoryboardSuffixKind, referenceCount: number) => storyboardPromptSuffix(kind, { inputCount: compositionItems.length + referenceCount, hasComposition: compositionItems.length > 0, poseMap: Boolean(poseData) });
        // Exactly what the model branch below sends: which images, and the text with its suffix.
        // Draw Things: asked once, so the review, the render and the record agree on what it gets.
        const drawThingsEdit = pinnedModel === 'draw-things' && !(poseData || sketchData)
            ? isDrawThingsEditModel((await probeDrawThings()).model)
            : false;
        const planFor = (excluded: readonly string[]) => storyboardSentInputs(pinnedModel, [...compositionItems, ...reviewReferences.filter((image) => !excluded.includes(image.url))], compositionItems.length, { drawThingsEdit });
        // The text does not name an image the model's limit leaves out (views, previous shot…; #66).
        const notSentFor = (excluded: readonly string[]) => {
            const sent = new Set(planFor(excluded).sent.map((image) => image.url));
            return [...excluded, ...orderedReferenceUrls.filter((url) => !excluded.includes(url) && !sent.has(url))];
        };
        const textFor = (excluded: readonly string[]) => {
            const kept = keptReferenceUrls(orderedReferenceUrls, excluded).length;
            return shapeFor(firstPromptFor(notSentFor(excluded)), kept) + suffixFor(planFor(excluded).suffix, kept);
        };

        let excludedUrls: string[] = opts.carried ? [...opts.carried.excludedUrls] : [];
        let exactText: string | null = null;
        if (opts.review && !opts.carried && !skipImageReview) {
            const plan = planFor([]);
            const images: FilmingReviewImage[] = [...compositionItems, ...reviewReferences];
            const priceFor = (excluded: readonly string[]) => asStarted(() => projectImagePrice(pinnedModel, effectiveAspectRatio, planFor(excluded).sent.length));
            const suggestedCount = reviewReferences.filter((image) => /suggested by Gemini/.test(image.source || '')).length;
            const request: FilmingReviewRequest = {
                variant: 'image',
                output: `${effectiveAspectRatio} · ${storyboardOutputSize(pinnedModel, imageSize, plan.sent.length > 0, effectiveAspectRatio)} · 1 image`,
                outputFor: (excluded) => `${effectiveAspectRatio} · ${storyboardOutputSize(pinnedModel, imageSize, planFor(excluded).sent.length > 0, effectiveAspectRatio)} · 1 image`,
                shotLabel: asStarted(() => formatShotLabel(shot)),
                requestedModel: referenceImageModel,
                model: pinnedModel,
                modelLabel: pinnedModelLabel,
                durationSeconds: 0,
                prompt: textFor([]),
                promptFor: textFor,
                sentFor: (excluded) => planFor(excluded).sent.map((image) => image.url),
                images,
                motionReferences: [],
                boundElements: [],
                extraPasses: selfRefineAvailable ? STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1 : 0,
                // The provider's list price (#34, #39): per image, plus what its references add.
                costPerTake: priceFor([])?.label ?? null,
                costTitle: imagePriceTitle(priceFor([])),
                // What Runway would refuse (too long, no reference for Gen-4 Turbo) stops here (#34).
                problemFor: isRunwayImageModel(pinnedModel)
                    ? (excluded, text) => runwayImageRequestProblem({ model: pinnedModel as RunwayImageModelId, prompt: text, referenceCount: planFor(excluded).sent.length })
                    : undefined,
                costFor: (excluded) => priceFor(excluded)?.label ?? null,
                notes: [
                    plan.limitNote || '',
                    // Fixed text the app adds between the images (generateImageWithReferences).
                    isGeminiStoryboardModel(pinnedModel) && plan.sent.length > 0 ? 'Gemini also reads two fixed labels before the images: "Use the following image as a strict Composition Reference (Sketch)…" (with a sketch or pose map) and "Use the following images as Style/Character/Environment/Product References:".' : '',
                    suggestedCount > 0 ? `${suggestedCount} reference${suggestedCount === 1 ? ' was' : 's were'} suggested by Gemini (marked "suggested"). Untick any you don't want; nothing is saved to the shot unless you generate.` : '',
                    geminiHelpersRan ? 'Gemini already checked this shot to make these suggestions (small text and embedding calls on your Gemini key).' : '',
                    shot.continuityRefinedPrompt?.trim() ? 'This shot has a prompt saved by an earlier continuity self-refine; it is used as saved, so unticking a reference does not change the text.' : '',
                    selfRefineAvailable ? `Continuity self-refine is on: after this image, Gemini reviews it and may generate up to ${STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1} more paid images, and a reverse view of the location plus one more image (with these choices, without self-refine) when it finds the camera on the wrong side (Storyboard → Self-refine storyboard continuity).` : '',
                ].filter(Boolean),
            };
            // Another project opened while Gemini prepared the suggestions: no panel, nothing sent.
            if (!sameProject()) {
                return { status: 'cancelled' };
            }
            const decision = await askFilmingReview(request);
            if (!decision.approved || !sameProject()) {
                stopGenerating();
                return { status: 'cancelled' };
            }
            if (decision.dontAskAgain) setSkipImageReview(true);
            excludedUrls = excludableUrls(request, decision.excludedUrls);
            exactText = reviewPromptOverride(request, decision);
        }
        const sentReferenceUrls = keptReferenceUrls(orderedReferenceUrls, excludedUrls);
        const loadedReferences = (await Promise.all(sentReferenceUrls.map(async (url) => {
            try {
                return { url, data: await getBase64FromUrl(url) };
            } catch {
                return null;
            }
        }))).filter(Boolean) as Array<{ url: string; data: { base64: string; mimeType: string } }>;
        // A reference the approved plan sends could not be loaded: stop rather than send a different
        // set (another image would move up into the model's limit; #33).
        const approvedSent = new Set(planFor(excludedUrls).sent.map((image) => image.url));
        const failedUrls = sentReferenceUrls.filter((url) => !loadedReferences.some((entry) => entry.url === url) && approvedSent.has(url));
        if (failedUrls.length > 0) {
            const names = failedUrls.map((url) => referenceMeta.get(url)?.label || 'a reference').join(', ');
            throw new Error(`Could not load ${names}. Nothing was sent; untick it in the review or fix the image, then generate again.`);
        }
        const contextImages = loadedReferences.map((entry) => entry.data);
        const referenceImages = contextImages;
        const compositionData = poseData || sketchData;
        const supplementalReferences = poseData && sketchData
            ? [sketchData, ...referenceImages]
            : referenceImages;
        const qwenInputs = compositionData ? [compositionData, ...supplementalReferences] : supplementalReferences;
        const gptInputs = compositionData ? [compositionData, ...supplementalReferences] : supplementalReferences;
        const loraOptions = referenceLoraUrl.trim()
            ? { loraUrl: referenceLoraUrl.trim(), loraScale: Number.isFinite(referenceLoraScale) ? referenceLoraScale : 0.75 }
            : undefined;
        const currentWardrobeLabels = asStarted(() => getOutfitLabelsForShot({ ...alignedShot, outfitSelections }));
        const previousWardrobeLabels = previousShot ? asStarted(() => getOutfitLabelsForShot(previousShot)) : [];
        // An edited text is sent once as written, without self-refine (as in Filming).
        const shouldAutoRefineStoryboardContinuity = selfRefineAvailable && !exactText;
        // What this render sends (the per-model plan over the images that loaded), for the record.
        const loadedUrls = new Set(loadedReferences.map((entry) => entry.url));
        const renderPlan = storyboardSentInputs(
            pinnedModel,
            [...compositionItems, ...reviewReferences.filter((image) => !excludedUrls.includes(image.url) && loadedUrls.has(image.url))],
            compositionItems.length,
            { drawThingsEdit },
        );
        const sentImagesForRecord: FilmingReviewImage[] = renderPlan.sent;

        const renderStoryboardAttempt = async (rawPrompt: string, exact = false) => {
            const activeReferenceModel = pinnedModel;
            // Follows the model Auto picked, not the 'auto' setting.
            const modelToUse = activeReferenceModel === 'gemini-pro' ? 'gemini-3-pro-image' : 'gemini-3.1-flash-image';
            const fullPrompt = exact ? rawPrompt : shapeFor(rawPrompt, loadedReferences.length);
            const seedreamInputs = compositionData ? [compositionData, ...supplementalReferences] : supplementalReferences;
            // The suffix each edit model gets (storyboardPromptSuffix); an edited text is sent as written.
            const withSuffix = (kind: StoryboardSuffixKind) => (exact ? rawPrompt : fullPrompt + suffixFor(kind, loadedReferences.length));
            const seedreamPrompt = withSuffix('seedream');
            const wanInputs = qwenInputs.slice(0, 4);
            const wanPrompt = withSuffix('wan');
            const qwenPrompt = withSuffix('qwen');
            const fireRedPrompt = withSuffix('fireRed');
            const qwen2512Prompt = withSuffix('qwen2512');
            const gptImage2Prompt = withSuffix('gpt');

            let imageMedia: MediaItem;
            if (isRunwayImageModel(activeReferenceModel)) {
                // Runway text_to_image (#34): composition first, then the references, as the plan shows.
                imageMedia = await generateImageWithRunway({ model: activeReferenceModel, prompt: withSuffix(gptInputs.length ? 'gpt' : 'none'), aspectRatio: effectiveAspectRatio, size: imageSize, references: gptInputs, scope: jobScope });
            } else if (activeReferenceModel === 'qwen-2512') {
                const baseImage = qwenInputs[0];
                imageMedia = await generateImageWithQwenImage(qwen2512Prompt, modelAspectRatio, baseImage);
            } else if (activeReferenceModel === 'qwen-max-fal') {
                imageMedia = await generateImageWithFalQwenImageMax(fullPrompt, { aspectRatio: modelAspectRatio });
            } else if (activeReferenceModel === 'seedream-v5-lite-fal') {
                imageMedia = await generateImageWithFalSeedreamV5Lite(fullPrompt, { aspectRatio: modelAspectRatio });
            } else if (activeReferenceModel === 'seedream-v5-pro-fal' || activeReferenceModel === 'seedream-v55-fal') {
                imageMedia = await generateImageWithFalSeedreamV5Pro(fullPrompt, { version: seedreamVersionOf(activeReferenceModel), aspectRatio: modelAspectRatio, resolution: imageSize === '1K' ? '1K' : '2K', outputFormat: 'png' });
            } else if (activeReferenceModel === 'seedream-v5-pro-edit-fal' || activeReferenceModel === 'seedream-v55-edit-fal') {
                if (gptInputs.length === 0) {
                    imageMedia = await generateImageWithFalSeedreamV5Pro(fullPrompt, { version: seedreamVersionOf(activeReferenceModel), aspectRatio: modelAspectRatio, resolution: imageSize === '1K' ? '1K' : '2K', outputFormat: 'png' });
                } else {
                    const edited = await editImageWithFalSeedreamV5Pro(gptImage2Prompt, gptInputs.slice(0, 10), { version: seedreamVersionOf(activeReferenceModel), aspectRatio: modelAspectRatio, numOutputs: 1, outputFormat: 'png' });
                    if (!edited.length) {
                        throw new Error('Seedream Edit returned no images.');
                    }
                    imageMedia = edited[0];
                }
            } else if (isHiggsfieldImageModel(activeReferenceModel)) {
                imageMedia = await generateImageWithHiggsfield(activeReferenceModel, fullPrompt, { aspectRatio: effectiveAspectRatio });
            } else if (activeReferenceModel === 'krea-2-large-fal' || activeReferenceModel === 'krea-2-turbo-fal') {
                const kreaAspect = modelAspectRatio === '3:4' ? '4:5' : modelAspectRatio;
                imageMedia = await generateImageWithFalKrea2(fullPrompt, {
                    variant: activeReferenceModel === 'krea-2-large-fal' ? 'large' : 'turbo',
                    aspectRatio: kreaAspect,
                    styleReferences: activeReferenceModel === 'krea-2-large-fal' && gptInputs.length > 0 ? gptInputs.slice(0, 3) : undefined,
                });
            } else if (activeReferenceModel === 'ideogram-v4-fal') {
                imageMedia = await generateImageWithFalIdeogramV4(fullPrompt, { aspectRatio: modelAspectRatio, renderingSpeed: imageSize === '1K' ? 'TURBO' : 'QUALITY' });
            } else if (activeReferenceModel === 'krea-3-fal' || (activeReferenceModel === 'krea-3-edit-fal' && gptInputs.length === 0)) {
                imageMedia = await generateImageWithFalKrea3(fullPrompt, { aspectRatio: modelAspectRatio, variant: imageSize === '1K' ? 'jam' : 'berry' });
            } else if (activeReferenceModel === 'krea-3-edit-fal') {
                imageMedia = (await editImageWithFalKrea3(gptImage2Prompt, gptInputs.slice(0, 8), { aspectRatio: modelAspectRatio, variant: imageSize === '1K' ? 'jam' : 'berry' }))[0];
            } else if (activeReferenceModel === 'flux-3-fal' || (activeReferenceModel === 'flux-3-edit-fal' && gptInputs.length === 0)) {
                imageMedia = await generateImageWithFalFlux3(fullPrompt, toFlux3Options(effectiveAspectRatio, imageSize));
            } else if (activeReferenceModel === 'flux-3-edit-fal') {
                imageMedia = (await editImageWithFalFlux3(gptImage2Prompt, gptInputs.slice(0, 10), toFlux3Options(effectiveAspectRatio, imageSize)))[0];
            } else if (activeReferenceModel === 'qwen-multiangle' || activeReferenceModel === 'qwen-multiangle-fal') {
                if (qwenInputs.length === 0) {
                    throw new Error('Qwen Multi-Angle requires at least one reference or sketch image for storyboards.');
                }
                const falInputs = qwenInputs.slice(0, 4);
                const activeUsesFal = activeReferenceModel === 'qwen-multiangle-fal';
                const images = await asStarted(() => editMultiAngleImages(
                    qwenPrompt,
                    activeUsesFal ? falInputs : falInputs[0],
                    { numOutputs: 1, useFal: activeUsesFal }
                ));
                imageMedia = images[0];
            } else if (activeReferenceModel === 'qwen') {
                if (qwenInputs.length === 0) {
                    throw new Error('Qwen 2511 requires at least one reference or sketch image for storyboards.');
                }
                const [baseImage, ...extraImages] = qwenInputs;
                imageMedia = await editImageWithQwen(qwenPrompt, baseImage, {
                    aspectRatio: modelAspectRatio,
                    extraImages,
                });
            } else if (activeReferenceModel === 'gpt-image-2-fal-t2i') {
                imageMedia = await generateImageWithFalGptImage2(fullPrompt, {
                    aspectRatio: modelAspectRatio,
                    numOutputs: 1,
                    quality: 'high',
                    outputFormat: 'png',
                });
            } else if (activeReferenceModel === 'gpt-image-2-fal') {
                if (gptInputs.length === 0) {
                    throw new Error('GPT Image 2 needs at least one reference, sketch, pose, or previous-shot image for storyboard generation.');
                }
                const edited = await editImageWithFalGptImage2(gptImage2Prompt, gptInputs.slice(0, 4), {
                    aspectRatio: modelAspectRatio,
                    numOutputs: 1,
                    quality: 'high',
                    outputFormat: 'png',
                });
                if (!edited.length) {
                    throw new Error('FAL GPT Image 2 returned no storyboard images.');
                }
                imageMedia = edited[0];
            } else if (activeReferenceModel === 'gpt-image-1.5') {
                imageMedia = await generateImageWithGptImage15(fullPrompt, modelAspectRatio, gptInputs);
            } else if (activeReferenceModel === 'grok-image') {
                imageMedia = await generateImageWithGrok(fullPrompt);
            } else if (activeReferenceModel === 'grok-image-fal') {
                imageMedia = await generateImageWithFalGrokImagine(fullPrompt, { aspectRatio: modelAspectRatio });
            } else if (activeReferenceModel === 'wan-2.7-image-pro') {
                imageMedia = await generateImageWithWan27ImagePro(
                    fullPrompt,
                    modelAspectRatio,
                    imageSize,
                    qwenInputs.length > 0 ? qwenInputs.slice(0, 9) : undefined
                );
            } else if (activeReferenceModel === 'wan-2.7-pro-fal') {
                if (wanInputs.length > 0) {
                    const edited = await editImageWithFalWanV27Pro(wanPrompt, wanInputs, {
                        aspectRatio: modelAspectRatio,
                        numOutputs: 1,
                    });
                    if (!edited.length) {
                        throw new Error('FAL WAN 2.7 Pro Edit returned no images.');
                    }
                    imageMedia = edited[0];
                } else {
                    imageMedia = await generateImageWithFalWanV27Pro(fullPrompt, { aspectRatio: modelAspectRatio });
                }
            } else if (activeReferenceModel === 'nano-banana-2-fal' || activeReferenceModel === 'nano-banana-21-fal') {
                const version = activeReferenceModel === 'nano-banana-21-fal' ? '2.1' : '2';
                const falInputs = compositionData ? [compositionData, ...supplementalReferences] : supplementalReferences;
                if (falInputs.length > 0) {
                    const edited = await editImageWithFalNanoBanana2(fullPrompt, falInputs, {
                        aspectRatio: modelAspectRatio,
                        resolution: imageSize,
                        numOutputs: 1,
                        version,
                    });
                    if (!edited.length) {
                        throw new Error(`FAL Nano Banana ${version} Edit returned no images.`);
                    }
                    imageMedia = edited[0];
                } else {
                    imageMedia = await generateImageWithFalNanoBanana2(fullPrompt, {
                        aspectRatio: modelAspectRatio,
                        resolution: imageSize,
                        version,
                    });
                }
            } else if (activeReferenceModel === 'qwen-image-21-fal') {
                // Sketch/pose first, then the shot's concept refs.
                imageMedia = await asStarted(() => renderQwenImage21(gptImage2Prompt, gptInputs, modelAspectRatio));
            } else if (activeReferenceModel === 'machgen-flux2-dev' || activeReferenceModel === 'machgen-hidream-o1') {
                imageMedia = await asStarted(() => renderMachgenImage(activeReferenceModel, activeReferenceModel === 'machgen-flux2-dev' ? gptImage2Prompt : fullPrompt, gptInputs, modelAspectRatio));
            } else if (isLocalImageModel(activeReferenceModel)) {
                // Draw Things' HTTP API takes one start image: the sketch/pose, or — when an edit model
                // (Kontext, Klein, Qwen Edit) is loaded and the shot has no sketch — its first concept ref.
                // ComfyUI edit models get the sketch plus every concept ref.
                let localInputs = compositionData ? [compositionData, ...supplementalReferences] : supplementalReferences;
                let asReference = false;
                if (activeReferenceModel === 'draw-things') {
                    asReference = !compositionData && supplementalReferences.length > 0 && drawThingsEdit;
                    localInputs = compositionData ? [compositionData] : asReference ? supplementalReferences.slice(0, 1) : [];
                }
                imageMedia = await asStarted(() => generateWithLocalImageModel(activeReferenceModel, asReference ? gptImage2Prompt : fullPrompt, modelAspectRatio, localInputs, { asReference }));
            } else if (activeReferenceModel === 'firered') {
                if (qwenInputs.length === 0) {
                    throw new Error('FireRed Edit requires at least one reference, sketch, pose, or previous-shot image for storyboards.');
                }
                imageMedia = await editImageWithFireRed(fireRedPrompt, qwenInputs, { aspectRatio: modelAspectRatio });
            } else if (activeReferenceModel === 'z-image') {
                imageMedia = await generateImageWithZImage(fullPrompt, modelAspectRatio, loraOptions);
            } else if (activeReferenceModel === 'flux-klein') {
                const baseImage = supplementalReferences[0];
                imageMedia = await generateImageWithFluxKlein(fullPrompt, modelAspectRatio, baseImage, loraOptions);
            } else if (activeReferenceModel === 'flux-2-turbo') {
                const baseImage = supplementalReferences[0];
                imageMedia = await generateImageWithFlux2Turbo(fullPrompt, modelAspectRatio, baseImage, loraOptions);
            } else if (activeReferenceModel === 'imagen') {
                // Text-only, as in Concept (before, Imagen fell through to Nano Banana).
                imageMedia = await generateImageWithImagen(fullPrompt, modelAspectRatio);
            } else if (activeReferenceModel === 'z-turbo') {
                // Text-only on Replicate, as in Concept.
                imageMedia = await generateImageWithZTurbo(fullPrompt, modelAspectRatio, loraOptions);
            } else if (activeReferenceModel === 'flux') {
                imageMedia = await generateImageWithFlux(fullPrompt, modelAspectRatio, loraOptions);
            } else if (activeReferenceModel === 'seedream') {
                if (seedreamInputs.length > 0) {
                    imageMedia = await generateImageWithSeedreamReferences(
                        seedreamPrompt,
                        seedreamInputs,
                        modelAspectRatio,
                        seedreamSize
                    );
                } else {
                    imageMedia = await generateImageWithSeedream(
                        fullPrompt,
                        modelAspectRatio,
                        seedreamSize
                    );
                }
            } else {
                imageMedia = await generateImageWithReferences(
                    fullPrompt,
                    // Gemini takes up to 14 images, the composition image included: the review plan's cut (#66).
                    isGeminiStoryboardModel(activeReferenceModel) ? supplementalReferences.slice(0, Math.max(0, 14 - (compositionData ? 1 : 0))) : supplementalReferences,
                    compositionData,
                    activeReferenceModel === 'nano-3' ? GEMINI_NANO_BANANA_3_IMAGE_MODEL : activeReferenceModel === 'nano-21' ? GEMINI_NANO_BANANA_21_IMAGE_MODEL : modelToUse,
                    { aspectRatio: modelAspectRatio, imageSize: imageSize }
                );
            }

            return {
                // The text the model read: the shaped prompt with its suffix, or the edited text as written.
                promptText: withSuffix(renderPlan.suffix),
                image: await applyCinemascopeCrop(imageMedia, effectiveAspectRatio),
            };
        };

        const reviewStoryboardAttempt = async (candidateUrl: string, candidatePrompt: string) => {
            if (!shouldAutoRefineStoryboardContinuity) return null;
            try {
                const nextShots = shotPrompts.map((entry) => (
                    entry.shot === shotNumber
                        ? {
                            ...entry,
                            ...alignedShot,
                            outfitSelections,
                            contextReferences,
                            usePreviousShotContext,
                            previousShotContextReason: previousShotReason,
                            prompt: candidatePrompt,
                            continuityRefinedPrompt: candidatePrompt !== (shot.prompt || shot.description || '') ? candidatePrompt : undefined,
                            imageUrl: candidateUrl,
                        }
                        : entry
                ));
                const result = await asStarted(() => handleRunGeminiContinuityReview([shotNumber], {
                    silent: true,
                    nextShots,
                    mode: 'storyboard',
                    excludedUrls,
                }));
                return result.shotReviews?.[0]?.review || null;
            } catch (reviewError) {
                console.warn(`Storyboard continuity review failed for shot ${shotNumber}.`, reviewError);
                return null;
            }
        };

        const attemptResults: Array<{
            promptText: string;
            /** What the provider reports it sent, when it differs from promptText. */
            /** The text before per-model shaping (a self-refine pass writes this). */
            rawPrompt: string;
            image: MediaItem;
            review: ShotContinuityReview | null;
            refinementSummary?: string;
        }> = [];

        // Another project opened while the references loaded (or before the agent's call): nothing is sent.
        if (!sameProject()) return { status: 'cancelled' };
        let promptText = exactText ?? firstPromptFor(notSentFor(excludedUrls));
        let bestAttemptIndex = -1;
        const totalAttempts = shouldAutoRefineStoryboardContinuity ? STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS : 1;

        for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
            // No further paid pass once another project is open (#33).
            if (attempt > 1 && !sameProject()) break;
            let rendered: Awaited<ReturnType<typeof renderStoryboardAttempt>>;
            try {
                rendered = await renderStoryboardAttempt(promptText, attempt === 1 && exactText !== null);
            } catch (passError) {
                if (!attemptResults.length) throw passError;
                // A self-refine pass that failed or is still running (a Runway task to collect in
                // Images) must not throw away the images already paid for (#35 review).
                // As an error, so the success line that follows does not hide where to collect it.
                setError(`Shot ${shotNumber}: self-refine pass ${attempt} did not finish (${passError instanceof Error ? passError.message : String(passError)}). The earlier image is kept.`);
                break;
            }
            // No Gemini review or rewrite for a render that finished after a project switch (#33).
            const review = sameProject() ? await reviewStoryboardAttempt(rendered.image.url, rendered.promptText) : null;
            attemptResults.push({ ...rendered, rawPrompt: promptText, review });

            const currentIndex = attemptResults.length - 1;
            const currentScore = review?.score ?? -1;
            const bestScore = bestAttemptIndex >= 0 ? (attemptResults[bestAttemptIndex].review?.score ?? -1) : -1;
            if (bestAttemptIndex === -1 || currentScore >= bestScore) {
                bestAttemptIndex = currentIndex;
            }

            if (!shouldAutoRefineStoryboardContinuity || !review || review.status === 'aligned' || attempt >= totalAttempts) {
                break;
            }

            // The review wants the reverse side of the location (180° rule): make sure that view
            // exists, point the shot at it and re-render once this render has finished.
            if (review.reverseAngle && alignedShot.environment && shot.cameraYaw !== review.reverseAngle.yaw) {
                const environmentRef = references.find((ref) => ref.type === 'environment' && matchesRefName(ref.name, alignedShot.environment || ''));
                // An unticked location is not used to make a reverse view (#33).
                const locationUnticked = Boolean(environmentRef) && [environmentRef!.imageUrl, ...(environmentRef!.multiAngleMeta || []).map((angle) => angle.url)]
                    .some((url) => Boolean(url) && excludedUrls.includes(url!));
                // Another project is open: nothing is queued for it (#33).
                if (environmentRef?.imageUrl && !locationUnticked && filmingReviewScope.current === reviewScopeAtStart) {
                    const yaw = review.reverseAngle.yaw;
                    try {
                        const hasView = (environmentRef.multiAngleMeta || []).some((angle) => angle.url && typeof angle.yaw === 'number' && yawDistance(angle.yaw, yaw) <= 45);
                        if (!hasView) await asStarted(() => generateReferenceAngleForYaw(environmentRef, yaw, review.reverseAngle.reason, { stillCurrent: sameProject }));
                        // The view took a while: no shot of another project is turned (#33).
                        if (!sameProject()) break;
                        setShotPrompts((prev) => prev.map((entry) => (entry.shot === shotNumber ? { ...entry, cameraYaw: yaw } : entry)));
                        pendingReverseRendersRef.current.set(shotNumber, { excludedUrls, model: pinnedModel, scope: reviewScopeAtStart });
                        attemptResults[currentIndex].refinementSummary = `Reverse angle (${yaw}°) of ${environmentRef.name}${hasView ? '' : ' generated'}; re-rendering.`;
                        break;
                    } catch (angleError) {
                        console.warn(`Reverse angle for shot ${shotNumber} failed.`, angleError);
                    }
                }
            }

            if (!sameProject()) break;
            try {
                const refinement = await refineStoryboardPromptForContinuity({
                    script: storyBible.script,
                    projectTitle: storyBible.title,
                    projectStyle: storyBible.selectedStyle,
                    currentPrompt: rendered.promptText,
                    shot: {
                        shot: alignedShot.shot,
                        description: alignedShot.description,
                        prompt: shot.prompt,
                        environment: alignedShot.environment,
                        characters: alignedShot.characters,
                        products: alignedShot.products,
                        wardrobe: currentWardrobeLabels,
                        contextReferences: contextReferences.map((ref) => ({
                            name: ref.name,
                            purpose: ref.purpose,
                            tag: ref.tag,
                        })),
                        usePreviousShotContext,
                    },
                    previousShot: previousShot
                        ? {
                            shot: previousShot.shot,
                            description: previousShot.description,
                            prompt: previousShot.prompt,
                            environment: previousShot.environment,
                            characters: previousShot.characters,
                            wardrobe: previousWardrobeLabels,
                        }
                        : null,
                    review,
                });

                attemptResults[currentIndex].refinementSummary = refinement.summary;
                const nextPrompt = refinement.refinedPrompt?.trim();
                if (!refinement.shouldRetry || !nextPrompt || nextPrompt === rendered.promptText.trim()) {
                    break;
                }
                promptText = nextPrompt;
            } catch (refinementError) {
                console.warn(`Continuity auto-refine failed for shot ${shotNumber}.`, refinementError);
                break;
            }
        }

        const bestAttempt = attemptResults[Math.max(0, bestAttemptIndex)];
        const attemptedUrls = attemptResults.map((entry) => entry.image.url);
        const refinementSummary = bestAttempt.review
            ? `Continuity Auto-Refine: ${bestAttempt.review.status} ${bestAttempt.review.score}% after ${attemptResults.length} pass${attemptResults.length === 1 ? '' : 'es'}. ${bestAttempt.refinementSummary || bestAttempt.review.summary}`
            : attemptResults.length > 1
                ? `Continuity Auto-Refine: completed ${attemptResults.length} passes without a review score.`
                : '';

        // Finished after another project was opened: never written onto a shot or into the Library
        // of the project now open (as App does for late paid work), only reported (#33).
        if (!sameProject()) {
            console.warn(`[storyboard] shot ${shotNumber}: ${attemptResults.length} image(s) finished after another project was opened; not added.`, attemptResults.map(({ image }) => image.url));
            pushUiStatus(`A storyboard image of the project you left (shot ${asStarted(() => formatShotLabel(shot))}) finished after the switch: it was not added to this project.`);
            return { status: 'cancelled' };
        }

        setShotPrompts(prev => prev.map(s => {
            if (s.shot !== shotNumber) return s;
            const nextVersions = buildVersionList(s.imageVersions, s.imageUrl);
            attemptedUrls.forEach((url) => {
                if (!nextVersions.includes(url)) {
                    nextVersions.push(url);
                }
            });
            // Saved only when a self-refine pass wrote the image's prompt (#33): the shaped text of a
            // plain render, a review edit or a render without some references must not stick.
            const nextPrompt = bestAttemptIndex > 0 ? bestAttempt.rawPrompt : s.continuityRefinedPrompt;
            const nextNotes = bestAttempt.review
                ? upsertGeminiContinuityReviewNote(
                    s.analysisNotes,
                    `Gemini Continuity Review (${bestAttempt.review.model || 'gemini'}): ${bestAttempt.review.summary}`,
                )
                : (s.analysisNotes || []).filter((entry) => !entry.startsWith('Gemini Continuity Review'));
            // What each image sent (#33); Gemini's suggestions are not saved into the shot's own
            // Context References, and the previous-shot choice is saved only when it was offered.
            const previousChoice = previousShotChoice(previousShot?.imageUrl, previousShotOffered, excludedUrls);
            const records = attemptResults.map((entry, index): [string, FilmingTakeRecord] => [entry.image.url, filmingTakeRecord({
                variant: 'image',
                at: new Date().toISOString(),
                model: pinnedModel,
                modelLabel: pinnedModelLabel,
                durationSeconds: 0,
                prompt: entry.promptText,
                basePrompt: shot.prompt || '',
                pass: index + 1,
                ...(index === 0 && exactText !== null ? { exactText: true } : {}),
                images: sentImagesForRecord,
            })]);
            return {
                ...s,
                imageUrl: bestAttempt.image.url,
                imageVersions: nextVersions,
                selectedVersionIndex: nextVersions.indexOf(bestAttempt.image.url),
                generatedBy: pinnedModelLabel,
                imageRecords: withTakeRecords(s.imageRecords, records, nextVersions),
                ...(outfitSelectionResult.changed ? { outfitSelections } : {}),
                isGenerating: false,
                ...(previousChoice !== undefined ? { usePreviousShotContext: previousChoice, previousShotContextReason: previousShotReason } : {}),
                continuityRefinedPrompt: nextPrompt,
                continuityRefinementSummary: refinementSummary || undefined,
                continuityRefinementPasses: attemptResults.length,
                continuityReview: bestAttempt.review || undefined,
                analysisNotes: refinementSummary
                    ? upsertContinuityAutoRefineNote(nextNotes, refinementSummary)
                    : nextNotes,
            };
        }));

        if (attemptResults.length > 1) {
            if (bestAttempt.review) {
                pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))} auto-refined to ${bestAttempt.review.score}% continuity after ${attemptResults.length} passes.`);
            } else {
                pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))} ran ${attemptResults.length} continuity refinement passes.`);
            }
        }
        return { status: 'generated' };
    } catch (e) {
        console.error(e);
        stopGenerating();
        const msg = e instanceof Error ? e.message : String(e);
        if (!isGeminiImageOutcomeError(e) && (msg.includes('403') || msg.includes('PERMISSION_DENIED'))) {
            handleError(e);
        } else if (msg.includes('Nothing was sent') || msg.includes('Qwen 2511') || msg.includes('Qwen Multi-Angle') || msg.includes('Qwen Image Max') || msg.includes('FireRed')) {
            setError(msg);
        } else {
            setError(`Failed to generate shot: ${msg}. Try removing complex references or sketching simpler composition.`);
        }
        return { status: 'failed', error: msg };
    }
};

export const handleRegenerateShotAngle = async (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const { cameraPresetId, lensPresetId, referenceAspectRatio } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const stylePrompt = getStylePrompt();
    const asStarted = rememberStart();
    await runPaidImages(`shot-angle:${shotNumber}`, async (sameProject) => {
        const shot = shotPrompts.find(s => s.shot === shotNumber);
        if (!shot?.imageUrl) {
            setError('Generate or upload a storyboard frame before adjusting the angle.');
            return;
        }
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isAngleGenerating: true } : s));
        try {
            const cameraPreset = CAMERA_PRESETS.find(preset => preset.id === (shot.cameraPresetId || cameraPresetId));
            const lensPreset = LENS_PRESETS.find(preset => preset.id === (shot.lensPresetId || lensPresetId));
            const effectiveAspectRatio = lensPreset?.aspectRatioOverride || referenceAspectRatio;
            const aspectRatioHint = buildAspectRatioPromptHint(effectiveAspectRatio, lensPreset?.aspectRatioHint);
            const cameraLensPrompt = [cameraPreset?.prompt, lensPreset?.prompt].filter(Boolean).join(', ');
            const yaw = shot.cameraYaw ?? 0;
            const pitch = shot.cameraPitch ?? 0;
            const angleHint = formatCameraAngleHintFromAngles(yaw, pitch);
            const keepEverything = shot.angleKeepEverything ?? true;
            const preservationHint = keepEverything
                ? 'Use the input image as the base. Preserve subject identity, wardrobe, lighting, background, and props. Only change the camera angle and framing.'
                : 'Use the input image as the base. Match the new camera angle while keeping the main subject recognizable. You may adapt background and framing as needed.';
            const anglePrompt = [
                stylePrompt,
                shot.prompt,
                cameraLensPrompt,
                aspectRatioHint,
                angleHint,
                preservationHint
            ].filter(Boolean).join('. ');

            const approved = await asStarted(() => reviewDirectImage(editImageReview({
                subject: `Shot ${formatShotLabel(shot)} · new camera angle`,
                requestedModel: 'qwen-multiangle',
                model: 'qwen-multiangle',
                aspectRatio: effectiveAspectRatio,
                images: [{ url: shot.imageUrl, label: 'Storyboard frame', purpose: 'The angle is made from it', kind: 'composition' }],
                prompt: () => anglePrompt,
                ownText: 'The shot\'s frame prompt',
            })));
            if (!approved) {
                setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isAngleGenerating: false } : s));
                return;
            }
            const baseImage = await getBase64FromUrl(shot.imageUrl);
            const images = await editImageWithQwenMultiAngle(approved.text, baseImage, { numOutputs: 1 });
            const updated = await applyCinemascopeCrop(images[0], effectiveAspectRatio);
            setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? {
                ...s,
                ...applyShotVersion(s, updated.url, angleModelLabel('qwen-multiangle')),
                isAngleGenerating: false
            } : s));
        } catch (e) {
            setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, isAngleGenerating: false } : s));
            throw e;
        }
    });
};
