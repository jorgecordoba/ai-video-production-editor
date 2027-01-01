import type { ShotPrompt } from '../types';
import type { FilmingModelSettings } from '../utils/filmingShotSettings';
import type { LabelledFilmingImage, ShotFilmingReference } from '../utils/filmingShotReferences';
import type { AudioReference } from '../utils/audioReferences';
import type { RunwayImageMode } from '../services/runwayVideoRequest';
import { GEMINI_OMNI_FLASH_MODEL, geminiOmniImagesText } from '../services/geminiOmniVideo';
import { filmingModelFlags } from '../utils/filmingShotSettings';
import { runwayReferencesBesideFrames } from '../services/runwayVideoOptions';
import { PIXVERSE_C1_REFERENCE, buildReferenceImagesLine, orderShotFilmingImages, withPixverseNames } from '../utils/filmingShotReferences';
import { isStructuredShotPrompt } from '../utils/shotVideoPrompt';
import { castAndSpeakers, promptHasEndFrameNote, stripContinuityAnchorClauses } from '../utils/shotCast';
import { adaptPromptForModel } from '../services/promptStyle';
import { buildReferenceAudioLine, cleanAudioLabel, planShotAudioReferences } from '../utils/audioReferences';
import { draftEnhancePending } from '../utils/runwayPendingTasks';
import { RUNWAY_DRAFT_TTL_MS } from '../services/runwayVideoModels';
import { resolveShotFilmingSettings, shotFilmingDurationSeconds } from './filmingSettings.ts';
import { resolveShotFilmingReferences } from './wardrobe.ts';
import {
    applyCameraMovementToPrompt,
    applyFilmingAspectRatioToPrompt,
    getCameraMovementPreset,
    resolveFilmingDeliveryAspectRatio,
    resolveShotEffectiveAspectRatio,
} from './prompts/shotPromptText.ts';
import { applyPersonaToPrompt } from './personas.ts';
import { buildVeoElementsHintForShot } from './kling.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { alignShotToConcept, findRefByName } from './conceptMatch.ts';
import { agesText } from '../utils/shotAge.ts';
import { projectStore } from '../project/session.ts';

/** Does this shot's request carry its end frame? */
export const shotSendsEndFrame = (shot: ShotPrompt, settings: FilmingModelSettings) => {
    if (!shot.endFrameUrl) return false;
    const model = settings.videoModel;
    // Gemini Omni Flash takes an end frame only beside a start frame (#22): without one it is not sent, shown or described.
    if (model === GEMINI_OMNI_FLASH_MODEL && !resolveShotStartFrameUrl(shot)) return false;
    return filmingModelFlags(model, settings).usesEndFrame;
};

/** The start frame Filming sends (none for a references-only Burst Frame). */
/** The shot films from its end frame alone (Advanced: "No start frame"), on a model that allows it. */
export const shotFilmsFromEndFrameOnly = (shot: ShotPrompt, settings: FilmingModelSettings = resolveShotFilmingSettings(shot)) => Boolean(
    // Exactly true: a hand-edited project file with "no" or 1 does not drop the start frame.
    shot.filmingEndFrameOnly === true && shot.endFrameUrl && !shot.burstFrame?.prompt?.trim()
    && filmingModelFlags(settings.videoModel, settings).filmsFromEndFrameAlone,
);

export const resolveShotStartFrameUrl = (shot: ShotPrompt, settings?: FilmingModelSettings) => {
    const burstReferences = shot.burstFrame?.prompt?.trim() ? (shot.burstFrame.references || []).filter((ref) => ref.imageUrl) : [];
    if (shotFilmsFromEndFrameOnly(shot, settings)) return undefined;
    return shot.burstFrame?.source === 'references' && burstReferences.length ? undefined : (shot.startFrameUrl || shot.imageUrl);
};

/**
 * The labelled images a reference-capable model receives, in order. Seedance Omni, H3, PixVerse
 * and Runway in references mode get the start frame as Image 1; Kling 4.0 and O3 send their
 * frames separately (see runwayReferencesBesideFrames).
 */
