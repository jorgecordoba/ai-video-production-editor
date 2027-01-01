import type { AngleMetadata, ReferenceItem, ShotContinuityReview, ShotPrompt } from '../types';
import type { ContinuityImageRole } from '../utils/visualContinuity';
import { establishingShotOf, nextInScreenOrder, previousInScreenOrder } from '../utils/shotOrder';
import { getBase64FromUrl } from '../utils/helpers';
import { splitScriptIntoScenes as splitScriptIntoSceneBlocks } from '../utils/directorScenes';
import { buildVisualContinuityPrompt, toShotContinuityReview } from '../utils/visualContinuity';
import { reviewShotVisualContinuity } from '../services/geminiService';
import { environmentPeopleClause, yawDistance } from '../utils/environmentAngles';
import { isGeminiEmbedding2Configured, reviewGeminiContinuityForRenderedShots } from '../services/geminiEmbeddingService';
import { withoutCastIdentityCopies, withoutOffCastCharacters } from '../utils/shotCast';
import { derived, rememberStart } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { alignShotToConcept, matchesRefName } from './conceptMatch.ts';
import { upsertGeminiContinuityReviewNote } from './contextMemory.ts';
import { agesOfShot, getOutfitLabelsForShot, hasOtherAges, resolveShotReferenceImages, withoutOtherAges } from './wardrobe.ts';
import { hub, setGeminiContinuityReviewRunning, setIsLoading } from './state.ts';
import { editAngleImages } from './editModels.ts';
import { composeReferencePrompt, formatCameraAngleHintFromAngles } from './prompts/references.ts';
import { getStylePrompt } from './personas.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

export const getContinuityReviewedShots = derived(() => {
    const { shotPrompts } = projectStore.get();
    return shotPrompts.filter((shot) => Boolean(shot.continuityReview));
});

export const getContinuityPriorityQueue = derived(() => {
    const { shotPrompts } = projectStore.get();
    return [...shotPrompts]
            .filter((shot) => shot.continuityReview && shot.continuityReview.status !== 'aligned')
            .sort((a, b) => {
                const priorityDelta = (b.continuityReview?.priority || 0) - (a.continuityReview?.priority || 0);
                if (priorityDelta !== 0) return priorityDelta;
                return a.shot - b.shot;
            });
});

export const getContinuityPriorityRankMap = derived(() => {
    const continuityPriorityQueue = getContinuityPriorityQueue();
    return new Map(continuityPriorityQueue.map((shot, index) => [shot.shot, index + 1]));
});

export const getContinuityReviewStats = derived(() => {
    const continuityReviewedShots = getContinuityReviewedShots();
    const aligned = continuityReviewedShots.filter((shot) => shot.continuityReview?.status === 'aligned').length;
    const watch = continuityReviewedShots.filter((shot) => shot.continuityReview?.status === 'watch').length;
    const drift = continuityReviewedShots.filter((shot) => shot.continuityReview?.status === 'drift').length;
    const averageScore = continuityReviewedShots.length > 0
        ? Math.round(
            continuityReviewedShots.reduce((sum, shot) => sum + (shot.continuityReview?.score || 0), 0) / continuityReviewedShots.length,
        )
        : null;
    const latestReviewedAt = continuityReviewedShots
        .map((shot) => shot.continuityReview?.reviewedAt || '')
        .filter(Boolean)
        .sort()
        .pop() || null;
    return {
        aligned,
        watch,
        drift,
        averageScore,
        latestReviewedAt,
    };
});

export const getContinuitySuggestion = (shot: ShotPrompt, previousShot?: ShotPrompt) => {
    if (!previousShot) {
        return { canApply: false, shouldUse: false, reason: 'No previous shot found.' };
    }
    if (!previousShot.imageUrl) {
        return { canApply: false, shouldUse: false, reason: 'Previous shot has no frame yet.' };
    }
    const currentCharacters = shot.characters || [];
    const previousCharacters = previousShot.characters || [];
    const sharedCharacters = currentCharacters.filter((name) =>
        previousCharacters.some((prev) => matchesRefName(prev, name))
    );
    const environmentMatch = Boolean(
        shot.environment && previousShot.environment && matchesRefName(shot.environment, previousShot.environment)
    );
    if (sharedCharacters.length === 0 && !environmentMatch) {
        return {
            canApply: true,
            shouldUse: false,
            reason: 'No shared characters or environment detected.',
        };
    }
    const reasons: string[] = [];
    if (sharedCharacters.length > 0) {
        reasons.push(`Shared characters: ${sharedCharacters.join(', ')}`);
    }
    if (environmentMatch) {
        reasons.push('Same environment');
    }
    return {
        canApply: true,
        shouldUse: true,
        reason: reasons.join('. '),
    };
};

