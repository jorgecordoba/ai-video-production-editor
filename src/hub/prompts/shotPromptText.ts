import { videoModelSpec } from '../../services/videoModels';
import type { ReferenceItem, ShotPrompt } from '../../types';
import type { FilmingModelSettings } from '../../utils/filmingShotSettings';
import type { ShotVideoPromptRequest } from '../../utils/shotVideoPrompt';
import type { AspectRatioOption } from '../types.ts';
import type { FilmingVideoModel } from '../models.ts';
import type { PosePreset } from './presets.ts';
import { filmingModelFlags, sendsKlingAspectRatio } from '../../utils/filmingShotSettings';
import { isRunwayVideoModel } from '../../services/runwayVideoModels';
import { shownRunwayAspectRatio } from '../../services/runwayVideoOptions';
import { GEMINI_OMNI_FLASH_MODEL, geminiOmniAspectOrDefault } from '../../services/geminiOmniVideo';
import { findCharacterReferences } from '../../utils/shotCast';
import { referencesInShot } from '../../utils/shotAge.ts';
import { MAX_RULES_IN_SHOT, parseDoDont, rulesWithin } from '../../utils/doDont.ts';
import { shotDialogue } from '../../utils/scriptPassages';
import { nextInScreenOrder, previousInScreenOrder, screenOrder } from '../../utils/shotOrder';
import { numberFilmingImages } from '../../utils/filmingShotReferences';
import { SHOT_TYPE_PRESETS } from '../../data/shotTypeData';
import { LIGHTING_PRESETS } from '../../data/lightingData';
import { CAMERA_MOVEMENT_PRESETS, CAMERA_PRESETS, LENS_PRESETS } from './presets.ts';
import { hub } from '../state.ts';
import { getGlobalFilmingSettings, resolveShotFilmingSettings, shotFilmingDurationSeconds } from '../filmingSettings.ts';
import { buildAspectRatioPromptHint, isCinemascopeRatio, resolveLightingPresetId, resolveShotTypePresetId } from './style.ts';
import { alignShotToConcept, findRefByName } from '../conceptMatch.ts';
import { projectStore } from '../../project/session.ts';
import { rememberStart } from '../../state/store.ts';
import { selectShotFilmingImages } from '../filming.ts';
import { getStylePrompt } from '../personas.ts';

export const getCameraMovementPreset = (presetId?: string) => CAMERA_MOVEMENT_PRESETS.find(preset => preset.id === presetId);

export const applyCameraMovementToPrompt = (prompt: string, movementPrompt: string) => {
    const cleanMovement = movementPrompt.trim();
    if (!cleanMovement) return prompt.trim();
    const base = prompt.trim();
    const lowerBase = base.toLowerCase();
    const lowerMovement = cleanMovement.toLowerCase();
    if (lowerBase.includes(lowerMovement)) return base;
    if (!base) return `Camera movement: ${cleanMovement}.`;
    return `${base}\nCamera movement: ${cleanMovement}.`;
};

export const appendPromptClause = (prompt: string, clause?: string) => {
    const cleanPrompt = (prompt || '').trim();
    const cleanClause = (clause || '').trim();
    if (!cleanClause) return cleanPrompt;
    if (cleanPrompt.toLowerCase().includes(cleanClause.toLowerCase())) {
        return cleanPrompt;
    }
    const normalizedPrompt = cleanPrompt.replace(/[.\s]+$/, '');
    return normalizedPrompt ? `${normalizedPrompt}. ${cleanClause}` : cleanClause;
};

export const resolveShotLensPreset = (shot: ShotPrompt) =>
    {
    const { lensPresetId } = hub.get();
    return LENS_PRESETS.find((preset) => preset.id === (shot.lensPresetId || lensPresetId));
};

export const resolveShotEffectiveAspectRatio = (shot: ShotPrompt): AspectRatioOption =>
    {
    const { referenceAspectRatio } = hub.get();
    return resolveShotLensPreset(shot)?.aspectRatioOverride || referenceAspectRatio;
};