export const selectShotFilmingImages = (shot: ShotPrompt, settings: FilmingModelSettings, extra: ShotFilmingReference[] = []): LabelledFilmingImage[] => {
    const flags = filmingModelFlags(settings.videoModel, settings);
    if (flags.referenceImageLimit === 0) return [];
    const startFrameUrl = resolveShotStartFrameUrl(shot);
    const own = resolveShotFilmingReferences(shot);
    const references = [...own, ...extra.filter((ref) => !own.some((item) => item.url === ref.url))];
    const frames = (startFrameUrl ? 1 : 0) + (startFrameUrl && shotSendsEndFrame(shot, settings) ? 1 : 0);
    const besideFrames = runwayReferencesBesideFrames(settings.videoModel, frames, Boolean(startFrameUrl));
    // Gemini Omni Flash: the end frame takes one of the 6 images (#71).
    const limit = flags.referenceImageLimit - (settings.videoModel === GEMINI_OMNI_FLASH_MODEL && frames === 2 ? 1 : 0);
    return orderShotFilmingImages({ references, startFrameUrl, limit, besideFrames });
};

/**
 * The shot prompt after the camera preset, end-frame note, persona, aspect guidance, continuity
 * anchors and per-model shaping (what Filming does before the continuity loop).
 */
export const composeShotFilmingPrompt = (shot: ShotPrompt, settings: FilmingModelSettings, basePrompt: string, continuityAnchors: string[] = []) => {
    let prompt = basePrompt;
    const structuredPrompt = isStructuredShotPrompt(prompt);
    const movementPreset = getCameraMovementPreset(shot.cameraMovementPreset);
    // The chosen move is a trailing line, also on block-structured prompts (it is not saved into the user's text).
    if (movementPreset?.prompt) prompt = applyCameraMovementToPrompt(prompt, movementPreset.prompt);
    if (shotSendsEndFrame(shot, settings) && !promptHasEndFrameNote(prompt)) {
        prompt = structuredPrompt
            ? `${prompt}\nThe end frame reference image is the final frame; match its composition.`
            : `${prompt}. End frame reference provided; match the final frame composition.`;
    }
    const { references } = projectStore.get();
    const ages = agesText(shot, alignShotToConcept(shot, references).characters.flatMap((name) => findRefByName(references, name, (ref) => ref.type === 'character') ?? []));
    if (ages && !prompt.includes(ages)) prompt = structuredPrompt ? `${prompt}\n${ages}` : `${prompt.replace(/[.\s]+$/, '')}. ${ages}`;
    if (structuredPrompt) return { prompt, structuredPrompt };
    prompt = applyPersonaToPrompt(prompt, shot);
    prompt = applyFilmingAspectRatioToPrompt(prompt, shot, settings);
    if (continuityAnchors.length > 0) prompt = `${prompt}. Continuity anchors: preserve ${continuityAnchors.join(', ')} across the shot.`;
    // Kling wants short action + separate camera sentences, Veo cinematography-first with audio, Seedance numbered shots…
    prompt = adaptPromptForModel(settings.videoModel, prompt, {
        kind: 'video',
        aspectRatio: resolveFilmingDeliveryAspectRatio(settings) || resolveShotEffectiveAspectRatio(shot),
        hasReferences: Boolean(resolveShotStartFrameUrl(shot)),
        durationSeconds: shotFilmingDurationSeconds(shot, settings, Number(settings.durationSeconds) || 5),
    });
    return { prompt, structuredPrompt };
};