export const getContinuityReviewTone = (status?: ShotContinuityReview['status']) => {
    switch (status) {
        case 'drift':
            return {
                pill: 'border-red-500/30 bg-red-500/10 text-red-100',
                text: 'text-red-200',
                accent: 'text-red-300',
            };
        case 'watch':
            return {
                pill: 'border-amber-500/30 bg-amber-500/10 text-amber-100',
                text: 'text-amber-200',
                accent: 'text-amber-300',
            };
        default:
            return {
                pill: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100',
                text: 'text-emerald-200',
                accent: 'text-emerald-300',
            };
    }
};

export const formatContinuityStatusLabel = (status?: ShotContinuityReview['status']) => {
    if (status === 'drift') return 'Drift';
    if (status === 'watch') return 'Watch';
    return 'Aligned';
};

export const applyGeminiContinuityReviewToShots = (
    shots: ShotPrompt[],
    reviews: Array<{ shot: number; review: ShotContinuityReview }>,
    targetShots?: number[],
) => {
    const reviewMap = new Map(reviews.map((entry) => [entry.shot, entry.review]));
    const targetSet = targetShots?.length ? new Set(targetShots) : null;

    return shots.map((entry) => {
        if (targetSet && !targetSet.has(entry.shot)) {
            return entry;
        }

        const review = reviewMap.get(entry.shot);
        const cleanedNotes = (entry.analysisNotes || []).filter((item) => !item.startsWith('Gemini Continuity Review'));

        if (!review) {
            return {
                ...entry,
                continuityReview: undefined,
                analysisNotes: cleanedNotes,
            };
        }

        return {
            ...entry,
            continuityReview: review,
            analysisNotes: upsertGeminiContinuityReviewNote(
                cleanedNotes,
                `Gemini Continuity Review (${review.model || 'gemini'}): ${review.summary}`,
            ),
        };
    });
};

/**
 * Visual continuity review of one frame (the shot's own or a candidate): Gemini looks at it next to
 * the frames before and after it ON SCREEN and the cast / outfit / location references.
 */
