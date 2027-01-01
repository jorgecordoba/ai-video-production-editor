import type { ShotPrompt, ShotVideoReview, ShotVideoTakeComparison } from '../types';
import type { VideoReviewShotInput } from '../utils/videoReview';
import {
    buildTakeComparisonPrompt,
    buildVideoReviewPrompt,
    extractDialogueLine,
    isPopulatedShot,
    mergeVideoReviews,
    pickBestTake,
    MOST_TAKES_COMPARED,
    shotTakes,
    videoReviewFor,
} from '../utils/videoReview';
import { getBase64FromUrl } from '../utils/helpers';
import { compareShotVideoTakesWithGemini, reviewShotVideoWithGemini } from '../services/geminiService';
import { selectTake } from '../utils/shotTakes';
import { rememberStart } from '../state/store.ts';
import { alignShotToConcept } from './conceptMatch.ts';
import { resolveShotReferenceImages } from './wardrobe.ts';
import { formatShotLabel } from './scenes.ts';
import { resolveShotEffectiveAspectRatio } from './prompts/shotPromptText.ts';
import { setVideoReviewRunningShots } from './state.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { setError } from './status.ts';

/**
 * Gemini watches a shot's takes (video + sound) and reviews them against the concept references and
 * the dialogue line; with compareVersions every take (up to the last six) is reviewed and compared
 * side by side. Reviews are stored per take on the shot; already reviewed takes are reused unless forced.
 */
