import { flatName } from '../utils/quotedName.ts';
import type { ShotPrompt } from '../types';
import type { RunwayVideoModelId } from '../services/runwayVideoModels';
import type { RunwayImageMode } from '../services/runwayVideoRequest';
import type { FilmingVideoModel } from './models.ts';
import { filmingBlocker } from '../utils/filmingShotSettings';
import { BURST_REFERENCE_VIDEO_MODELS } from '../services/burstFrame';
import { isReplicateGoogleProvider } from '../services/googleModelProvider';
import { hasUncollectedTake, splitShotsWithUncollectedTakes } from '../utils/runwayPendingTasks';
import {
    GEMINI_OMNI_FLASH_MODEL,
    GEMINI_OMNI_MIX_NOTE,
    geminiOmniBatchAudioWarnings,
    geminiOmniResolutionOrDefault,
    geminiOmniShotAudioWarning,
} from '../services/geminiOmniVideo';
import { isRunwayVideoModel, RUNWAY_API_MODEL } from '../services/runwayVideoModels';
import { videoModelSpec } from '../services/videoModels';
import { planShotAudioReferences } from '../utils/audioReferences';
import { runwayBilledInputs, runwayInputImageCount } from '../services/runwayVideoRequest';
import { isGeminiEmbedding2Configured } from '../services/geminiEmbeddingService';
import { filmingBatchSummary, shotsStillReady } from '../utils/filmingReview';
import { runFilmBatch } from '../utils/filmBatch';
import { filmingCostLabel, filmingPriceTitle, filmingTakeCredits, filmingTakeLength, filmingTakeUsd, resolveShotFilmingSettings, shotFilmingDurationSeconds } from './filmingSettings.ts';
import { resolveShotStartFrameUrl, selectShotFilmingImages, shotFilmsFromEndFrameOnly, shotSendsEndFrame } from './filming.ts';
import { canAutoResolveFilmingMotionReference } from './contextMemory.ts';
import { FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS, FILMING_VIDEO_MODEL_OPTIONS } from './models.ts';
import { messagesOfProject, setError } from './status.ts';
import { rememberStart } from '../state/store.ts';
import { formatShotLabel } from './scenes.ts';
import { reviewGate } from './reviewGate.ts';
import { hub, setIsLoading } from './state.ts';
import { handleGenerateShotVideo } from './filmShot.ts';
import { claimFilmBatch, isShotBeingFilmed } from './paidWork.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { shotsBeforeInScreenOrder } from '../utils/shotOrder';
import { projectStore } from '../project/session.ts';
import { getContinuityPriorityQueue } from './continuity.ts';

/** Why a shot cannot be filmed with its own model (its override, else the toolbar's); see filmingBlocker. */
export const shotFilmingBlocker = (shot: ShotPrompt) => {
    const filming = resolveShotFilmingSettings(shot);
    const model = filming.videoModel;
    const burstReferences = shot.burstFrame?.prompt?.trim() ? (shot.burstFrame.references || []).filter((ref) => ref.imageUrl) : [];
    return filmingBlocker({
        model,
        modelLabel: FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === model)?.label || model,
        settings: filming,
        hasVoiceover: Boolean(shot.voiceoverUrl),
        hasStartFrame: Boolean(resolveShotStartFrameUrl(shot)),
        endFrameOnly: shotFilmsFromEndFrameOnly(shot, filming),
        burstReferenceCount: burstReferences.length,
        burstReferenceModels: BURST_REFERENCE_VIDEO_MODELS,
        hasMotionReference: Boolean(shot.motionReferenceUrl),
        canAutoResolveMotionReference: canAutoResolveFilmingMotionReference(shot),
        veoUnavailable: !isReplicateGoogleProvider(),
    });
};