export const reviewShotFrameVisually = async (shotNumber: number, options?: { candidateUrl?: string; shots?: ShotPrompt[]; excludedUrls?: readonly string[] }): Promise<ShotContinuityReview> => {
    const { shotPrompts, references, storyBible } = projectStore.get();
    const { referenceAspectRatio } = hub.get();
    const asStarted = rememberStart();
    const list = options?.shots || shotPrompts;
    const shot = list.find((entry) => entry.shot === shotNumber);
    const frameUrl = options?.candidateUrl || shot?.imageUrl;
    if (!shot || !frameUrl) throw new Error(`Shot ${shotNumber} has no frame to review.`);
    const label = (entry: ShotPrompt) => entry.shotLabel || (Number.isFinite(entry.sceneNumber) ? `${entry.sceneNumber}.${entry.sceneShotNumber ?? entry.shot}` : String(entry.shot));
    const hasFrame = (entry: ShotPrompt) => Boolean(entry.imageUrl) && entry.shot !== shotNumber;
    // One that shows somebody at another age is no model for this one (#242).
    const sameAges = <T extends ShotPrompt>(entry: T | null | undefined) => (entry && !hasOtherAges(entry, shot) ? entry : undefined);
    const previous = sameAges(previousInScreenOrder(list, shotNumber, { where: hasFrame }));
    const next = sameAges(nextInScreenOrder(list, shotNumber, { where: hasFrame, sameScene: true }));
    const aligned = alignShotToConcept(shot, references);
    const sources: Array<{ role: ContinuityImageRole; url: string; label: string }> = [{ role: 'current', url: frameUrl, label: `current frame — shot ${label(shot)}` }];
    if (previous?.imageUrl) sources.push({ role: 'previous', url: previous.imageUrl, label: `previous shot on screen — ${label(previous)}` });
    if (next?.imageUrl) sources.push({ role: 'next', url: next.imageUrl, label: `next shot on screen — ${label(next)}` });
    const establishing = sameAges(establishingShotOf(list, shotNumber, hasFrame));
    if (establishing?.imageUrl && establishing.shot !== previous?.shot && establishing.shot !== next?.shot) {
        sources.push({ role: 'establishing', url: establishing.imageUrl, label: `establishing wide shot of this scene — ${label(establishing)}: the geography every shot must match` });
    }
    resolveShotReferenceImages(shot, aligned, shot.outfitSelections).slice(0, 6).forEach((item) => {
        sources.push({ role: item.kind === 'environment' ? 'location' : item.kind, url: item.url, label: `${item.kind} reference — ${item.label}` });
    });
    // Images unticked in the storyboard review are not sent to the continuity review either (#33).
    const excludedSources = new Set(options?.excludedUrls || []);
    const loaded = (await Promise.all(sources.filter((source) => source.role === 'current' || !excludedSources.has(source.url)).map(async (source) => {
        try {
            const image = await getBase64FromUrl(source.url);
            return { ...source, base64: image.base64, mimeType: image.mimeType };
        } catch {
            return null;
        }
    }))).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    if (!loaded.some((entry) => entry.role === 'current')) throw new Error('Could not load the frame for review.');

    const scene = splitScriptIntoSceneBlocks(storyBible.script || '').find((block) => block.sceneNumber === shot.sceneNumber);
    const prompt = buildVisualContinuityPrompt({
        shot: {
            label: label(shot),
            description: [shot.description, asStarted(() => agesOfShot(shot))].filter(Boolean).join(' '),
            prompt: shot.prompt,
            shotType: shot.shotTypePresetId,
            cameraAngle: shot.cameraAngle,
            cameraYaw: shot.cameraYaw,
            characters: aligned.characters || [],
            environment: aligned.environment,
            props: aligned.products,
            wardrobe: asStarted(() => getOutfitLabelsForShot(shot)),
        },
        previous: previous ? { label: label(previous), description: previous.description, sameScene: previous.sceneNumber === shot.sceneNumber, shotType: previous.shotTypePresetId, characters: previous.characters } : null,
        next: next ? { label: label(next), description: next.description, sameScene: true } : null,
        sceneText: scene?.text,
        aspectRatio: referenceAspectRatio,
        images: loaded.map(({ role, label: imageLabel }) => ({ role, label: imageLabel })),
    });
    const { verdict, model } = await reviewShotVisualContinuity(prompt, loaded.map(({ base64, mimeType, label: imageLabel }) => ({ base64, mimeType, label: imageLabel })));
    return toShotContinuityReview(verdict, { comparedShot: previous?.shot, model: `${model} (visual)` });
};

/** One new view of a reference from a camera yaw (e.g. 180° = the reverse side of a room), stored with its angles. */
/** Views that the app made of a place by itself, each with the id of the place: a yes to several images holds with them (#277). */
export const viewsMadeHere = new Map<string, string>();

export const generateReferenceAngleForYaw = async (reference: ReferenceItem, yaw: number, note?: string, options?: { stillCurrent?: () => boolean }) => {
    const stylePrompt = getStylePrompt();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    if (!reference.imageUrl) throw new Error(`${reference.name} has no base image yet.`);
    const baseImage = await getBase64FromUrl(reference.imageUrl);
    const reverse = Math.abs(yaw) >= 135;
    const prompt = [
        composeReferencePrompt(reference, { includeCamera: false }),
        formatCameraAngleHintFromAngles(yaw, 0),
        reverse
            ? 'reverse angle: the camera has turned around to show the opposite side of the same space — what was behind the camera in the reference'
            : 'the camera has moved around the same space to this new direction',
        note || '',
        reference.type === 'environment'
            ? environmentPeopleClause([reference.description, reference.prompt, note].filter(Boolean).join(' '))
            : 'same character, same outfit',
        'same exact identity, architecture, materials, colours and lighting as the reference',
        stylePrompt,
    ].filter(Boolean).join('. ');
    const images = await asStarted(() => editAngleImages(prompt, baseImage, { numOutputs: 1 }));
    const url = images[0]?.url;
    if (!url) throw new Error(`No ${yaw}° view came back for ${reference.name}.`);
    // Another project opened while the view was made: its references are not touched (#33).
    if (options?.stillCurrent && !options.stillCurrent()) throw new Error(`The ${yaw}° view of ${reference.name} finished after another project was opened; it was not added.`);
    const meta: AngleMetadata = {
        id: `angle-${Date.now()}`, url, yaw, pitch: 0,
        label: reverse ? `Reverse (${yaw}°)` : `${yaw}°`,
        description: note?.trim() || undefined,
    };
    viewsMadeHere.set(url, reference.id);
    // A new view for (nearly) the same angle replaces the old one instead of piling up beside it.
    setReferences((prev) => prev.map((ref) => {
        if (ref.id !== reference.id) return ref;
        const replaced = (ref.multiAngleMeta || []).filter((angle) => typeof angle.yaw === 'number' && Math.abs(angle.pitch ?? 0) <= 25 && yawDistance(angle.yaw, yaw) <= 10);
        const replacedUrls = new Set(replaced.map((angle) => angle.url));
        return {
            ...ref,
            multiAngleUrls: [...(ref.multiAngleUrls || []).filter((entry) => !replacedUrls.has(entry)), url],
            multiAngleMeta: [...(ref.multiAngleMeta || []).filter((angle) => !replaced.includes(angle)), meta],
        };
    }));
    return url;
};