/** What the model finally reads: Veo/Grok element hints, and the REFERENCE IMAGES map for reference models. */
export const decorateShotPromptForModel = (model: string, prompt: string, extras: { veoElementsHint?: string; images: LabelledFilmingImage[]; audio?: Array<Pick<AudioReference, 'source' | 'character' | 'line' | 'voiceKey'>>; onScreen?: (character: string) => boolean; endFrame?: boolean }) => {
    // Omni takes no roles in the request: the text says which image is a frame and which a reference (#71).
    if (model === GEMINI_OMNI_FLASH_MODEL) return [prompt, geminiOmniImagesText(extras.images, Boolean(extras.endFrame))].filter(Boolean).join('\n\n');
    if (model === 'grok-imagine-video' || model.startsWith('veo-')) return [prompt, extras.veoElementsHint].filter(Boolean).join(' ');
    const imagesLine = buildReferenceImagesLine(extras.images, 0, model);
    // Which voice is whose (#59): the REFERENCE AUDIO map, in the order the clips are sent.
    const body = model === PIXVERSE_C1_REFERENCE ? withPixverseNames(prompt, extras.images.length) : prompt;
    return [body, imagesLine, buildReferenceAudioLine(extras.audio || [], extras.onScreen)].filter(Boolean).join('\n\n');
};

/** Read-only preview of the prompt the model will get (continuity anchors and Gemini references are added at film time). */
export const previewShotFilmingPrompt = (shot: ShotPrompt, settings: FilmingModelSettings) => {
    const burstPrompt = shot.burstFrame?.prompt?.trim() || '';
    const base = burstPrompt || stripContinuityAnchorClauses(shot.filmingContinuityRefinedPrompt?.trim() || shot.motionPrompt?.trim() || '');
    if (!base) return { prompt: '', images: [] as LabelledFilmingImage[] };
    const composed = burstPrompt ? burstPrompt : composeShotFilmingPrompt(shot, settings, base).prompt;
    const images = selectShotFilmingImages(shot, settings);
    const veoElementsHint = settings.videoModel.startsWith('veo-') ? buildVeoElementsHintForShot(shot, settings) : '';
    // A Burst Frame prompt goes verbatim without audio (same as the render).
    const audio = burstPrompt ? [] : planShotAudioReferences(shot.filmingAudioReferences, settings.videoModel, settings.runwayImageMode as RunwayImageMode, images.length).sent;
    return { prompt: decorateShotPromptForModel(settings.videoModel, applyFilmingAspectRatioToPrompt(composed, shot, settings), { veoElementsHint, images, audio, onScreen: onScreenIn(shot), endFrame: shotSendsEndFrame(shot, settings) }), images };
};

/** Pick a camera movement preset for a shot; its move is written into the motion prompt. */
export const applyShotCameraPreset = (shotNumber: number, presetId: string) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    // The move is added to the prompt at film time (Final prompt); the user's text is not edited.
    setShotPrompts(prev => prev.map(s => {
        if (s.shot !== shotNumber) return s;
        return {
            ...s,
            cameraMovementPreset: presetId,
            filmingContinuityRefinedPrompt: undefined,
            filmingContinuityRefinementSummary: undefined,
            filmingContinuityRefinementPasses: undefined,
            continuityReview: undefined,
        };
    }));
};

/** Is this audio clip's character in the shot's picture (its cast)? Others are heard off screen (#67). */
export const onScreenIn = (shot: ShotPrompt) => {
    const { references } = projectStore.get();
    const seen = castAndSpeakers(alignShotToConcept(shot, references).characters, undefined, references).map((ref) => cleanAudioLabel(ref.name).slice(0, 100));
    return (character: string) => seen.includes(character);
};

/** The shot's shown take if it is a Runway Seedance draft, with what can be done with it. */
export const shotDraftTake = (shot: ShotPrompt) => {
    const draft = shot.videoUrl ? shot.runwayDrafts?.find((entry) => entry.videoUrl === shot.videoUrl) : undefined;
    if (!draft) return null;
    const state: 'ready' | 'upscaling' | 'upscaled' | 'expired' = shot.isUpscalingDraft || draftEnhancePending(shot, draft.taskId) ? 'upscaling'
        : draft.upscaledUrl ? 'upscaled'
            : Date.now() - Date.parse(draft.createdAt) > RUNWAY_DRAFT_TTL_MS ? 'expired' : 'ready';
    return { draft, state };
};