/** The length saved in the project is not trusted for a price: its file can be longer. Without it the price is shown per second. */
const filesOf = (shot: ShotPrompt, burst: boolean, mayAddClip: boolean) => ({ hasAudio: !burst && Boolean(shot.voiceoverUrl), hasClip: Boolean(shot.motionReferenceUrl) || (mayAddClip && !burst) });

/** Smart reference matching picks what it sends while filming: no summary before it can show it. */
export const MATCHING_NOTE = 'Smart reference matching may add reference images and earlier takes at film time: models that bill them (such as Runway, MiniMax H3 Reference or Seedance Omni) can cost more then.';
export const isMatching = () => hub.get().useGeminiContextMemory && isGeminiEmbedding2Configured();

/** The lines to say yes to. An earlier take, or one of this same batch, may be added to a shot as a clip to follow. */
export const filmingQuote = (shots: ShotPrompt[], videoModel?: string) => {
    const inBatch = new Set(shots.map(({ shot }) => shot));
    const all = projectStore.now().shotPrompts;
    return shots.map((shot) => filmingLine(shot, videoModel, isMatching()
        && shotsBeforeInScreenOrder(all, shot.shot).some((before) => Boolean(before.motionReferenceUrl || before.videoUrl) || inBatch.has(before.shot))));
};

/** A shot in the summary of a batch, with its price. `videoModel`: as if the toolbar had this model. */
export const filmingLine = (shot: ShotPrompt, videoModel?: string, mayAddClip = false) => {
    const filming = videoModel ? { ...resolveShotFilmingSettings(shot), videoModel: shot.filmingOverride?.videoModel || videoModel } : resolveShotFilmingSettings(shot);
    const model = filming.videoModel as FilmingVideoModel;
    // Burst Frame takes are 5 s without audio, as in handleGenerateShotVideo.
    const burst = Boolean(shot.burstFrame?.prompt?.trim());
    const seconds = shotFilmingDurationSeconds(shot, filming, burst ? 5 : Number(filming.durationSeconds) || 5);
    const audioCount = burst ? 0 : planShotAudioReferences(shot.filmingAudioReferences, model, filming.runwayImageMode as RunwayImageMode, selectShotFilmingImages(shot, filming).length).sent.length;
    // Billed images (Runway models that charge per image): the frames and the shot's ticked references.
    const imageCount = isRunwayVideoModel(model)
        ? runwayBilledInputs(RUNWAY_API_MODEL[model as RunwayVideoModelId], runwayInputImageCount(RUNWAY_API_MODEL[model as RunwayVideoModelId], filming.runwayImageMode as RunwayImageMode, {
            hasStart: Boolean(resolveShotStartFrameUrl(shot, filming)),
            hasEnd: shotSendsEndFrame(shot, filming),
            referenceCount: selectShotFilmingImages(shot, filming).filter((image) => !image.isStartFrame).length,
        }), audioCount)
        : videoModelSpec(model)?.imagesIncluded ? selectShotFilmingImages(shot, filming).length : 0;
    const files = { ...filesOf(shot, burst, mayAddClip), sendsAudio: audioCount > 0 };
    const take = filmingTakeLength(model, seconds, files);
    const credits = filmingTakeCredits(model, filming, seconds, imageCount, burst);
    const usd = filmingTakeUsd(model, filming, seconds, files, imageCount, burst);
    return {
        shotLabel: `Shot ${formatShotLabel(shot)}`,
        modelLabel: model === 'auto' ? 'Auto (picked per shot when filmed; no price until then, the provider bills it)' : FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === model)?.label || flatName(model),
        durationSeconds: take.seconds,
        credits,
        // Only a part of the price is known: what is said of it goes in the line.
        priceText: credits === null && usd === null ? filmingCostLabel(model, filming, seconds, imageCount, burst, files) ?? undefined : undefined,
        priceTitle: filmingPriceTitle(model, filming, burst),
        usd,
        references: model === GEMINI_OMNI_FLASH_MODEL ? selectShotFilmingImages(shot, filming).filter((image) => !image.isStartFrame).map((image) => image.label) : undefined,
    };
};

