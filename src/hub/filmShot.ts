import type { MediaItem, ShotContinuityReview, ShotPrompt } from '../types';
import type { LabelledFilmingImage, ShotFilmingReference } from '../utils/filmingShotReferences';
import type { RunwayImageMode } from '../services/runwayVideoRequest';
import type { AudioReference } from '../utils/audioReferences';
import type { FilmingReviewImage, FilmingReviewRequest, FilmingTakeRecord } from '../utils/filmingReview';
import type { RunwayVideoModelId } from '../services/runwayVideoModels';
import type { FalMinimaxH3AspectRatio } from '../services/falAiService';
import type { FilmingVideoModel } from './models.ts';
import { shotAlreadyFilmingMessage } from '../utils/shotFilmingGuard';
import { hasUncollectedRunwayTake, removeRunwayPendingTask, runwayTasksInFlight } from '../utils/runwayPendingTasks';
import { liveVideoHostEnv } from '../services/modelAvailability';
import { AUTO_VIDEO_FALLBACKS, autoVideoModelPool, resolveVideoModelHost } from '../utils/videoModelHosts';
import { withoutShutDownVeo } from '../utils/geminiVeo';
import {
    attachedAudioNames,
    GEMINI_OMNI_FLASH_MODEL,
    GEMINI_OMNI_MAX_IMAGES,
    GEMINI_OMNI_MIX_NOTE,
    geminiOmniAspectOrDefault,
    geminiOmniAudioWarning,
    geminiOmniDuration,
    geminiOmniResolutionOrDefault,
    geminiOmniUnseenWarning,
} from '../services/geminiOmniVideo';
import { getGoogleModelProvider } from '../services/googleModelProvider';
import { filmingModelFlags } from '../utils/filmingShotSettings';
import { generateRunwayVideo, isRunwayVideoModel, RUNWAY_API_MODEL, runwayDraftTaskId, runwayHasDraft } from '../services/runwayVideoModels';
import { BURST_REFERENCE_VIDEO_MODELS } from '../services/burstFrame';
import { runwaySettingsProblem, shownRunwayAspectRatio } from '../services/runwayVideoOptions';
import { isGeminiEmbedding2Configured } from '../services/geminiEmbeddingService';
import { stripContinuityAnchorClauses, withoutCastIdentityCopies } from '../utils/shotCast';
import { generateMotionPromptForShot, generateVideoWithGeminiOmni, generateVideoWithVeo, refineFilmingPromptForContinuity } from '../services/geminiService';
import { promptStyleGuide } from '../services/promptStyle';
import { enabledExtraReferences, purposeForReference, renumberImageMentions, withoutDuplicateContent } from '../utils/filmingShotReferences';
import { fileToBase64, getBase64FromUrl } from '../utils/helpers';
import { isOfferableLibraryAudioUrl, isSendableReferenceImageUrl } from '../utils/libraryImages';
import { audioReferencePayloads, filmingModelTakesAudio, formatClipLength, isPublicHttpsUrl, planShotAudioReferences } from '../utils/audioReferences';
import { pickVideoModel } from '../utils/modelAutoSelect';
import { getFalVideoCatalogEntry, isFalCatalogVideoModel, pickCatalogAspect } from '../services/falVideoCatalog';
import { DOP_ENTRY, higgsfieldHostsVideoModel } from '../services/higgsfieldService';
import { runwayInputImageCount } from '../services/runwayVideoRequest';
import { excludableUrls, filmingTakeRecord, reviewPromptOverride, withoutExcluded, withTakeRecords } from '../utils/filmingReview';
import { generateVideoWithGrok } from '../services/xaiService';
import {
    generateVideoWithKling,
    generateVideoWithKlingMotionControl,
    generateVideoWithLtx,
    generateVideoWithLtx23Fast,
    generateVideoWithLtx23Pro,
    generateVideoWithLtxAudioToVideo,
    generateVideoWithPVideo,
    generateVideoWithSeedance,
    generateVideoWithWanI2V,
} from '../services/replicateService';
import {
    generateVideoWithFalCreatifyAurora,
    generateVideoWithFalGrokImagineI2V,
    generateVideoWithFalKlingO3,
    generateVideoWithFalKlingV3Image,
    generateVideoWithFalKlingV3Text,
    generateVideoWithFalMinimaxH3Reference,
    generateVideoWithFalPixverseC1Reference,
    generateVideoWithFalSeedance25Image,
    generateVideoWithFalSeedance25Reference,
    generateVideoWithFalSeedance25Text,
    generateVideoWithFalSeedanceImage,
    generateVideoWithFalSeedanceReference,
    generateVideoWithFalWanV27Image,
    generateVideoWithFalWanV27Text,
} from '../services/falAiService';
import { generateCatalogVideo } from '../services/videoCatalogRouter';
import { generateVideoWithMagi2 } from '../services/magi2Editor';
import { runFilmingAttempts } from '../utils/filmingAttempts';
import { filmingResultHolder } from '../utils/shotActivityFlags';
import { unsavedDeliveries } from '../utils/runwayTaskJournal';
import { takesOf, withVideoVersions } from '../utils/shotTakes';
import { rememberStart } from '../state/store.ts';
import { formatShotLabel, getPreviousShotMap } from './scenes.ts';
import { askFilmingReview } from './reviews.ts';
import { filmingCostLabel, filmingPriceTitle, resolveShotFilmingSettings, shotFilmingDurationSeconds } from './filmingSettings.ts';
import {
    composeShotFilmingPrompt,
    decorateShotPromptForModel,
    onScreenIn,
    resolveShotStartFrameUrl,
    selectShotFilmingImages,
    shotFilmsFromEndFrameOnly,
    shotSendsEndFrame,
} from './filming.ts';
import {
    applyFilmingAspectRatioToPrompt,
    buildFilmingAspectRatioGuidance,
    buildShotMotionPromptContext,
    buildShotVideoPromptContext,
    resolveFilmingDeliveryAspectRatio,
    resolveShotEffectiveAspectRatio,
} from './prompts/shotPromptText.ts';
import { buildShotStylePrompt } from './personas.ts';
import { buildKlingBindingsForShot, buildVeoElementsHintForShot, parseCsvList, parseKlingMultiPrompt } from './kling.ts';
import { handleSuggestGeminiFilmingContextForShot, upsertFilmingContinuityAutoRefineNote } from './contextMemory.ts';
import { alignShotToConcept } from './conceptMatch.ts';
import { getOutfitLabelsForShot, resolveShotFilmingReferences } from './wardrobe.ts';
import { pushUiStatus, setError } from './status.ts';
import { hub, setSkipFilmingReview } from './state.ts';
import { getDeliverToShots, getLatestShotsRef, getUpdatePendingTasks, runTrackedRunwayTask } from './runwayTasks.ts';
import { applyGeminiContinuityReviewToShots, handleRunGeminiContinuityReview } from './continuity.ts';
import { projectStore } from '../project/session.ts';
import { shotFilmingGuard } from './paidWork.ts';
import { FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS, FILMING_MODELS_WITH_OWN_REQUEST, FILMING_VIDEO_MODEL_OPTIONS, FILMING_VIDEO_MODELS } from './models.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

/**
 * Resolves true when the shot was filmed, false when nothing was started (no frame, the user
 * declined). A failed or cancelled render rejects, so Film all counts it as failed and stops on
 * Cancel, and agents get the error (review 6, M3); clicks show it with reportFilmError.
 */
/**
 * confirmUncollected: a user click (asks before re-paying an uncollected Runway take).
 * review: a user click on Film/Re-Film: the review panel opens before the paid render unless
 * "don't ask again" is set for the project. Batches and agents do not open it.
 */