export const resolveFilmingDeliveryAspectRatio = (settings: FilmingModelSettings = getGlobalFilmingSettings()) => {
    const model = settings.videoModel;
    if (filmingModelFlags(model).isKlingFalVideoModel) return sendsKlingAspectRatio(model) ? settings.klingAspectRatio : undefined;
    const group = videoModelSpec(model)?.settings;
    if (group === 'ltx-2.3-fast' || group === 'ltx-2.3-pro') return settings.ltxAspectRatio;
    if (group === 'p-video') return settings.pVideoAspectRatio;
    if (isRunwayVideoModel(model)) return shownRunwayAspectRatio(model, settings.runwayAspectRatio);
    if (model === GEMINI_OMNI_FLASH_MODEL) return geminiOmniAspectOrDefault(settings.geminiOmniAspectRatio);
    return undefined;
};

export const buildFilmingAspectRatioGuidance = (shot: ShotPrompt, settings: FilmingModelSettings = getGlobalFilmingSettings()) => {
    const { referenceAspectRatio } = hub.get();
    const lensPreset = resolveShotLensPreset(shot);
    const effectiveAspectRatio = lensPreset?.aspectRatioOverride || referenceAspectRatio;
    const deliveryAspectRatio = resolveFilmingDeliveryAspectRatio(settings);
    if (deliveryAspectRatio === '9:16') {
        return 'deliver as native 9:16 vertical cinema, keep the subject centered on the X-axis with disciplined headroom, favor top-to-bottom motion or centered push-ins, avoid lateral drift that clips faces or limbs, and keep critical action inside the centered safe zone';
    }
    if (isCinemascopeRatio(effectiveAspectRatio)) {
        return `${buildAspectRatioPromptHint(effectiveAspectRatio, lensPreset?.aspectRatioHint)}, preserve widescreen blocking, panoramic staging, side negative space, and horizontal travel even if the render container is standard 16:9`;
    }
    return '';
};

export const applyFilmingAspectRatioToPrompt = (prompt: string, shot: ShotPrompt, settings: FilmingModelSettings = getGlobalFilmingSettings()) =>
        appendPromptClause(prompt, buildFilmingAspectRatioGuidance(shot, settings));

/**
 * Dialogue lines whose speaker is a Concept character not in the shot's cast are heard off screen (#68).
 * An unknown name stays as it is; an ambiguous one is off screen only when none of its matches is cast.
 */
export const markOffScreenLines = <L extends { speaker?: string; line: string }>(shot: ShotPrompt, lines: L[]): Array<L & { offScreen?: boolean }> => {
    const { references } = projectStore.get();
    const cast = alignShotToConcept(shot, references).characters
        .map((name) => findRefByName(references, name, (ref) => ref.type === 'character'))
        .filter((ref): ref is ReferenceItem => Boolean(ref));
    return lines.map((line) => {
        const found = line.speaker ? findCharacterReferences(references, line.speaker) : [];
        return found.length > 0 && !found.some((ref) => cast.includes(ref)) ? { ...line, offScreen: true } : line;
    });
};