/**
 * Film shots one after another, each with its own model. Shots that cannot be filmed are left
 * out with their reason, a shot that fails does not stop the others, and the outcome is shown
 * (review 4, #17: the batch used the toolbar model for every check and stopped silently).
 */
/** review: a user click on Film all / Re-film: one summary to confirm first (agents skip it). */
export const filmShotsInTurn = async (candidates: ShotPrompt[], loadingMessage: string, nothingReady: string, opts: { review?: boolean } = {}) => {
    // One batch at a time (a second Film all while one runs or waits for its review would pay twice).
    const release = claimFilmBatch();
    if (!release) {
        const message = 'Another batch is being filmed; wait for it to finish.';
        setError(message);
        return { generatedCount: 0, error: message };
    }
    try {
        return await filmShotsInTurnNow(candidates, loadingMessage, nothingReady, opts);
    } finally {
        release();
    }
};

export const filmShotsInTurnNow = async (candidates: ShotPrompt[], loadingMessage: string, nothingReady: string, opts: { review?: boolean }) => {
    const { skipFilmingReview, useGeminiContextMemory, useFilmingContinuityAutoRefine } = hub.get();
    const latestShotsRef = getLatestShotsRef();
    const asStarted = rememberStart();
    const { setError, setIsLoading, pushUiStatus } = messagesOfProject();
    const blocked = candidates.map((shot) => ({ shot, reason: shotFilmingBlocker(shot) })).filter((entry) => entry.reason);
    const filmable = candidates.filter((shot) => !blocked.some((entry) => entry.shot === shot));
    // A shot whose take is paid but not collected is not filmed (and paid) again.
    const { ready: initiallyReady, waiting: uncollectedShots } = splitShotsWithUncollectedTakes(filmable);
    let readyShots = initiallyReady;
    const notes = [
        ...blocked.map((entry) => `Shot ${formatShotLabel(entry.shot)}: ${entry.reason}.`),
        ...uncollectedShots.map((entry) => `Shot ${formatShotLabel(entry)}: a take is paid for but not collected yet (use Collect on the shot).`),
    ];
    const skippedNote = notes.length ? ` Skipped: ${notes.join(' ')}` : '';
    if (readyShots.length === 0) {
        const message = `${nothingReady}${skippedNote}`;
        setError(message);
        return { generatedCount: 0, error: message };
    }
    if (skippedNote) pushUiStatus(skippedNote.trim());
    // Shots on Gemini Omni Flash that expect their own audio or lip-sync (#70) are named in the batch review.
    const omniShots = readyShots.filter((shot) => resolveShotFilmingSettings(shot).videoModel === GEMINI_OMNI_FLASH_MODEL);
    const omniWarnings = geminiOmniBatchAudioWarnings(omniShots.map((shot) => ({ label: formatShotLabel(shot), shot })));
    const omniWarningsSeen = new Set<number>();
    if (opts.review && (!skipFilmingReview || omniWarnings.length > 0)) {
        const lines = filmingQuote(readyShots);
        const extraPasses = useGeminiContextMemory && isGeminiEmbedding2Configured() && useFilmingContinuityAutoRefine ? FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1 : 0;
        const omniMixed = omniShots.filter((shot) => {
            const images = selectShotFilmingImages(shot, resolveShotFilmingSettings(shot));
            return images.some((image) => image.isStartFrame) && images.some((image) => !image.isStartFrame);
        });
        const summary = {
            ...filmingBatchSummary(lines, extraPasses),
            costTitle: [...new Set(lines.map((line) => line.priceTitle).filter(Boolean))].join('\n') || undefined,
            warnings: omniWarnings,
            note: omniMixed.length ? `Shot${omniMixed.length === 1 ? '' : 's'} ${omniMixed.map(formatShotLabel).join(', ')}: ${GEMINI_OMNI_MIX_NOTE} Each shot's Advanced window shows its images and Final prompt.` : undefined,
        };
        if (isMatching()) summary.cost += ` ${MATCHING_NOTE}`;
        if (!await reviewGate.askBatch(summary)) {
            pushUiStatus('Filming cancelled, no video was rendered.');
            return { generatedCount: 0, error: 'Filming cancelled, no video was rendered.' };
        }
        omniShots.filter((shot) => geminiOmniShotAudioWarning(shot)).forEach((shot) => omniWarningsSeen.add(shot.shot));
        // While the summary was open a shot may have been filmed or started: it is not filmed again.
        const stillReady = shotsStillReady(readyShots, latestShotsRef.current, isShotBeingFilmed)
            .filter((shot) => !hasUncollectedTake(latestShotsRef.current.find((entry) => entry.shot === shot.shot) ?? shot));
        if (stillReady.length < readyShots.length) {
            pushUiStatus(`${readyShots.length - stillReady.length} shot${readyShots.length - stillReady.length === 1 ? ' was' : 's were'} filmed or started while the summary was open; not filmed again.`);
        }
        readyShots = stillReady;
        if (readyShots.length === 0) return { generatedCount: 0 };
    }

    setIsLoading(loadingMessage);
    let generatedCount = 0;
    let failures: string[] = [];
    try {
        // Checked again right before each shot: one filmed meanwhile (by an agent or a click) is not paid twice.
        ({ generatedCount, failures } = await runFilmBatch(readyShots, async (shot) => {
            const [stillReady] = shotsStillReady([shot], latestShotsRef.current, isShotBeingFilmed);
            if (!stillReady) throw new Error('filmed or being filmed elsewhere while the batch ran; not filmed again.');
            return asStarted(() => handleGenerateShotVideo(shot.shot, { omniWarningSeen: omniWarningsSeen.has(shot.shot) }));
        }, (...args: Parameters<typeof formatShotLabel>) => asStarted(() => formatShotLabel(...args)),
            (shot, e) => console.error(`Filming shot ${shot.shot} failed`, e)));
    } finally {
        setIsLoading(false);
    }
    if (failures.length || skippedNote) {
        const message = `Filmed ${generatedCount} of ${readyShots.length + notes.length} shots.${failures.length ? ` Failed: ${failures.join(' ')}` : ''}${skippedNote}`;
        setError(message);
        return { generatedCount, error: message };
    }
    return { generatedCount };
};