export const handleRunGeminiContinuityReview = async (
    targetShots?: number[],
    options?: { silent?: boolean; nextShots?: ShotPrompt[]; mode?: 'rendered' | 'storyboard'; excludedUrls?: readonly string[] },
) => {
    const { shotPrompts, references, storyBible } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const asStarted = rememberStart();
    if (!isGeminiEmbedding2Configured()) {
        throw new Error('Add a Gemini API key in Settings to check for drift.');
    }

    // Saved Context References naming a character outside a shot's cast are not continuity
    // targets: the review would flag them as missing and a refine would pull them into the shot.
    const sourceShots = (options?.nextShots || shotPrompts).map((entry) => (entry.contextReferences?.length
        ? (() => {
            const cast = alignShotToConcept(entry, references).characters;
            return { ...entry, contextReferences: withoutOtherAges(entry, withoutCastIdentityCopies(withoutOffCastCharacters(entry.contextReferences, references, cast), references, cast)) };
        })()
        : entry));
    const reviewableShots = sourceShots.filter((shot) =>
        (targetShots?.length ? targetShots.includes(shot.shot) : true) && Boolean(shot.videoUrl || shot.imageUrl || shot.startFrameUrl),
    );

    if (reviewableShots.length === 0) {
        return {
            reviewedCount: 0,
            summary: 'No filmed shots to check for drift.',
            shotReviews: [],
            model: 'gemini-embedding-2-preview',
        };
    }

    setGeminiContinuityReviewRunning(true);
    if (!options?.silent) {
        setIsLoading('Checking the shots for drift…');
    }

    try {
        // Visual review (looks at the frames); the embedding similarity review is only the fallback.
        let result: Awaited<ReturnType<typeof reviewGeminiContinuityForRenderedShots>>;
        try {
            const shotReviews: Array<{ shot: number; review: ShotContinuityReview }> = [];
            for (const entry of reviewableShots) {
                if (!entry.imageUrl) continue;
                try {
                    shotReviews.push({ shot: entry.shot, review: await asStarted(() => reviewShotFrameVisually(entry.shot, { shots: sourceShots, excludedUrls: options?.excludedUrls })) });
                } catch (shotError) {
                    console.warn(`Visual continuity review failed for shot ${entry.shot}`, shotError);
                }
            }
            if (shotReviews.length === 0) throw new Error('No frames for the visual review.');
            const drifting = shotReviews.filter((entry) => entry.review.status !== 'aligned').length;
            result = {
                ok: true,
                model: shotReviews[0].review.model || 'gemini (visual)',
                reviewedCount: shotReviews.length,
                summary: drifting ? `${drifting} of ${shotReviews.length} shot(s) need attention.` : `All ${shotReviews.length} shot(s) cut cleanly.`,
                shotReviews,
            };
        } catch (visualError) {
            console.warn('Visual continuity review unavailable, using embedding similarity.', visualError);
            result = await reviewGeminiContinuityForRenderedShots({
                storyBible,
                references,
                shotPrompts: sourceShots,
                targetShots,
                mode: options?.mode,
                castNamesForShot: (entry) => alignShotToConcept(entry, references).characters,
                excludedUrls: options?.excludedUrls,
            });
        }

        if (!result.ok) {
            throw new Error(result.error || 'The check for drift failed.');
        }

        if (!options?.nextShots) {
            setShotPrompts((prev) => applyGeminiContinuityReviewToShots(prev, result.shotReviews, targetShots));
        }

        return result;
    } finally {
        setGeminiContinuityReviewRunning(false);
        if (!options?.silent) {
            setIsLoading(false);
        }
    }
};