/** Everything a shot's video prompt needs for the acting ladder and continuity (see utils/shotVideoPrompt). */
export const buildShotVideoPromptContext = (shot: ShotPrompt, settings: FilmingModelSettings = resolveShotFilmingSettings(shot)): ShotVideoPromptRequest => {
    const { references, shotPrompts } = projectStore.get();
    const asStarted = rememberStart();
    const videoModel = settings.videoModel as FilmingVideoModel;
    const videoDurationSeconds = settings.durationSeconds;
    // The shot's cast as Filming sends it (cast list, or names in the shot's own text).
    const castRefs = alignShotToConcept(shot, references).characters
        .map((name) => findRefByName(referencesInShot(shot, references), name, (ref) => ref.type === 'character'))
        .filter((ref): ref is ReferenceItem => Boolean(ref));
    const speaker = shot.voiceCharacterId ? references.find((ref) => ref.id === shot.voiceCharacterId)?.name : undefined;
    const describeShot = (entry: ShotPrompt) => {
        const who = entry.voiceCharacterId ? references.find((ref) => ref.id === entry.voiceCharacterId)?.name : undefined;
        // Every line said in that shot, not only one voice (#67).
        const said = shotDialogue(entry, who, { maxLines: 6, maxChars: 160 }).map((turn) => `${turn.speaker ? `${turn.speaker}: ` : ''}"${turn.line}"`).join(' ');
        // The shot's own text as project material: one line, no control or format characters, no markup, capped (#69).
        const plainText = (value: unknown, max: number) => Array.from((typeof value === 'string' ? value.slice(0, max * 2) : '')
            .replace(/\p{Cf}/gu, '').replace(/[\p{Cc}\u2028\u2029<>]/gu, ' ').replace(/"/g, '”').replace(/\s+/g, ' ').trim()).slice(0, max).join('').trimEnd();
        return `${entry.shot === shot.shot ? '▶ ' : ''}${plainText(entry.shotLabel, 40) || `Shot ${Number.isFinite(entry.shot) ? entry.shot : '?'}`}: ${plainText(entry.description, 400) || plainText(entry.prompt, 400)}${said ? ` — ${said}` : ''}`;
    };
    const ordered = screenOrder(shotPrompts);
    const sameScene = ordered.filter((entry) => (shot.sceneNumber !== undefined && entry.sceneNumber === shot.sceneNumber)
        || (shot.sceneNumber === undefined && shot.sceneSlugline && entry.sceneSlugline === shot.sceneSlugline));
    const previous = previousInScreenOrder(shotPrompts, shot.shot);
    const next = nextInScreenOrder(shotPrompts, shot.shot);
    const sentImages = selectShotFilmingImages(shot, settings);
    // Gemini Omni Flash without references films from its frames or from text, not "from references" (#71).
    const usesReferences = filmingModelFlags(videoModel, settings).referenceImageLimit > 0
        && (videoModel !== GEMINI_OMNI_FLASH_MODEL || sentImages.some((image) => !image.isStartFrame));
    const short = (text?: string, max = 280) => (text || '').replace(/\s+/g, ' ').trim().slice(0, max);
    return {
        shotNumber: shot.shot,
        description: [shot.description, shot.continuityRefinedPrompt].filter(Boolean).join('\n'),
        framePrompt: shot.prompt?.trim() || undefined,
        modelLabel: videoModel,
        durationSeconds: shotFilmingDurationSeconds(shot, settings, Number(videoDurationSeconds) || 5),
        aspectRatio: resolveFilmingDeliveryAspectRatio(settings) || resolveShotEffectiveAspectRatio(shot),
        mode: usesReferences ? 'reference-to-video' : shot.imageUrl || sentImages.some((image) => image.isStartFrame) ? 'image-to-video' : 'text-to-video',
        // The same ordered list the request and the REFERENCE IMAGES line use (#65): with the start
        // frame sent as Image 1, the first reference is Image 2 in the prompt body too.
        references: usesReferences ? numberFilmingImages(sentImages, 0, videoModel) : undefined,
        characters: castRefs.map((ref) => ({
            name: ref.name,
            look: short(ref.prompt || ref.description),
            personality: short(ref.personalityNotes, 200),
            goals: short([ref.characterGoals, ref.characterArc].filter(Boolean).join('; '), 240),
            gestures: short(ref.gestureNotes, 200),
            voice: short(ref.voiceNotes, 160),
            speechStyle: short(ref.speechStyle, 160),
            ...(({ dos, donts }) => ({ dos: rulesWithin(dos, MAX_RULES_IN_SHOT), donts: rulesWithin(donts, MAX_RULES_IN_SHOT) }))(parseDoDont(ref.doDontRules)),
        })),
        environment: shot.environment,
        // Every line the shot's script says, whoever says it, plus a voiceover text of the user's own (#45, #67).
        // A speaker not in the shot's cast is heard off screen (#68): the line stays, nobody in frame says it.
        dialogue: (() => { const lines = asStarted(() => markOffScreenLines(shot, shotDialogue(shot, speaker, { maxChars: 800 }))); return lines.length ? lines : undefined; })(),
        cameraMovement: getCameraMovementPreset(shot.cameraMovementPreset)?.prompt,
        // The shots around this one (at most 10 each side), so a long scene keeps the request bounded.
        sceneShots: sameScene.length > 1 ? (() => {
            const at = Math.max(0, sameScene.findIndex((entry) => entry.shot === shot.shot));
            return sameScene.slice(Math.max(0, at - 10), at + 11).map(describeShot);
        })() : undefined,
        previousShot: previous ? describeShot(previous) : undefined,
        nextShot: next ? describeShot(next) : undefined,
    };
};

export const buildShotMotionPromptContext = (shot: ShotPrompt) => {
    const refinedPrompt = shot.continuityRefinedPrompt?.trim();
    return refinedPrompt
        ? [shot.description, `Refined storyboard continuity prompt: ${refinedPrompt}`].filter(Boolean).join('\n')
        : shot.description;
};

export const renderPosePreset = (preset: PosePreset, size: number = 512) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(2, Math.round(size * 0.012));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    preset.links.forEach(([from, to]) => {
        const start = preset.joints[from];
        const end = preset.joints[to];
        if (!start || !end) return;
        ctx.beginPath();
        ctx.moveTo(start.x * size, start.y * size);
        ctx.lineTo(end.x * size, end.y * size);
        ctx.stroke();
    });
    ctx.fillStyle = '#38bdf8';
    const radius = Math.max(3, Math.round(size * 0.015));
    Object.values(preset.joints).forEach(({ x, y }) => {
        ctx.beginPath();
        ctx.arc(x * size, y * size, radius, 0, Math.PI * 2);
        ctx.fill();
    });
    return canvas.toDataURL('image/png');
};

/** Same parts as the storyboard generation prompt, for the inspector preview. */
export const previewStoryboardPrompt = (shot: ShotPrompt) => {
    const { cameraPresetId, lensPresetId, referenceAspectRatio } = hub.get();
    const stylePrompt = getStylePrompt();
    const shotTypePrompt = SHOT_TYPE_PRESETS.find((preset) => preset.id === (resolveShotTypePresetId(shot.shotTypePresetId) || shot.shotTypePresetId))?.prompt || '';
    const lightingPrompt = LIGHTING_PRESETS.find((preset) => preset.id === (resolveLightingPresetId(shot.lightingPresetId) || shot.lightingPresetId))?.prompt || '';
    const cameraPreset = CAMERA_PRESETS.find((preset) => preset.id === (shot.cameraPresetId || cameraPresetId));
    const lensPreset = LENS_PRESETS.find((preset) => preset.id === (shot.lensPresetId || lensPresetId));
    const cameraLensPrompt = [cameraPreset?.prompt, lensPreset?.prompt].filter(Boolean).join(', ');
    return [
        stylePrompt,
        shot.continuityRefinedPrompt?.trim() || shot.prompt || shot.description || '',
        shotTypePrompt,
        lightingPrompt,
        shot.cameraAngle ? `camera angle: ${shot.cameraAngle}` : '',
        cameraLensPrompt,
        buildAspectRatioPromptHint(referenceAspectRatio, lensPreset?.aspectRatioHint),
        shot.visualTriggers && shot.visualTriggers.length > 0 ? `visual triggers: ${shot.visualTriggers.join(', ')}` : '',
    ].filter(Boolean).join('. ');
};