export const handleGenerateAllVideos = async (shots?: ShotPrompt[], opts: { review?: boolean } = {}) => {
    const { shotPrompts } = projectStore.get();
    const sourceShots = shots ?? shotPrompts;
    if (sourceShots.length === 0) {
        const message = 'No shots match the selected director persona.';
        setError(message);
        return { generatedCount: 0, error: message };
    }
    const unfilmedShots = sourceShots.filter((shot) => !shot.videoUrl);
    if (unfilmedShots.length === 0) {
        const message = 'All shots have already been filmed.';
        setError(message);
        return { generatedCount: 0, error: message };
    }
    return filmShotsInTurn(unfilmedShots, 'Production in progress... Filming scenes sequentially.', 'Nothing to film.', opts);
};

export const handleRefilmContinuityPriorityShots = async (shots?: ShotPrompt[], opts: { review?: boolean } = {}) => {
    const continuityPriorityQueue = getContinuityPriorityQueue();
    const sourceShots = shots ?? continuityPriorityQueue;
    const candidates = sourceShots.filter((shot) => shot.continuityReview && shot.continuityReview.status !== 'aligned');
    if (candidates.length === 0) {
        const message = 'No continuity-priority shots are ready for re-filming.';
        setError(message);
        return { generatedCount: 0, error: message };
    }
    return filmShotsInTurn(candidates, `Re-filming ${candidates.length} continuity-priority shots...`, 'No continuity-priority shots are ready for re-filming.', opts);
};