export const reviewShotVideoTakes = async (
    shotNumber: number,
    options: { compareVersions?: boolean; selectBest?: boolean; force?: boolean; isCancelled?: () => boolean } = {},
): Promise<{ shot: number; error?: string; takes: string[]; reviews: ShotVideoReview[]; comparison: ShotVideoTakeComparison | null; selectedVideoUrl?: string }> => {
    const { shotPrompts, references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const asStarted = rememberStart();
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    if (!shot) throw new Error(`No shot ${shotNumber}.`);
    const takes = shotTakes(shot);
    if (!takes.length) throw new Error(`Shot ${shotNumber} has no video yet; film it first.`);
    const targets = options.compareVersions ? takes.slice(-MOST_TAKES_COMPARED) : [shot.videoUrl || takes[takes.length - 1]];
    const aligned = alignShotToConcept(shot, references);
    const referenceSources = resolveShotReferenceImages(shot, aligned, shot.outfitSelections)
        .filter((item) => item.kind === 'character' || item.kind === 'outfit')
        .slice(0, 4);
    const referenceImages = (await Promise.all(referenceSources.map(async (item) => {
        try {
            const image = await getBase64FromUrl(item.url);
            return { base64: image.base64, mimeType: image.mimeType, label: `${item.kind} reference — ${item.label}` };
        } catch {
            return null;
        }
    }))).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    const input: VideoReviewShotInput = {
        label: asStarted(() => formatShotLabel(shot)),
        description: shot.description,
        videoPrompt: shot.filmingContinuityRefinedPrompt || shot.motionPrompt || shot.prompt,
        cameraMove: shot.cameraMovementPreset,
        characters: aligned.characters || shot.characters || [],
        environment: aligned.environment ?? shot.environment,
        dialogue: extractDialogueLine(shot),
        populated: isPopulatedShot(shot),
        aspectRatio: asStarted(() => resolveShotEffectiveAspectRatio(shot)),
    };
    const referenceLabels = referenceImages.map(({ label }) => ({ label }));
    const prompt = buildVideoReviewPrompt(input, referenceLabels);
    const version = (url: string) => takes.indexOf(url) + 1;
    setVideoReviewRunningShots((prev) => (prev.includes(shotNumber) ? prev : [...prev, shotNumber]));
    try {
        const reviews: ShotVideoReview[] = [];
        const errors: string[] = [];
        for (const url of targets) {
            if (options.isCancelled?.()) break;
            const existing = options.force ? null : videoReviewFor(shot, url);
            if (existing) { reviews.push(existing); continue; }
            try {
                reviews.push(await reviewShotVideoWithGemini({ video: url, videoUrl: url, prompt, references: referenceImages }));
            } catch (reviewError) {
                errors.push(`v${version(url)}: ${reviewError instanceof Error ? reviewError.message : String(reviewError)}`);
            }
        }
        let comparison: ShotVideoTakeComparison | null = null;
        const reviewed = targets.filter((url) => reviews.some((review) => review.videoUrl === url));
        if (options.compareVersions && reviewed.length > 1 && !options.isCancelled?.()) {
            let parsed: Awaited<ReturnType<typeof compareShotVideoTakesWithGemini>> | null = null;
            try {
                parsed = await compareShotVideoTakesWithGemini({
                    takes: reviewed,
                    prompt: buildTakeComparisonPrompt(input, reviewed.map((url) => `take v${version(url)}${url === shot.videoUrl ? ' (currently selected)' : ''}`), referenceLabels),
                    references: referenceImages,
                });
            } catch (compareError) {
                errors.push(`comparison: ${compareError instanceof Error ? compareError.message : String(compareError)}`);
            }
            // A failed comparison call keeps an earlier side-by-side verdict over the same takes.
            const earlier = shot.videoTakeComparison;
            comparison = !parsed && earlier?.decidedBy === 'comparison' && earlier.ranking.every((entry) => reviewed.includes(entry.videoUrl)) && earlier.ranking.length === reviewed.length
                ? earlier
                : pickBestTake(reviewed, reviews, parsed?.comparison ?? null, { model: parsed?.model });
        }
        if (!reviews.length) throw new Error(errors.join(' · ') || 'No take was reviewed.');
        const selectBest = Boolean(options.selectBest && comparison);
        setShotPrompts((prev) => prev.map((entry) => {
            if (entry.shot !== shotNumber) return entry;
            const entryTakes = shotTakes(entry);
            let next: ShotPrompt = { ...entry, videoReviews: mergeVideoReviews(entry.videoReviews, reviews, entryTakes) };
            if (comparison) next.videoTakeComparison = comparison;
            if (selectBest && comparison && entryTakes.includes(comparison.bestVideoUrl)) next = selectTake(next, comparison.bestVideoUrl);
            return next;
        }));
        return { shot: shotNumber, takes, reviews, comparison, selectedVideoUrl: selectBest && comparison ? comparison.bestVideoUrl : shot.videoUrl, error: errors.length ? errors.join(' · ') : undefined };
    } finally {
        setVideoReviewRunningShots((prev) => prev.filter((entry) => entry !== shotNumber));
    }
};

/** Filming UI: review takes of one or more shots, errors go to the error banner. */
export const handleReviewShotVideos = async (shotNumbers: number[], options: { compareVersions?: boolean; force?: boolean } = {}) => {
    const { shotPrompts } = projectStore.get();
    const asStarted = rememberStart();
    setError(null);
    const failures: string[] = [];
    for (const shotNumber of shotNumbers) {
        const entry = shotPrompts.find((item) => item.shot === shotNumber);
        try {
            const result = await asStarted(() => reviewShotVideoTakes(shotNumber, {
                compareVersions: options.compareVersions ?? (entry ? shotTakes(entry).length > 1 : false),
                force: options.force,
            }));
            if (result.error) failures.push(`Shot ${shotNumber} — ${result.error}`);
        } catch (reviewError) {
            failures.push(`Shot ${shotNumber} — ${reviewError instanceof Error ? reviewError.message : String(reviewError)}`);
        }
    }
    if (failures.length) setError(`Take review: ${failures.join(' · ')}`);
};

export const selectShotTake = (shotNumber: number, videoUrl: string) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    return setShotPrompts((prev) => prev.map((entry) => (
        entry.shot === shotNumber ? selectTake(entry, videoUrl) : entry
    )));
};

export const appendToMotionPrompt = (shotNumber: number, fix: string) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    return setShotPrompts((prev) => prev.map((entry) => {
        if (entry.shot !== shotNumber) return entry;
        const base = (entry.motionPrompt || '').trim();
        if (base.includes(fix.trim())) return entry;
        // The must-have leads: models tend to ignore sentences appended at the end of a prompt.
        return { ...entry, motionPrompt: base ? `${fix.trim()} ${base}` : fix.trim(), filmingContinuityRefinedPrompt: undefined };
    }));
};