export const handleGenerateShotVideo = async (shotNumber: number, opts: { confirmUncollected?: boolean; review?: boolean; omniWarningSeen?: boolean } = {}): Promise<boolean> => {
    const { shotPrompts, storyBible, references } = projectStore.get();
    const { useGeminiContextMemory, useFilmingContinuityAutoRefine, skipFilmingReview } = hub.get();
    const { projectPath } = app.get();
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const updatePendingTasks = getUpdatePendingTasks();
    const previousShotMap = getPreviousShotMap();
    const deliverToShots = getDeliverToShots();
    const asStarted = rememberStart();
    const shot = shotPrompts.find(s => s.shot === shotNumber);
    if (!shot) return false;
    // Re-Film, a double click or an agent while the shot is filmed would pay a second render (review 6, M2).
    if (shotFilmingGuard.has(shotNumber)) throw new Error(shotAlreadyFilmingMessage(formatShotLabel(shot)));
    const { isCurrent: sameProject, setMediaItemsInWholeHistory } = getSessionWriters();
    // The latest copy: a take accepted by Runway since this click's render (e.g. during a batch summary) counts.
    if (hasUncollectedRunwayTake(latestShotsRef.current.find((entry) => entry.shot === shotNumber) ?? shot)) {
        const question = `Shot ${formatShotLabel(shot)} already has a Runway take that is paid for but not collected yet (use Collect on the shot). Film it again anyway? Runway charges again.`;
        if (!opts.confirmUncollected) throw new Error(`Shot ${formatShotLabel(shot)} has a Runway take that is paid for but not collected yet. Collect it on the shot first; filming again would be charged again.`);
        if (!window.confirm(question)) return false;
    }
    // The shot's own model and settings from its Advanced window, else the toolbar's.
    const filming = resolveShotFilmingSettings(shot);
    const videoModel = filming.videoModel as FilmingVideoModel;
    // Fail before any paid step (motion prompt, context suggestions) when the model cannot run.
    {
        const modelEnv = liveVideoHostEnv();
        if (videoModel === 'auto') {
            autoVideoModelPool(withoutShutDownVeo(FILMING_VIDEO_MODELS.filter((id) => id !== 'auto' && id !== GEMINI_OMNI_FLASH_MODEL), getGoogleModelProvider()), modelEnv, AUTO_VIDEO_FALLBACKS as readonly FilmingVideoModel[]);
        } else {
            // Seedance 2.5 Omni with video/audio references always runs on fal (BytePlus takes those only as
            // hosted URLs); the references are known only later, so the fal route also passes here and
            // the provider guard in the service refuses the host actually used if it is off.
            const host = videoModel === 'seedance-2.5-omni-fal' && !resolveVideoModelHost(videoModel, modelEnv).available
                ? resolveVideoModelHost(videoModel, { ...modelEnv, byteDanceOnBytePlus: () => false })
                : resolveVideoModelHost(videoModel, modelEnv);
            if (!host.available) throw new Error(`${FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label || videoModel} cannot run: ${host.reason}. Nothing was sent.`);
        }
    }
    const {
        durationSeconds: videoDurationSeconds,
        ltxAspectRatio, ltxResolution, ltxFps, ltxCameraMotion, ltxGenerateAudio, ltxAudioResolution,
        pVideoAspectRatio, pVideoResolution, pVideoFps, pVideoDraftMode, pVideoPromptUpsampling,
        klingAspectRatio, klingGenerateAudio, klingShotType, klingNegativePrompt, klingCfgScale, klingVoiceIdsText, klingMultiPromptText, klingUseReferenceVideoForO3,
    } = filming;
    const { isKlingFalVideoModel, isTextOnlyVideoModel, requiresShotAudio, referenceImageLimit, filmsFromReferencesAlone } = filmingModelFlags(videoModel, filming);
    if (requiresShotAudio && !shot.voiceoverUrl) {
        throw new Error(`${FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label || 'This model'} requires a voiceover audio track for shot ${shot.shot}.`);
    }
    const burstReferences = shot.burstFrame?.prompt?.trim() ? (shot.burstFrame.references || []).filter((ref) => ref.imageUrl) : [];
    // A references-only burst has no start frame: the reference images carry the scene.
    const referenceImageUrl = resolveShotStartFrameUrl(shot);
    const burstFromReferences = !referenceImageUrl && burstReferences.length > 0;
    const needsStoryboardFrame = !(isTextOnlyVideoModel || videoModel === 'ltx-audio-to-video' || videoModel === GEMINI_OMNI_FLASH_MODEL || (isRunwayVideoModel(videoModel) && filmsFromReferencesAlone));
    if (burstFromReferences && !BURST_REFERENCE_VIDEO_MODELS.includes(videoModel) && !filmsFromReferencesAlone) {
        const message = `Burst Frame for shot ${shot.shot} has no start frame: pick a model that films from references (Seedance 2.5 Omni, MiniMax H3 Reference, PixVerse C1 Reference).`;
        setShotPrompts(prev => prev.map(s => s.shot === shotNumber ? { ...s, analysisNotes: [...(s.analysisNotes || []).filter((note) => !note.startsWith('Burst Frame')), message] } : s));
        throw new Error(message);
    }
    if (needsStoryboardFrame && !referenceImageUrl && !burstFromReferences && !shotFilmsFromEndFrameOnly(shot, filming)) return false;
    // Before the claim and any paid step (the motion prompt is written with Gemini first).
    const runwayProblem = runwaySettingsProblem(videoModel, filming.runwayImageMode, filming.runwayResolution as Parameters<typeof runwaySettingsProblem>[2]);
    if (runwayProblem) throw new Error(`Shot ${shot.shot}: ${runwayProblem} Nothing was sent.`);

    // Claimed in the same synchronous step as the check above (nothing is awaited in between).
    if (!shotFilmingGuard.claim(shotNumber)) throw new Error(shotAlreadyFilmingMessage(formatShotLabel(shot)));
    // Not an undo step: Undo must not clear it while the render runs (review 6, M4).
    updatePendingTasks(prev => prev.map(s => s.shot === shotNumber ? { ...s, isFilming: true } : s));
    // Runway tasks of this filming stay pending on the shot until their takes are on it (after
    // the review and refine passes), so a failure or a crash in between leaves them to collect
    // instead of losing a paid video (review 4, #9).
    const filmingTaskIds: string[] = [];
    // Burst Frame (Storyboard button): the prompt carries its own 20-shot list and is used verbatim, 5 s, no audio.
    const burstPrompt = shot.burstFrame?.prompt?.trim() || '';

    try {
        const shouldReviewFilmingContinuity = !burstPrompt && useGeminiContextMemory && isGeminiEmbedding2Configured();
        const shouldAutoRefineFilmingContinuity = shouldReviewFilmingContinuity && useFilmingContinuityAutoRefine;
        const previousShot = previousShotMap.get(shotNumber) || null;

        // Older versions saved the composed prompt back, so strip a stale "Continuity anchors" clause.
        let autoGeneratedPrompt = '';
        let motionPrompt = burstPrompt || stripContinuityAnchorClauses(shot.filmingContinuityRefinedPrompt?.trim() || shot.motionPrompt?.trim() || '');
        if (!motionPrompt) {
            motionPrompt = await generateMotionPromptForShot(
                storyBible.script,
                shot.shot,
                `${buildShotMotionPromptContext(shot)}\n\n${promptStyleGuide(videoModel, 'video')}`,
                buildShotStylePrompt(shot),
                buildFilmingAspectRatioGuidance(shot, filming),
                buildShotVideoPromptContext(shot, filming),
            );
            motionPrompt = motionPrompt.trim();
            const autoMotionPrompt = motionPrompt;
            autoGeneratedPrompt = motionPrompt;
            // Saved only into a field that is still empty (the user may have typed meanwhile).
            setShotPrompts((prev) => prev.map((s) => s.shot === shotNumber && !s.motionPrompt?.trim() ? { ...s, motionPrompt: autoMotionPrompt } : s));
        }

        const klingMultiPrompt = parseKlingMultiPrompt(klingMultiPromptText);
        const klingVoiceIds = parseCsvList(klingVoiceIdsText);
        const klingBindings = isKlingFalVideoModel
            ? await asStarted(() => buildKlingBindingsForShot(shot, filming))
            : { referenceImages: undefined, elements: undefined };
        const normalizedDurationSeconds = asStarted(() => shotFilmingDurationSeconds(shot, filming, burstPrompt ? 5 : Number(videoDurationSeconds) || 5));
        const klingNegative = klingNegativePrompt.trim();
        const normalizedKlingCfg = Number.isFinite(klingCfgScale) ? klingCfgScale : 0.5;
        const veoElementsHint = videoModel.startsWith('veo-') ? asStarted(() => buildVeoElementsHintForShot(shot, filming)) : '';
        // Gemini Omni Flash (#71): context memory adds no image without a review that shows it (Film all, agents),
        // and never turns a frames-only take into the undocumented mix of frames and references.
        const omniOwnImagesOnly = videoModel === GEMINI_OMNI_FLASH_MODEL && (!opts.review || skipFilmingReview
            || (Boolean(referenceImageUrl) && !asStarted(() => selectShotFilmingImages(shot, filming)).some((image) => !image.isStartFrame)));
        let filmingContextImageSuggestions: NonNullable<ShotPrompt['contextReferences']> = [];
        let filmingContextVideoSuggestions: Array<{ videoUrl: string; name: string; similarityScore?: number }> = [];
        if (shouldReviewFilmingContinuity && sameProject()) {
            try {
                const contextResult = await asStarted(() => handleSuggestGeminiFilmingContextForShot(shotNumber, { persist: false }));
                // A reference list edited in the Advanced window is final: no extra image picks.
                // Context memory's copies of cast characters are not sent: Concept sends them (#66).
                filmingContextImageSuggestions = shot.filmingReferences || omniOwnImagesOnly ? [] : withoutCastIdentityCopies(contextResult.imageSuggestions || [], references, alignShotToConcept(shot, references).characters);
                filmingContextVideoSuggestions = (contextResult.videoSuggestions || []).map((entry) => ({
                    videoUrl: entry.videoUrl,
                    name: entry.name,
                    similarityScore: entry.similarityScore,
                }));
            } catch (contextError) {
                console.warn(`Gemini Filming Context failed for shot ${shotNumber}.`, contextError);
            }
        }
        const filmingContinuityAnchors = Array.from(new Set([
            ...filmingContextImageSuggestions.map((ref) => ref.name).filter(Boolean),
            ...filmingContextVideoSuggestions.map((ref) => ref.name).filter(Boolean),
        ])).slice(0, 4);
        // The video prompt this take is composed from ("Reuse this prompt" on the take puts it back).
        const userBasePrompt = motionPrompt;
        if (!burstPrompt) motionPrompt = asStarted(() => composeShotFilmingPrompt(shot, filming, motionPrompt, filmingContinuityAnchors)).prompt;
        if (burstPrompt) motionPrompt = burstPrompt; // no persona, aspect, continuity or per-model reshaping
        // The composed prompt is not saved back: the shot's video prompt stays what the user wrote.
        const originalMotionPrompt = motionPrompt;

        // Ticked Context / Burst / Library references from the shot's list (Advanced edits respected).
        const shotExtraReferences: NonNullable<ShotPrompt["contextReferences"]> = enabledExtraReferences(asStarted(() => resolveShotFilmingReferences(shot)))
            .map((ref) => ({ id: ref.id, name: ref.label, purpose: purposeForReference(ref), imageUrl: ref.url }));
        const runtimeContextReferences = Array.from(
            new Map(
                [...shotExtraReferences, ...filmingContextImageSuggestions]
                    .filter((ref) => Boolean(ref.imageUrl))
                    .map((ref) => [`${ref.imageUrl}|${ref.name}`, ref])
            ).values()
        );
        // Kling element bindings, each with its image URL (the review can untick them): Concept
        // bindings first, then up to two film-time context references; four at most.
        type KlingBound = { name: string; url: string; payload: Awaited<ReturnType<typeof getBase64FromUrl>>; prompt: string };
        let klingBound: KlingBound[] = ('sources' in klingBindings && klingBindings.sources ? klingBindings.sources : []).map((source, index) => ({
            name: source.name,
            url: source.url,
            payload: klingBindings.referenceImages![index],
            prompt: klingBindings.elements![index].prompt,
        }));
        if (isKlingFalVideoModel && runtimeContextReferences.length > 0) {
            const runtimeKlingRefs = runtimeContextReferences.slice(0, 2);
            const runtimeKlingPayloads = await Promise.all(
                runtimeKlingRefs.map((ref) => getBase64FromUrl(ref.imageUrl!))
            );
            klingBound = [...klingBound, ...runtimeKlingRefs.map((ref, index) => ({
                name: ref.name || 'reference',
                url: ref.imageUrl!,
                payload: runtimeKlingPayloads[index],
                prompt: `Maintain continuity with ${ref.name || 'reference'}`,
            }))];
        }
        // One binding per image (a Concept image can also be a context pick).
        klingBound = klingBound.filter((item, index) => klingBound.findIndex((other) => other.url === item.url) === index).slice(0, 4);
        const klingBindingsOf = (items: KlingBound[]) => (items.length
            ? { referenceImages: items.map((item) => item.payload), elements: items.map((item) => ({ type: 'image' as const, prompt: item.prompt, image: item.payload })) }
            : { referenceImages: undefined, elements: undefined });
        let resolvedKlingBindings = klingBindingsOf(klingBound);
        const resolvedMotionReferenceUrl = shot.motionReferenceUrl || filmingContextVideoSuggestions[0]?.videoUrl;
        const resolvedMotionReferenceCandidates = Array.from(
            new Map(
                [
                    ...(resolvedMotionReferenceUrl ? [{
                        videoUrl: resolvedMotionReferenceUrl,
                        name: shot.motionReferenceUrl ? 'Manual motion reference' : 'Gemini-ranked motion reference',
                    }] : []),
                    ...filmingContextVideoSuggestions,
                ].map((entry) => [entry.videoUrl, entry])
            ).values()
        );
        const referencePayload = referenceImageUrl ? await getBase64FromUrl(referenceImageUrl) : undefined;
        const endFramePayload = shot.endFrameUrl ? await getBase64FromUrl(shot.endFrameUrl) : undefined;
        // The length the chosen model really makes (Auto may pick Gemini Omni Flash: at most 10 s between two frames, #22).
        const secondsFor = (model: string) => (model === GEMINI_OMNI_FLASH_MODEL
            ? geminiOmniDuration(normalizedDurationSeconds, Boolean(referencePayload) && asStarted(() => shotSendsEndFrame(shot, { ...filming, videoModel: model })))
            : normalizedDurationSeconds);
        // Only the project's own files, data/blob audio or a public https link: never any other file on this computer.
        const voiceoverPayload = !burstPrompt && shot.voiceoverUrl
            && (isOfferableLibraryAudioUrl(shot.voiceoverUrl, 'recent', projectPath) || isPublicHttpsUrl(shot.voiceoverUrl))
            ? await getBase64FromUrl(shot.voiceoverUrl) : undefined;
        // Labelled references: the shot's list (Concept cast, outfit, location, props, Context and
        // Burst references, or the Advanced window's edits) plus Gemini's suggestions for this take.
        const geminiReferences: ShotFilmingReference[] = filmingContextImageSuggestions
            .filter((ref) => ref.imageUrl)
            .map((ref) => ({ id: `gemini-${ref.id}`, url: ref.imageUrl!, label: ref.name || 'Continuity reference', role: 'other', purpose: ref.purpose || 'continuity', source: 'context' }));
        let labelledImages = asStarted(() => selectShotFilmingImages(shot, filming, geminiReferences));
        // Omni references (#71): the Library's rule for the open project, checked before anything is read (no
        // plain http or network address from a shared project file).
        const unsafeReference = videoModel === GEMINI_OMNI_FLASH_MODEL
            ? labelledImages.find((image) => !image.isStartFrame && !isSendableReferenceImageUrl(image.url, projectPath))
            : undefined;
        if (unsafeReference) throw new Error(`Reference image "${unsafeReference.label}" has an address that can't be sent. Remove it and add it again. Nothing was sent.`);
        let labelledPayloads = await Promise.all(labelledImages.map((image) => (
            referencePayload && image.url === referenceImageUrl ? referencePayload : getBase64FromUrl(image.url)
        )));
        // The images the prompt body numbers (#65): the list selected now (the generator saw the same
        // list). "Image N" in the body then follows what is finally sent in this run.
        const promptWrittenFor: Array<{ url: string; label: string }> = labelledImages;
        // Two URLs with the same picture are sent once (Runway drops the copy by content, also a copy
        // of a start frame sent beside the references), so no number counts an image not sent.
        const contentKey = <T extends { base64?: string } | undefined>(payload: T) => payload?.base64;
        const startSentApart = referencePayload && !labelledImages.some((image) => image.isStartFrame) ? contentKey(referencePayload) : undefined;
        const uniqueContent = withoutDuplicateContent(labelledImages, labelledPayloads, contentKey, [startSentApart]);
        labelledImages = uniqueContent.items;
        labelledPayloads = uniqueContent.payloads;
        // PixVerse C1 names its images (subject, background_N) instead of numbering them.
        const bodyFor = (modelPrompt: string, images: LabelledFilmingImage[]) => videoModel === 'pixverse-c1-reference-fal' ? modelPrompt : renumberImageMentions(modelPrompt, promptWrittenFor, images);
        // Reference audio (Runway, #58): the ticked clips this model and mode take; the review can untick more.
        // Auto sends none: the Advanced window cannot say which model Auto will pick. After a review,
        // only the clips it showed as sent and left ticked may go, never one it showed as not sent.
        let excludedAudioUrls: string[] = [];
        let approvedAudioUrls: string[] | null = null;
        // A Burst Frame prompt is sent verbatim without audio: no reference audio either.
        // `onlyUrls` limits the plan to clips already shown as sent (the review), before planning.
        const planAudio = (model: FilmingVideoModel, excludedUrls: string[], imageReferences: number, onlyUrls?: string[]) => planShotAudioReferences(
            (burstPrompt ? [] : shot.filmingAudioReferences || []).filter((clip) => !excludedUrls.includes(clip.url)
                && (!approvedAudioUrls || approvedAudioUrls.includes(clip.url)) && (!onlyUrls || onlyUrls.includes(clip.url))),
            videoModel === 'auto' ? 'auto' : model, filming.runwayImageMode as RunwayImageMode, imageReferences,
        );
        const sentAudioFor = (model: FilmingVideoModel) => planAudio(model, excludedAudioUrls, labelledImages.length);
        /** Clips the review approved that this request cannot send (fewer images, other model), or null. */
        const audioShortfall = (plan: ReturnType<typeof sentAudioFor>, expected: string[]) => {
            const missing = expected.filter((url) => !plan.sent.some((clip) => clip.url === url));
            if (missing.length === 0) return null;
            const clip = (shot.filmingAudioReferences || []).find((entry) => entry.url === missing[0]);
            const reason = clip ? plan.notSent[clip.id] : undefined;
            return `Reference audio ${clip?.label || ''} can't be sent${reason ? ` (${reason.replace(/^Not sent: /, '').replace(/\.$/, '')})` : ''}. Untick it or tick a reference image. Nothing was sent.`;
        };
        const isOmniReferenceModel = (model: string) => model === 'seedance-2.0-omni-fal' || model === 'seedance-2.5-omni-fal' || model === 'minimax-h3-reference-fal';
        // Auto picks only models with a key, and Motion Control only with a motion reference video.
        const resolveActiveVideoModel = (candidatePrompt: string): FilmingVideoModel => {
            if (videoModel !== 'auto') return videoModel;
            const autoPool = autoVideoModelPool(
                // Auto never picks Gemini Omni Flash (#22): it runs only when chosen.
                withoutShutDownVeo(FILMING_VIDEO_MODELS.filter((id) => id !== 'auto' && id !== GEMINI_OMNI_FLASH_MODEL), getGoogleModelProvider()),
                liveVideoHostEnv(),
                AUTO_VIDEO_FALLBACKS as readonly FilmingVideoModel[],
                resolvedMotionReferenceUrl ? [] : ['kling-v2.6-motion-control'],
            );
            return pickVideoModel({
                prompt: candidatePrompt,
                description: shot.description,
                characters: shot.characters,
                environment: shot.environment,
                products: (shot.products || []) as string[],
                hasStartFrame: Boolean(referencePayload),
                referenceCount: isOmniReferenceModel(videoModel) ? labelledImages.length : 0,
                durationSeconds: normalizedDurationSeconds,
            }, autoPool.pool, autoPool.fallback).model as FilmingVideoModel;
        };
        // The text a model reads: Veo and Grok get the element hint, the others the REFERENCE IMAGES map.
        const finalTextFor = (activeModel: string, modelPrompt: string, images: LabelledFilmingImage[] = labelledImages, audio: AudioReference[] = sentAudioFor(activeModel as FilmingVideoModel).sent) => (activeModel === 'grok-imagine-video' || activeModel.startsWith('veo-')
            ? decorateShotPromptForModel(activeModel, modelPrompt, { veoElementsHint, images: [] })
            : decorateShotPromptForModel(videoModel, bodyFor(modelPrompt, images), { images, audio, onScreen: asStarted(() => onScreenIn(shot)), endFrame: asStarted(() => shotSendsEndFrame(shot, filming)) }));
        // What a model's branch below actually sends besides the text: the review and the take
        // record both read this, so neither can list an image that is not sent (or miss one).
        const KLING_BINDING_BRANCHES = new Set<string>(['kling-v3-pro-t2v-fal', 'kling-o3-pro-fal', 'kling-v3-pro-i2v-fal']);
        const sentImagesFor = (model: FilmingVideoModel): FilmingReviewImage[] => {
            const flags = filmingModelFlags(model, filming);
            const startInLabels = labelledImages.some((image) => image.isStartFrame);
            // P-Video is listed as text-only but takes the start frame when there is one.
            // Grok (text) takes it only as a web URL.
            const takesStart = model === 'p-video' || (model === 'grok-imagine-video' ? /^https?:\/\//.test(referenceImageUrl || '') : !flags.isTextOnlyVideoModel);
            const sendsStart = Boolean(referenceImageUrl) && takesStart && !startInLabels;
            const sendsEnd = Boolean(shot.endFrameUrl) && (isRunwayVideoModel(model)
                ? asStarted(() => shotSendsEndFrame(shot, filming))
                : model === 'magi-2'
                    ? Boolean(referencePayload) && !shot.motionReferenceUrl
                    : asStarted(() => shotSendsEndFrame(shot, { ...filming, videoModel: model })) && (FILMING_MODELS_WITH_OWN_REQUEST.has(model) || !(isFalCatalogVideoModel(model) || higgsfieldHostsVideoModel(model))
                        // Catalog models take it only when they have an end-image field, with a start frame.
                        || Boolean((getFalVideoCatalogEntry(model) || (model === 'higgsfield-dop-lite' ? DOP_ENTRY : null))?.endField && referencePayload)));
            return [
                ...(sendsStart ? [{ url: referenceImageUrl!, label: 'start frame', purpose: 'composition, pose and the opening moment', kind: 'start' as const }] : []),
                ...labelledImages.map((image) => ({ url: image.url, label: image.label, purpose: image.purpose, kind: image.isStartFrame ? 'start' as const : 'reference' as const })),
                // Kling element bindings travel apart from the labelled images (fal Kling branches only).
                ...(isKlingFalVideoModel && KLING_BINDING_BRANCHES.has(model)
                    ? klingBound.filter((item) => !labelledImages.some((image) => image.url === item.url))
                        .map((item) => ({ url: item.url, label: item.name, purpose: 'Kling element binding', kind: 'reference' as const }))
                    : []),
                ...(sendsEnd ? [{ url: shot.endFrameUrl!, label: 'end frame', purpose: 'the final frame', kind: 'end' as const }] : []),
            ];
        };
        const sentMotionReferencesFor = (model: FilmingVideoModel): string[] => {
            if ((model === 'seedance-2.0-omni-fal' || model === 'seedance-2.5-omni-fal') && videoModel === model) return resolvedMotionReferenceCandidates.slice(0, 3).map((entry) => entry.name);
            if (model === 'kling-v2.6-motion-control' || (model === 'kling-o3-pro-fal' && klingUseReferenceVideoForO3)) return resolvedMotionReferenceCandidates.slice(0, 1).map((entry) => entry.name);
            if (model === 'magi-2' && shot.motionReferenceUrl) return ['Manual motion reference'];
            return [];
        };
        const preparePassPrompt = (prompt: string) => asStarted(() => applyFilmingAspectRatioToPrompt(prompt, shot, filming));
        const firstPassPrompt = preparePassPrompt(originalMotionPrompt);

        // Review before paying: built from the values the render below uses. An approved review
        // fixes the model: Auto does not pick again from an edited text or fewer references.
        let exactPromptOverride: string | null = null;
        let approvedModel: FilmingVideoModel | null = null;
        // Gemini Omni Flash takes no audio (#70): a shot that expects its own audio or lip-sync opens the
        // review even when it is turned off; without a review (agents, Film all) it is not sent unless the batch review showed it.
        const omniAudio = videoModel === GEMINI_OMNI_FLASH_MODEL ? attachedAudioNames(shot) : [];
        const omniWarningFor = (text: string) => (videoModel === GEMINI_OMNI_FLASH_MODEL ? geminiOmniAudioWarning({ attached: omniAudio, prompt: text }) : null);
        const omniWarning = omniWarningFor(finalTextFor(videoModel, firstPassPrompt));
        const reviewRequested = Boolean(opts.review) && (!skipFilmingReview || Boolean(omniWarning));
        const unseenWarning = geminiOmniUnseenWarning(omniWarning, reviewRequested || Boolean(opts.omniWarningSeen));
        if (unseenWarning) throw new Error(unseenWarning);
        if (reviewRequested) {
            const activeForReview = resolveActiveVideoModel(decorateShotPromptForModel(videoModel, firstPassPrompt, { images: labelledImages }));
            const reviewImages = sentImagesFor(activeForReview);
            const hasReferences = reviewImages.some((image) => image.kind === 'reference');
            const runwayImageCount = (images: FilmingReviewImage[]) => (isRunwayVideoModel(activeForReview)
                ? runwayInputImageCount(RUNWAY_API_MODEL[activeForReview as RunwayVideoModelId], filming.runwayImageMode as RunwayImageMode, {
                    hasStart: images.some((image) => image.kind === 'start'),
                    hasEnd: images.some((image) => image.kind === 'end'),
                    referenceCount: images.filter((image) => image.kind === 'reference').length,
                })
                : 0);
            // Gemini Omni Flash (#71): ticked references over its 6 images are named, not dropped in silence.
            const omniLeftOut = activeForReview === GEMINI_OMNI_FLASH_MODEL
                ? [...new Map([...asStarted(() => resolveShotFilmingReferences(shot)), ...geminiReferences]
                    .filter((ref) => ref.enabled !== false && ref.url && ref.url !== referenceImageUrl && !promptWrittenFor.some((image) => image.url === ref.url))
                    .map((ref) => [ref.url, ref.label])).values()]
                : [];
            const request: FilmingReviewRequest = {
                shotLabel: asStarted(() => formatShotLabel(shot)),
                requestedModel: videoModel,
                model: activeForReview,
                modelLabel: FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === activeForReview)?.label || activeForReview,
                durationSeconds: secondsFor(activeForReview),
                prompt: finalTextFor(activeForReview, firstPassPrompt),
                // Unticking a reference rewrites the REFERENCE IMAGES line the same way the render does.
                promptFor: (excludedUrls) => {
                    const images = labelledImages.filter((image) => image.isStartFrame || !excludedUrls.includes(image.url));
                    // Only clips shown as sent can go: unticking one never promotes a "Not sent" clip.
                    const shown = sentAudioFor(activeForReview).sent.map((clip) => clip.url);
                    const audio = planAudio(activeForReview, excludedUrls, images.length, shown).sent;
                    return finalTextFor(activeForReview, firstPassPrompt, images, audio);
                },
                images: reviewImages,
                // Unticking images can leave a clip without the reference image its model needs (Grok).
                problemFor: (excludedUrls) => {
                    const shown = sentAudioFor(activeForReview).sent.map((clip) => clip.url).filter((url) => !excludedUrls.includes(url));
                    const images = labelledImages.filter((image) => image.isStartFrame || !excludedUrls.includes(image.url)).length;
                    return audioShortfall(planAudio(activeForReview, excludedUrls, images, shown), shown);
                },
                audio: (() => {
                    const plan = sentAudioFor(activeForReview);
                    return (shot.filmingAudioReferences || []).filter((clip) => clip.enabled !== false)
                        .map((clip) => ({ url: clip.url, label: clip.label, length: formatClipLength(clip.durationSecs), notSent: plan.notSent[clip.id] }));
                })(),
                warningFor: omniWarningFor,
                motionReferences: sentMotionReferencesFor(activeForReview),
                boundElements: [],
                extraPasses: shouldAutoRefineFilmingContinuity ? FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1 : 0,
                costPerTake: asStarted(() => filmingCostLabel(activeForReview, filming, secondsFor(activeForReview), runwayImageCount(reviewImages), Boolean(burstPrompt))),
                costTitle: asStarted(() => filmingPriceTitle(activeForReview, filming, Boolean(burstPrompt))),
                costFor: (excludedUrls) => asStarted(() => filmingCostLabel(activeForReview, filming, secondsFor(activeForReview), runwayImageCount(reviewImages.filter((image) => image.kind !== 'reference' || !excludedUrls.includes(image.url))), Boolean(burstPrompt))),
                notes: [
                    ...(filmingContextImageSuggestions.length ? [`Context memory added ${filmingContextImageSuggestions.length} image${filmingContextImageSuggestions.length === 1 ? '' : 's'} for this take (marked "context memory").`] : []),
                    ...(filmingContinuityAnchors.length ? [`Continuity anchors added to the text: ${filmingContinuityAnchors.join(', ')}.`] : []),
                    ...(isKlingFalVideoModel && klingMultiPrompt?.length ? ['Kling multi-shot segments from the Advanced settings are sent as well; editing this text does not change them.'] : []),
                    ...(activeForReview === GEMINI_OMNI_FLASH_MODEL && hasReferences && referencePayload ? [`${GEMINI_OMNI_MIX_NOTE} Untick the references to send only the frames.`] : []),
                    ...(omniLeftOut.length ? [`Not sent, over the ${GEMINI_OMNI_MAX_IMAGES} images this model takes (frames included): ${omniLeftOut.join(', ')}.`] : []),
                    ...(hasReferences ? ['Unticking a reference also updates the reference images named in the text (unless you edited the text).'] : []),
                ],
            };
            // The project changed while this shot was prepared: nothing is filmed for the old one.
            const decision = sameProject() ? await askFilmingReview(request) : { approved: false as const };
            if (!decision.approved) {
                updatePendingTasks(prev => prev.map(s => s.shot === shotNumber ? { ...s, isFilming: false } : s));
                if (sameProject()) pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))}: filming cancelled, no video was rendered.`);
                return false;
            }
            if (decision.dontAskAgain) setSkipFilmingReview(true);
            approvedModel = activeForReview;
            exactPromptOverride = reviewPromptOverride(request, decision);
            const excluded = excludableUrls(request, decision.excludedUrls);
            approvedAudioUrls = sentAudioFor(activeForReview).sent.map((clip) => clip.url).filter((url) => !excluded.includes(url));
            excludedAudioUrls = excluded;
            const kept = withoutExcluded(labelledImages, labelledPayloads, excluded);
            labelledImages = kept.items;
            labelledPayloads = kept.payloads;
            klingBound = klingBound.filter((item) => !excluded.includes(item.url));
            resolvedKlingBindings = klingBindingsOf(klingBound);
        }
        const seedanceOmniImagePayloads = isOmniReferenceModel(videoModel) ? labelledPayloads : [];
        const seedanceOmniVideoPayloads = (videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal')
            ? await Promise.all(
                resolvedMotionReferenceCandidates
                    .slice(0, 3)
                    .map(async (entry) => getBase64FromUrl(entry.videoUrl))
            )
            : [];
        const pixverseReferencePayloads = videoModel === 'pixverse-c1-reference-fal'
            ? labelledPayloads.map((image, index) => ({
                refName: index === 0 ? 'subject' : `background_${index}`,
                type: index === 0 ? 'subject' as const : 'background' as const,
                image,
            }))
            : [];

        // What each rendered take sent, keyed by its video URL (saved on the shot as takeRecords).
        const sentByVideoUrl = new Map<string, FilmingTakeRecord>();
        let passNumber = 0;
        const checkProject = () => { if (!sameProject()) throw new Error('Another project was opened, so this shot was not filmed. Nothing was sent.'); };
        /** Files read right before a paid request: it is not sent when another project was opened meanwhile. */
        const loaded = async <T,>(files: Promise<T>): Promise<T> => { const value = await files; checkProject(); return value; };
        const renderVideoAttemptAndRecord = async (modelPrompt: string) => {
            // Before each pass, which is paid: preparing it may have taken long.
            checkProject();
            passNumber += 1;
            const pass = passNumber;
            const decorated = exactPromptOverride ?? decorateShotPromptForModel(videoModel, bodyFor(modelPrompt, labelledImages), { images: labelledImages, audio: sentAudioFor(videoModel).sent, onScreen: asStarted(() => onScreenIn(shot)), endFrame: asStarted(() => shotSendsEndFrame(shot, filming)) });
            const activeVideoModel = approvedModel ?? resolveActiveVideoModel(decorated);
            const sentText = exactPromptOverride ?? finalTextFor(activeVideoModel, modelPrompt);
            // A continuity pass can bring lip-sync into the text: not paid for unless this shot's warning was
            // already seen (it is checked above) or the text is the one approved in the review (#70).
            const newOmniWarning = geminiOmniUnseenWarning(omniWarningFor(sentText), Boolean(omniWarning) || Boolean(exactPromptOverride));
            if (newOmniWarning) throw new Error(newOmniWarning);
            const video = await renderVideoAttempt(modelPrompt, decorated, activeVideoModel, sentText);
            sentByVideoUrl.set(video.url, filmingTakeRecord({
                at: new Date().toISOString(),
                model: activeVideoModel,
                modelLabel: FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === activeVideoModel)?.label || activeVideoModel,
                durationSeconds: secondsFor(activeVideoModel),
                prompt: sentText,
                basePrompt: burstPrompt ? '' : pass === 1 ? userBasePrompt : stripContinuityAnchorClauses(bodyFor(modelPrompt, labelledImages)),
                pass,
                exactText: Boolean(exactPromptOverride) || undefined,
                images: sentImagesFor(activeVideoModel),
                ...(filmingModelTakesAudio(activeVideoModel) && sentAudioFor(activeVideoModel).sent.length
                    ? { audio: sentAudioFor(activeVideoModel).sent.map((clip) => clip.label) } : {}),
            }));
            return video;
        };
        /**
         * Seedance Omni audio (#59): the shot's reference audio list when it has ticked clips (voice
         * samples, voiceover, uploads), else the shot's voiceover as before. Refused before paying when
         * a reviewed clip can't go.
         */
        /** Film-time URL check (same rule as the Library): no plain http, UNC, `..` or non-audio data. */
        const checkedAudioClips = (clips: AudioReference[]) => {
            const bad = clips.find((clip) => !isOfferableLibraryAudioUrl(clip.url, 'current', projectPath));
            if (bad) throw new Error(`Reference audio "${bad.label}" has an address that can't be sent. Remove it and add it again.`);
            return clips;
        };
        const omniAudioPayloads = async (model: FilmingVideoModel) => {
            // Once the shot has a Reference audio list (even all unticked), it decides; the voiceover is not added behind it.
            const listed = (shot.filmingAudioReferences || []).length > 0;
            if (burstPrompt) return undefined;
            if (!listed) return voiceoverPayload ? [voiceoverPayload] : undefined;
            const plan = sentAudioFor(model);
            const shortfall = approvedAudioUrls ? audioShortfall(plan, approvedAudioUrls) : null;
            if (shortfall) throw new Error(shortfall);
            if (plan.sent.length === 0) return undefined;
            return (await audioReferencePayloads(checkedAudioClips(plan.sent), getBase64FromUrl)).map((clip) => clip.audio as { base64: string; mimeType: string });
        };
        const renderVideoAttempt = async (modelPrompt: string, candidateMotionPrompt: string, activeVideoModel: FilmingVideoModel, sentText: string) => {
            if (videoModel === 'auto') console.info(`Auto video model for shot ${shot.shot}: ${activeVideoModel}`);
            if (isRunwayVideoModel(activeVideoModel)) {
                const startFrameAsReference = labelledImages[0]?.isStartFrame;
                const audioPlan = sentAudioFor(activeVideoModel);
                const shortfall = approvedAudioUrls ? audioShortfall(audioPlan, approvedAudioUrls) : null;
                if (shortfall) throw new Error(shortfall);
                const audioClips = audioPlan.sent;
                const referenceAudio = audioClips.length ? await loaded(audioReferencePayloads(checkedAudioClips(audioClips), getBase64FromUrl)) : undefined;
                return asStarted(() => runTrackedRunwayTask(shot.shot, {
                    kind: 'video',
                    duration: normalizedDurationSeconds,
                    model: RUNWAY_API_MODEL[activeVideoModel],
                    draft: runwayHasDraft(activeVideoModel) && Boolean(filming.runwayDraft),
                }, (onTaskStarted) => generateRunwayVideo(activeVideoModel, {
                    prompt: candidateMotionPrompt,
                    image: referencePayload,
                    endImage: asStarted(() => shotSendsEndFrame(shot, filming)) ? endFramePayload : undefined,
                    // In references mode the start frame becomes the first reference (see pickRunwayImages).
                    referenceImages: labelledPayloads.slice(startFrameAsReference ? 1 : 0),
                    referenceAudio,
                    imageMode: filming.runwayImageMode,
                    aspectRatio: shownRunwayAspectRatio(activeVideoModel, filming.runwayAspectRatio),
                    duration: normalizedDurationSeconds,
                    settings: { resolution: filming.runwayResolution as Parameters<typeof generateRunwayVideo>[1]['settings']['resolution'], draft: filming.runwayDraft, audio: !burstPrompt && filming.runwayAudio !== false },
                    projectPath,
                    onStatus: (msg) => console.log(`Filming Shot ${shot.shot}: ${msg}`),
                    onTaskStarted,
                }), undefined, (taskId) => { filmingTaskIds.push(taskId); runwayTasksInFlight.add(taskId); }));
            }
            if (activeVideoModel === 'grok-imagine-video') {
                const publicImageUrl = referenceImageUrl && /^https?:\/\//.test(referenceImageUrl) ? referenceImageUrl : undefined;
                return generateVideoWithGrok({
                    prompt: sentText,
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                    imageUrl: publicImageUrl,
                    onProgress: (msg) => console.log(`Filming Shot ${shot.shot}: ${msg}`),
                });
            }
            if (activeVideoModel === 'ltx-audio-to-video') {
                if (!voiceoverPayload) {
                    throw new Error('LTX Audio-to-Video requires a voiceover audio track.');
                }
                return generateVideoWithLtxAudioToVideo(voiceoverPayload, {
                    prompt: candidateMotionPrompt,
                    image: referencePayload,
                    duration: normalizedDurationSeconds as 6 | 8 | 10,
                    resolution: ltxAudioResolution,
                });
            }
            if (activeVideoModel === 'wan-2.7-t2v-fal') {
                return generateVideoWithFalWanV27Text(candidateMotionPrompt, {
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '1080p',
                    audio: voiceoverPayload,
                });
            }
            if (activeVideoModel === 'kling-v3-pro-t2v-fal') {
                return generateVideoWithFalKlingV3Text(candidateMotionPrompt, {
                    duration: normalizedDurationSeconds,
                    aspectRatio: klingAspectRatio,
                    generateAudio: !burstPrompt && (klingGenerateAudio),
                    negativePrompt: klingNegative || undefined,
                    cfgScale: normalizedKlingCfg,
                    voiceIds: klingVoiceIds.length > 0 ? klingVoiceIds : undefined,
                    multiPrompt: klingMultiPrompt.length > 0 ? klingMultiPrompt : undefined,
                    shotType: klingShotType,
                    elements: resolvedKlingBindings.elements,
                    referenceImages: resolvedKlingBindings.referenceImages,
                });
            }
            if (activeVideoModel === GEMINI_OMNI_FLASH_MODEL) {
                // A start frame when the shot has one; its end frame only beside it (the Gemini API takes no end frame alone).
                const omniEnd = referencePayload && asStarted(() => shotSendsEndFrame(shot, filming)) ? endFramePayload : undefined;
                return generateVideoWithGeminiOmni(sentText, {
                    aspectRatio: geminiOmniAspectOrDefault(filming.geminiOmniAspectRatio),
                    resolution: geminiOmniResolutionOrDefault(filming.geminiOmniResolution),
                    durationSeconds: secondsFor(activeVideoModel),
                    startFrame: referencePayload,
                    endFrame: omniEnd,
                    references: labelledPayloads.filter((_, index) => !labelledImages[index].isStartFrame),
                }, (msg) => console.log(`Filming Shot ${shot.shot}: ${msg}`));
            }
            if (activeVideoModel.startsWith('veo-')) {
                return generateVideoWithVeo(
                    sentText,
                    (msg) => console.log(`Filming Shot ${shot.shot}: ${msg}`),
                    '16:9',
                    referencePayload,
                    activeVideoModel
                );
            }
            if (activeVideoModel === 'seedance-1.5-pro') {
                return generateVideoWithSeedance(candidateMotionPrompt, referencePayload);
            }
            if (activeVideoModel === 'seedance-2.0-fal') {
                if (!referencePayload) {
                    throw new Error('Seedance 2.0 requires a storyboard or start frame.');
                }
                return generateVideoWithFalSeedanceImage(candidateMotionPrompt, referencePayload, {
                    endImage: endFramePayload,
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                    generateAudio: !burstPrompt && (true),
                });
            }
            if (activeVideoModel === 'seedance-2.0-omni-fal') {
                if (seedanceOmniImagePayloads.length === 0 && seedanceOmniVideoPayloads.length === 0) {
                    throw new Error('Seedance 2.0 Omni requires a storyboard/start frame or context references.');
                }
                const omniAudios = await loaded(omniAudioPayloads(activeVideoModel));
                return generateVideoWithFalSeedanceReference(candidateMotionPrompt, {
                    images: seedanceOmniImagePayloads.length > 0 ? seedanceOmniImagePayloads : undefined,
                    videos: seedanceOmniVideoPayloads.length > 0 ? seedanceOmniVideoPayloads : undefined,
                    audios: omniAudios,
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                    generateAudio: !burstPrompt && Boolean(omniAudios?.length),
                });
            }
            if (activeVideoModel === 'seedance-2.5-i2v-fal') {
                if (!referencePayload) {
                    throw new Error('Seedance 2.5 requires a storyboard or start frame.');
                }
                return generateVideoWithFalSeedance25Image(candidateMotionPrompt, referencePayload, {
                    endImage: endFramePayload,
                    duration: normalizedDurationSeconds,
                    resolution: '720p',
                    generateAudio: !burstPrompt && (true),
                });
            }
            if (activeVideoModel === 'minimax-h3-reference-fal') {
                // H3 names references "Image 1", "Image 2" … in the order they are sent (the map is in the prompt).
                return generateVideoWithFalMinimaxH3Reference(candidateMotionPrompt, {
                    images: seedanceOmniImagePayloads.slice(0, 9),
                    duration: normalizedDurationSeconds,
                    aspectRatio: (shot.burstFrame?.aspectRatio as FalMinimaxH3AspectRatio | undefined) || 'adaptive',
                    resolution: '768P',
                    promptExpansion: burstPrompt ? 'disabled' : 'balanced',
                });
            }
            if (activeVideoModel === 'seedance-2.5-omni-fal') {
                if (seedanceOmniImagePayloads.length === 0 && seedanceOmniVideoPayloads.length === 0) {
                    throw new Error('Seedance 2.5 Omni requires a storyboard/start frame or context references.');
                }
                const omniAudios = await loaded(omniAudioPayloads(activeVideoModel));
                return generateVideoWithFalSeedance25Reference(candidateMotionPrompt, {
                    images: seedanceOmniImagePayloads.length > 0 ? seedanceOmniImagePayloads : undefined,
                    videos: seedanceOmniVideoPayloads.length > 0 ? seedanceOmniVideoPayloads : undefined,
                    audios: omniAudios,
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                    generateAudio: !burstPrompt && Boolean(omniAudios?.length),
                });
            }
            if (activeVideoModel === 'seedance-2.5-t2v-fal') {
                return generateVideoWithFalSeedance25Text(candidateMotionPrompt, {
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                    generateAudio: !burstPrompt && (true),
                });
            }
            if (activeVideoModel === 'pixverse-c1-reference-fal') {
                if (pixverseReferencePayloads.length === 0) {
                    throw new Error('PixVerse C1 Reference requires a storyboard/start frame or context references.');
                }
                return generateVideoWithFalPixverseC1Reference(candidateMotionPrompt, pixverseReferencePayloads, {
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                    generateAudio: !burstPrompt && (false),
                });
            }
            if (activeVideoModel === 'wan-2.2-i2v-fast') {
                if (!referencePayload) {
                    throw new Error('Wan 2.2 I2V Fast requires a storyboard or start frame.');
                }
                return generateVideoWithWanI2V(candidateMotionPrompt, referencePayload, {
                    fps: 16,
                    numFrames: Math.max(33, Math.round(normalizedDurationSeconds * 16) + 1),
                });
            }
            if (activeVideoModel === 'wan-2.7-i2v-fal') {
                if (!referencePayload) {
                    throw new Error('WAN 2.7 I2V requires a storyboard or start frame.');
                }
                return generateVideoWithFalWanV27Image(candidateMotionPrompt, referencePayload, {
                    endImage: endFramePayload,
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '1080p',
                    audio: voiceoverPayload,
                });
            }
            if (activeVideoModel === 'ltx-2.3-fast') {
                return generateVideoWithLtx23Fast(candidateMotionPrompt, {
                    image: referencePayload,
                    lastFrameImage: endFramePayload,
                    aspectRatio: ltxAspectRatio,
                    duration: normalizedDurationSeconds as 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20,
                    resolution: ltxResolution,
                    fps: ltxFps,
                });
            }
            if (activeVideoModel === 'ltx-2.3-pro') {
                return generateVideoWithLtx23Pro(candidateMotionPrompt, {
                    image: referencePayload,
                    lastFrameImage: endFramePayload,
                    audio: voiceoverPayload,
                    task: voiceoverPayload ? 'audio_to_video' : referencePayload ? 'image_to_video' : 'text_to_video',
                    aspectRatio: ltxAspectRatio,
                    duration: normalizedDurationSeconds as 6 | 8 | 10,
                    resolution: ltxResolution,
                    fps: ltxFps,
                    cameraMotion: ltxCameraMotion,
                    generateAudio: !burstPrompt && (ltxGenerateAudio),
                });
            }
            if (activeVideoModel === 'p-video') {
                return generateVideoWithPVideo(candidateMotionPrompt, {
                    image: referencePayload,
                    audio: voiceoverPayload,
                    duration: normalizedDurationSeconds,
                    aspectRatio: pVideoAspectRatio,
                    resolution: pVideoResolution,
                    fps: pVideoFps,
                    draftMode: pVideoDraftMode,
                    promptUpsampling: pVideoPromptUpsampling,
                });
            }
            if (activeVideoModel === 'kling-v2.6-motion-control') {
                if (!referencePayload) {
                    throw new Error('Kling Motion Control requires a storyboard or start frame.');
                }
                if (!resolvedMotionReferenceUrl) {
                    throw new Error('Kling Motion Control requires a reference video.');
                }
                const refResponse = await fetch(resolvedMotionReferenceUrl);
                const refBlob = await refResponse.blob();
                const refMimeType = refBlob.type || 'video/mp4';
                const refBase64 = await loaded(fileToBase64(new File([refBlob], 'motion_ref.mp4', { type: refMimeType })));
                return generateVideoWithKlingMotionControl(
                    candidateMotionPrompt,
                    referencePayload,
                    { base64: refBase64, mimeType: refMimeType },
                    {
                        mode: shot.motionControlMode || 'std',
                        characterOrientation: shot.motionControlOrientation || 'image',
                        keepOriginalSound: shot.motionControlKeepSound ?? false
                    }
                );
            }
            if (activeVideoModel === 'kling-v2.5-turbo-pro') {
                if (!referencePayload) {
                    throw new Error('Kling 2.5 Turbo requires a storyboard or start frame.');
                }
                return generateVideoWithKling(candidateMotionPrompt, referencePayload);
            }
            if (activeVideoModel === 'kling-o3-pro-fal') {
                const referenceVideo = resolvedMotionReferenceUrl
                    ? await loaded(getBase64FromUrl(resolvedMotionReferenceUrl))
                    : undefined;
                if (klingUseReferenceVideoForO3 && !referenceVideo) {
                    throw new Error('Kling O3 Pro reference mode requires a reference video.');
                }
                if (!referencePayload) {
                    throw new Error('Kling O3 Pro requires a storyboard or start frame.');
                }
                return generateVideoWithFalKlingO3(candidateMotionPrompt, referencePayload, {
                    endImage: endFramePayload,
                    duration: normalizedDurationSeconds,
                    generateAudio: !burstPrompt && (klingGenerateAudio),
                    aspectRatio: klingAspectRatio,
                    multiPrompt: klingMultiPrompt.length > 0 ? klingMultiPrompt : undefined,
                    shotType: klingShotType === 'static' ? 'static' : 'dynamic',
                    referenceImages: resolvedKlingBindings.referenceImages,
                    elements: resolvedKlingBindings.elements,
                    referenceVideo: klingUseReferenceVideoForO3 ? referenceVideo : undefined,
                });
            }
            if (activeVideoModel === 'kling-v3-pro-i2v-fal') {
                if (!referencePayload) {
                    throw new Error('Kling v3 Pro I2V requires a storyboard or start frame.');
                }
                return generateVideoWithFalKlingV3Image(candidateMotionPrompt, referencePayload, {
                    endImage: endFramePayload,
                    duration: normalizedDurationSeconds,
                    aspectRatio: klingAspectRatio,
                    generateAudio: !burstPrompt && (klingGenerateAudio),
                    negativePrompt: klingNegative || undefined,
                    cfgScale: normalizedKlingCfg,
                    voiceIds: klingVoiceIds.length > 0 ? klingVoiceIds : undefined,
                    multiPrompt: klingMultiPrompt.length > 0 ? klingMultiPrompt : undefined,
                    shotType: klingShotType,
                    elements: resolvedKlingBindings.elements,
                    referenceImages: resolvedKlingBindings.referenceImages,
                });
            }
            if (isFalCatalogVideoModel(activeVideoModel) || higgsfieldHostsVideoModel(activeVideoModel)) {
                const catalogEntry = getFalVideoCatalogEntry(activeVideoModel) || DOP_ENTRY;
                if (!referencePayload && !catalogEntry.paths.text && activeVideoModel !== 'higgsfield-dop-lite') {
                    throw new Error(`${catalogEntry.label} requires a storyboard or start frame.`);
                }
                if (!referencePayload && activeVideoModel === 'higgsfield-dop-lite') {
                    throw new Error('Higgsfield DoP needs a storyboard or start frame.');
                }
                return generateCatalogVideo(activeVideoModel, candidateMotionPrompt, {
                    image: referencePayload,
                    // Not uploaded at all when the model has no end-image field.
                    endImage: catalogEntry.endField ? endFramePayload : undefined,
                    duration: normalizedDurationSeconds,
                    aspectRatio: pickCatalogAspect(catalogEntry, asStarted(() => resolveFilmingDeliveryAspectRatio(filming)) || asStarted(() => resolveShotEffectiveAspectRatio(shot))),
                    audio: !burstPrompt,
                    negativePrompt: klingNegative || undefined,
                });
            }
            if (activeVideoModel === 'magi-2') {
                // Only the shot's own motion reference (a clay / previs render you chose), never an auto-picked clip.
                const motionVideo = shot.motionReferenceUrl ? await loaded(getBase64FromUrl(shot.motionReferenceUrl)) : undefined;
                return generateVideoWithMagi2(candidateMotionPrompt, {
                    image: referencePayload || undefined,
                    endImage: referencePayload && !motionVideo ? endFramePayload || undefined : undefined,
                    referenceVideo: motionVideo || undefined,
                    duration: normalizedDurationSeconds,
                    aspectRatio: asStarted(() => resolveFilmingDeliveryAspectRatio(filming)) || asStarted(() => resolveShotEffectiveAspectRatio(shot)),
                    audio: !burstPrompt,
                });
            }
            if (activeVideoModel === 'grok-imagine-i2v-fal') {
                if (!referencePayload) {
                    throw new Error('Grok Imagine I2V requires a storyboard or start frame.');
                }
                return generateVideoWithFalGrokImagineI2V(candidateMotionPrompt, referencePayload, {
                    duration: normalizedDurationSeconds,
                    aspectRatio: '16:9',
                    resolution: '720p',
                });
            }
            if (activeVideoModel === 'aurora-fal') {
                if (!voiceoverPayload) {
                    throw new Error('Creatify Aurora requires a voiceover audio track.');
                }
                if (!referencePayload) {
                    throw new Error('Creatify Aurora requires a storyboard or start frame.');
                }
                return generateVideoWithFalCreatifyAurora(
                    referencePayload,
                    voiceoverPayload,
                    { prompt: candidateMotionPrompt, resolution: '720p' }
                );
            }
            return generateVideoWithLtx(candidateMotionPrompt, {
                image: referencePayload,
                duration: normalizedDurationSeconds as 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20,
            });
        };

        const reviewVideoAttempt = async (candidateUrl: string, candidatePrompt: string) => {
            if (!shouldReviewFilmingContinuity) return null;
            if (!sameProject()) return null;
            try {
                const nextShots = shotPrompts.map((entry) => (
                    entry.shot === shotNumber
                        ? {
                            ...entry,
                            motionPrompt: candidatePrompt,
                            filmingContinuityRefinedPrompt: candidatePrompt !== originalMotionPrompt ? candidatePrompt : undefined,
                            videoUrl: candidateUrl,
                            isFilming: false,
                        }
                        : entry
                ));
                const result = await asStarted(() => handleRunGeminiContinuityReview([shotNumber], {
                    silent: true,
                    nextShots,
                    mode: 'rendered',
                }));
                return result.shotReviews?.[0]?.review || null;
            } catch (reviewError) {
                console.warn(`Gemini Continuity Review failed for shot ${shotNumber}.`, reviewError);
                return null;
            }
        };

        // Every pass is paid: passes rendered before a later one fails still go to the shot.
        const attemptsRun = await runFilmingAttempts<MediaItem, ShotContinuityReview>({
            // The same text the Final prompt preview shows: base (refined or yours) after composition.
            initialPrompt: originalMotionPrompt,
            // A text edited in the review is sent exactly once: no continuity rewrite of it.
            totalAttempts: shouldAutoRefineFilmingContinuity && !exactPromptOverride ? FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS : 1,
            preparePrompt: preparePassPrompt,
            render: renderVideoAttemptAndRecord,
            review: (video, prompt) => reviewVideoAttempt(video.url, prompt),
            refine: async (currentPrompt, review) => {
                if (!sameProject()) return { refinedPrompt: currentPrompt, shouldRetry: false, summary: '' }; // no more is paid for the project left
                return refineFilmingPromptForContinuity({
                    script: storyBible.script,
                    projectTitle: storyBible.title,
                    projectStyle: storyBible.selectedStyle,
                    currentPrompt,
                    shot: {
                        shot: shot.shot,
                        description: shot.description,
                        prompt: shot.prompt,
                        environment: shot.environment,
                        characters: shot.characters,
                        products: shot.products,
                        wardrobe: asStarted(() => getOutfitLabelsForShot(shot)),
                        contextReferences: runtimeContextReferences.map((ref) => ({
                            name: ref.name,
                            purpose: ref.purpose,
                            tag: ref.tag,
                        })),
                        usePreviousShotContext: shot.usePreviousShotContext,
                        hasStartFrame: Boolean(referenceImageUrl),
                        hasEndFrame: Boolean(shot.endFrameUrl),
                        hasMotionReference: Boolean(resolvedMotionReferenceCandidates[0]?.videoUrl),
                    },
                    previousShot: previousShot
                        ? {
                            shot: previousShot.shot,
                            description: previousShot.description,
                            prompt: previousShot.prompt,
                            environment: previousShot.environment,
                            characters: previousShot.characters,
                            wardrobe: asStarted(() => getOutfitLabelsForShot(previousShot)),
                        }
                        : null,
                    review,
                });
            },
            onRefineError: (refinementError) => console.warn(`Filming continuity auto-refine failed for shot ${shotNumber}.`, refinementError),
        });
        const attemptResults = attemptsRun.attempts;
        const bestAttemptIndex = attemptsRun.bestIndex;

        const bestAttempt = attemptResults[Math.max(0, bestAttemptIndex)];
        const attemptedUrls = attemptResults.map((entry) => entry.video.url);
        const refinementSummary = bestAttempt.review
            ? `Filming Continuity Auto-Refine: ${bestAttempt.review.status} ${bestAttempt.review.score}% after ${attemptResults.length} pass${attemptResults.length === 1 ? '' : 'es'}. ${bestAttempt.refinementSummary || bestAttempt.review.summary}`
            : attemptResults.length > 1
                ? `Filming Continuity Auto-Refine: completed ${attemptResults.length} passes without a review score.`
                : '';

        // The paid takes go on the shot in every undo state, and their Runway tasks leave it in
        // the same update (review 4, #6 and #9). Prompt, notes and review below are one undo step.
        const createdAt = new Date().toISOString();
        const newDrafts = attemptResults.flatMap(({ video }) => {
            const taskId = runwayDraftTaskId(video);
            return taskId ? [{ videoUrl: video.url, taskId, duration: video.duration || normalizedDurationSeconds, createdAt }] : [];
        });
        // Until the next save the takes live only in memory: the task journal keeps them (review 6, M1).
        const filmingTasks = latestShotsRef.current.flatMap((entry) => (entry.runwayPendingTasks || []).filter((task) => filmingTaskIds.includes(task.taskId)));
        // The shot may have been merged into another (it holds the tasks) or deleted while it was
        // filmed: the takes go to that shot, or to the Library, never nowhere (review 6, M4).
        const resultHolder = filmingResultHolder(latestShotsRef.current, shotNumber, filmingTaskIds);
        attemptResults.forEach(({ video }) => {
            const draftTaskId = runwayDraftTaskId(video);
            // Of a project left meanwhile: its own journal has the task, and this one is not told.
            if (sameProject()) unsavedDeliveries.recordTake(resultHolder ?? shotNumber, [video.url], filmingTasks.find((task) => task.taskId === draftTaskId));
        });
        if (resultHolder === null && sameProject()) {
            setMediaItemsInWholeHistory((prev) => [...prev, ...attemptResults
                .filter(({ video }) => !prev.some((item) => item.url === video.url))
                .map(({ video }, index): MediaItem => ({
                    id: `film-shot-${shotNumber}-${Date.now()}-${index}`,
                    name: `Shot ${asStarted(() => formatShotLabel(shot))} take (shot removed while filming)`,
                    type: 'video',
                    url: video.url,
                    source: 'generated',
                    generatedBy: videoModel,
                    duration: video.duration || normalizedDurationSeconds,
                }))]);
            pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))} was removed while it was filmed: its take${attemptResults.length === 1 ? ' is' : 's are'} in the Library.`);
        }
        deliverToShots((prev) => {
            const holder = filmingResultHolder(prev, shotNumber, filmingTaskIds);
            const withoutTasks = filmingTaskIds.reduce((list, taskId) => removeRunwayPendingTask(list, taskId), prev);
            return withoutTasks.map((entry) => {
                if (entry.shot !== holder) return entry;
                // takesOf-based: keeps a shown take that is missing from videoVersions (upstream projects).
                const withVersions = withVideoVersions(entry, attemptedUrls, bestAttempt.video.url);
                // What each take sent stays with the take ("What was sent" under the video prompt).
                const withTakes = { ...withVersions, takeRecords: withTakeRecords(entry.takeRecords, [...sentByVideoUrl.entries()], takesOf(withVersions)) };
                const drafts = newDrafts.filter((draft) => !(entry.runwayDrafts || []).some((known) => known.taskId === draft.taskId));
                return drafts.length > 0 ? { ...withTakes, runwayDrafts: [...(entry.runwayDrafts || []), ...drafts] } : withTakes;
            });
        });
        setShotPrompts((prev) => {
            const withVideo = prev.map((entry) => {
                if (entry.shot !== shotNumber) return entry;
                const cleanedNotes = (entry.analysisNotes || []).filter((item) => !item.startsWith('Filming Continuity Auto-Refine'));
                // The user changed the video prompt or the camera move while this take rendered: a
                // rewrite of the old text must not come back ahead of the new one.
                const promptChanged = (entry.motionPrompt || '') !== (shot.motionPrompt || '') && !(autoGeneratedPrompt && entry.motionPrompt === autoGeneratedPrompt);
                if (promptChanged || (entry.cameraMovementPreset || '') !== (shot.cameraMovementPreset || '')) {
                    return { ...entry, isFilming: false };
                }
                return {
                    // The shot's video prompt stays what the user wrote; only a continuity rewrite is kept, apart.
                    ...entry,
                    isFilming: false,
                    // Only a pass after a continuity rewrite saves a new rewrite; pass 1 keeps the one in use.
                    // Saved with the Image numbers of the images sent, so the next take reads them right (#65).
                    filmingContinuityRefinedPrompt: bestAttemptIndex > 0 ? stripContinuityAnchorClauses(bodyFor(bestAttempt.promptText, labelledImages)) : entry.filmingContinuityRefinedPrompt,
                    filmingContinuityRefinementSummary: refinementSummary || undefined,
                    filmingContinuityRefinementPasses: attemptResults.length,
                    analysisNotes: refinementSummary
                        ? upsertFilmingContinuityAutoRefineNote(cleanedNotes, refinementSummary)
                        : cleanedNotes,
                };
            });
            return applyGeminiContinuityReviewToShots(
                withVideo,
                bestAttempt.review ? [{ shot: shotNumber, review: bestAttempt.review }] : [],
                [shotNumber],
            );
        });

        // What an agent reports is the last message: those of the project left stay out of it.
        if (attemptResults.length > 1 && sameProject()) {
            if (bestAttempt.review) {
                pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))} auto-refined to ${bestAttempt.review.score}% filmed continuity after ${attemptResults.length} passes.`);
            } else {
                pushUiStatus(`Shot ${asStarted(() => formatShotLabel(shot))} ran ${attemptResults.length} filmed continuity passes.`);
            }
        }
        if (attemptsRun.failure !== undefined && sameProject()) {
            const failure = attemptsRun.failure;
            const msg = failure instanceof Error ? failure.message : String(failure);
            const kept = attemptResults.length;
            setError(`Shot ${asStarted(() => formatShotLabel(shot))}: continuity pass ${attemptsRun.failedPass} failed (${msg}). The ${kept} take${kept === 1 ? '' : 's'} already rendered ${kept === 1 ? 'was' : 'were'} kept on the shot.`);
        }
        return true;
    } catch (e) {
        console.error(e);
        updatePendingTasks(prev => prev.map(s => s.shot === shotNumber ? { ...s, isFilming: false } : s));
        // Before, the error was shown here and swallowed: Film all counted the shot as filmed and
        // never saw Cancel (review 6, M3).
        throw e;
    } finally {
        // Filming is over (takes attached, or it failed): any task still pending can be collected.
        filmingTaskIds.forEach((taskId) => runwayTasksInFlight.delete(taskId));
        shotFilmingGuard.release(shotNumber);
    }
};
