/**
 * The Runway video models, options and settings the editor offers (Video workspace and Filming),
 * and the mapping from those settings to a request input. Pure: no fetch, no project files, so the
 * offline contract tests (runwayContract.test.ts) can enumerate exactly what the UI can send.
 */
import type { MediaItem } from '../types';
import type { RunwayVideoInput } from './runwayService.ts';
import { pickRunwayImages, runwayImageModes, runwayUsesReferences, RUNWAY_VIDEO_SPECS, runwayUsageModelKey, type RunwayAudioInput, type RunwayImageInput, type RunwayImageMode, type RunwayResolution, type RunwayVideoModel } from './runwayVideoRequest.ts';
import { runwayPricedResolutions } from './runwayVideoPricing.ts';

const WAN_DURATIONS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];
const KLING3_DURATIONS = [3, 4, 5, 6, 8, 10, 12, 15];
const SEEDANCE2_DURATIONS = [4, 5, 6, 8, 10, 12, 15];
const HAPPYWAN_DURATIONS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45];
const GROK_DURATIONS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15];
const BOTH_ASPECTS: Array<'16:9' | '9:16'> = ['16:9', '9:16'];

/**
 * One row per Runway video model the editor offers: app id, API model, select text, aspect ratios
 * and durations. The other tables below are derived from it; capabilities live in RUNWAY_VIDEO_SPECS.
 */
const RUNWAY_MODEL_TABLE = [
  { id: 'runway-gen45', api: 'gen4.5', hint: 'text or start frame, 2–10 s', durations: [2, 3, 4, 5, 6, 7, 8, 9, 10], fallback: 5 },
  { id: 'runway-seedance26', api: 'seedance2_6', hint: 'text or start frame, 4–30 s, audio, 720p–4K', durations: [4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30], fallback: 5 },
  { id: 'runway-seedance25', api: 'seedance2_5', hint: 'text or start frame, 4–30 s, audio, draft', durations: [4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30], fallback: 5 },
  { id: 'runway-seedance25-flash', api: 'seedance2_5_flash', hint: 'text or start frame, 4–30 s, audio, 480p/720p', durations: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30], fallback: 5 },
  { id: 'runway-seedance2', api: 'seedance2', hint: 'text or start frame, 4–15 s, audio, up to 4K', durations: SEEDANCE2_DURATIONS, fallback: 5 },
  { id: 'runway-seedance2-fast', api: 'seedance2_fast', hint: 'text or start frame, 4–15 s, audio, 480p/720p', durations: SEEDANCE2_DURATIONS, fallback: 5 },
  { id: 'runway-seedance2-mini', api: 'seedance2_mini', hint: 'text or start frame, 4–15 s, audio, 480p/720p; cheapest Seedance', durations: SEEDANCE2_DURATIONS, fallback: 5 },
  { id: 'runway-kling4', api: 'kling_4', hint: 'text or start frame, 3–30 s, audio, up to 4K', durations: [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], fallback: 5 },
  { id: 'runway-kling45', api: 'kling_4_5', hint: 'text or start frame (+ end frame), 3–45 s, 1080p, audio', durations: [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45], fallback: 5 },
  { id: 'runway-kling4-flash', api: 'kling_4_flash', hint: 'text or start frame, 3–20 s, audio, 720p', durations: [3, 4, 5, 6, 8, 10, 12, 15, 20], fallback: 5 },
  { id: 'runway-kling3-standard', api: 'kling3.0_standard', hint: 'text or start frame, 3–15 s, 720p, optional audio', durations: KLING3_DURATIONS, fallback: 5 },
  { id: 'runway-kling3-pro', api: 'kling3.0_pro', hint: 'text or start frame, 3–15 s, 1080p, optional audio', durations: KLING3_DURATIONS, fallback: 5 },
  { id: 'runway-kling3-4k', api: 'kling3.0_4k', hint: 'text or start frame, 3–15 s, 4K, optional audio', durations: KLING3_DURATIONS, fallback: 5 },
  { id: 'runway-klingo3-standard', api: 'klingO3_standard', hint: 'text or start frame, 3–15 s, 720p, references need a start frame', durations: KLING3_DURATIONS, fallback: 5 },
  { id: 'runway-klingo3-pro', api: 'klingO3_pro', hint: 'text or start frame, 3–15 s, 1080p, references need a start frame', durations: KLING3_DURATIONS, fallback: 5 },
  { id: 'runway-klingo3-4k', api: 'klingO3_4k', hint: 'text or start frame, 3–15 s, 4K, references need a start frame', durations: KLING3_DURATIONS, fallback: 5 },
  { id: 'runway-kling25-turbo', api: 'kling2.5_turbo_pro', hint: 'text or start frame, 5 or 10 s, 1080p, no audio', durations: [5, 10], fallback: 5 },
  { id: 'runway-hailuo3', api: 'hailuo3', hint: 'text or start frame, 5–15 s, 768p/2K', durations: [5, 6, 7, 8, 9, 10, 12, 15], fallback: 6 },
  { id: 'runway-h3-max', api: 'h3_max', hint: 'text or start frame, 5–15 s, 480p/768p, 16:9 only', durations: [5, 6, 7, 8, 9, 10, 12, 15], fallback: 6, aspects: ['16:9'] as Array<'16:9' | '9:16'> },
  { id: 'runway-wan3', api: 'wan3', hint: 'text or start frame, 2–30 s, audio', durations: WAN_DURATIONS, fallback: 5 },
  { id: 'runway-wan3-prime', api: 'wan3_prime', hint: 'text or start frame, 2–30 s, audio; costs more than WAN 3.0', durations: WAN_DURATIONS, fallback: 5 },
  { id: 'runway-happywan', api: 'happywan', hint: 'text or start frame, 2–45 s, optional audio, up to 50 references', durations: HAPPYWAN_DURATIONS, fallback: 5 },
  { id: 'runway-happywan-prime', api: 'happywan_prime', hint: 'text or start frame, 2–45 s, optional audio, up to 4K; costs more than HappyWan', durations: HAPPYWAN_DURATIONS, fallback: 5 },
  { id: 'runway-gemini-omni-flash-12', api: 'gemini_omni_flash_1.2', hint: 'text or start frame, 3–15 s, 360p to 4K', durations: [3, 4, 5, 6, 8, 10, 12, 15], fallback: 5 },
  { id: 'runway-grok15', api: 'grok_imagine_1_5', hint: 'text or start frame, 1–15 s, audio', durations: GROK_DURATIONS, fallback: 5 },
  { id: 'runway-grok15-lite', api: 'grok_imagine_1_5_lite', hint: 'text or start frame, 1–15 s, no audio; cheapest', durations: GROK_DURATIONS, fallback: 5 },
] as const satisfies ReadonlyArray<{ id: string; api: RunwayVideoModel; hint: string; durations: readonly number[]; fallback: number; aspects?: Array<'16:9' | '9:16'> }>;

export type RunwayVideoModelId = typeof RUNWAY_MODEL_TABLE[number]['id'];
export const RUNWAY_VIDEO_MODEL_IDS: readonly RunwayVideoModelId[] = RUNWAY_MODEL_TABLE.map((row) => row.id);

export const isRunwayVideoModel = (id: string): id is RunwayVideoModelId => RUNWAY_VIDEO_MODEL_IDS.includes(id as RunwayVideoModelId);

const byId = <T>(value: (row: typeof RUNWAY_MODEL_TABLE[number]) => T) =>
  Object.fromEntries(RUNWAY_MODEL_TABLE.map((row) => [row.id, value(row)])) as Record<RunwayVideoModelId, T>;

/** App model id -> Runway API model. */
export const RUNWAY_API_MODEL: Record<RunwayVideoModelId, RunwayVideoModel> = byId((row) => row.api);

/** Label and select text for each model; also used by RunwayModelOptGroup. */
export const RUNWAY_MODEL_OPTIONS = RUNWAY_MODEL_TABLE.map((row) => ({
  id: row.id as RunwayVideoModelId,
  label: RUNWAY_VIDEO_SPECS[row.api].label,
  provider: 'Runway',
  supportsImage: true,
  hint: row.hint,
}));

export const RUNWAY_ASPECT_RATIOS: Record<RunwayVideoModelId, Array<'16:9' | '9:16'>> =
  byId((row) => ('aspects' in row ? row.aspects : BOTH_ASPECTS));

/** Rate-table keys at each model's default resolution; the Runway hook replaces the estimate with the exact one. */
export const RUNWAY_PRICING: Record<RunwayVideoModelId, { provider: 'runway'; kind: 'video'; model: string }> = byId((row) => ({
  provider: 'runway' as const,
  kind: 'video' as const,
  model: runwayUsageModelKey(row.api, RUNWAY_VIDEO_SPECS[row.api].defaultResolution, true),
}));

export const RUNWAY_DURATION_OPTIONS: Record<RunwayVideoModelId, { supported: boolean; options: number[]; fallback: number }> =
  byId((row) => ({ supported: true, options: [...row.durations], fallback: row.fallback }));

/** Per-model settings the user picks in the Video workspace. */
export type RunwayVideoSettings = { resolution: RunwayResolution; draft: boolean; audio: boolean };

/** Resolutions offered in the UI: the model's resolutions that have a listed price. */
export const runwayResolutionOptions = (modelId: RunwayVideoModelId): RunwayResolution[] => {
  const model = RUNWAY_API_MODEL[modelId];
  const priced = new Set(runwayPricedResolutions(model));
  return RUNWAY_VIDEO_SPECS[model].resolutions.filter((resolution) => priced.has(resolution));
};

/** The picked resolution if this model offers it, else the model's default. */
export const effectiveRunwayResolution = (modelId: RunwayVideoModelId, picked: RunwayResolution): RunwayResolution => {
  const options = runwayResolutionOptions(modelId);
  if (options.includes(picked)) return picked;
  const fallback = RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].defaultResolution;
  return options.includes(fallback) ? fallback : options[0];
};

/**
 * The resolution a settings select must show: the one that is sent and billed (review 5, R5-3).
 * A value kept from another model (2K, then Seedance 2.5) matched no option, so the select showed
 * its first option (480p) while filming sent the model's default (720p).
 */
export const shownRunwayResolution = (model: string, picked: string): string =>
  (isRunwayVideoModel(model) ? effectiveRunwayResolution(model, picked as RunwayResolution) : picked);

/** The aspect ratio that is sent: the picked one if this model offers it, else its first (MiniMax H3 Max: 16:9 only). */
export const shownRunwayAspectRatio = (model: string, picked: string): string => {
  if (!isRunwayVideoModel(model)) return picked;
  const options: string[] = RUNWAY_ASPECT_RATIOS[model];
  return options.includes(picked) ? picked : options[0];
};

export const runwayHasAudioToggle = (modelId: RunwayVideoModelId) => RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].audio === 'toggle';
export const runwayHasDraft = (modelId: RunwayVideoModelId) => Boolean(RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].draft);

/**
 * For models that send keyframes and references together ('both': Kling 4.0, 4.0 Flash, O3): how
 * many references a shot can send next to its frames. Kling 4.0 counts the frames against its cap;
 * Kling O3 takes references only with a start frame. null for any other model.
 */
export const runwayReferencesBesideFrames = (modelId: string, frames: number, hasStart: boolean): number | null => {
  if (!isRunwayVideoModel(modelId)) return null;
  const model = RUNWAY_API_MODEL[modelId];
  if (runwayImageModes(model) !== 'both') return null;
  const spec = RUNWAY_VIDEO_SPECS[model];
  if (spec.referencesNeedStart && !hasStart) return 0;
  return Math.max(0, spec.referencesIncludeFrames ? spec.maxReferences - frames : spec.maxReferences);
};

/**
 * How many reference images the user may add next to the picked frames, for the image mode
 * (same rules as pickRunwayImages and the request builder). null for non-Runway models.
 */
export const runwayReferenceCap = (modelId: string, mode: RunwayImageMode, picked: { hasStart: boolean; hasEnd: boolean }): number | null => {
  if (!isRunwayVideoModel(modelId)) return null;
  const model = RUNWAY_API_MODEL[modelId];
  const modes = runwayImageModes(model);
  if (modes === 'start-only' || (modes === 'choose' && mode === 'keyframes')) return 0;
  const spec = RUNWAY_VIDEO_SPECS[model];
  if (modes === 'choose') return Math.max(0, spec.maxReferences - (picked.hasStart ? 1 : 0));
  const frames = picked.hasStart ? 1 + (picked.hasEnd && spec.endFrame ? 1 : 0) : 0;
  return runwayReferencesBesideFrames(modelId, frames, picked.hasStart);
};

/** What a model takes when it sends frames and references together ('both' image mode). */
export const runwayBothImagesHint = (modelId: string): string | null => {
  if (!isRunwayVideoModel(modelId)) return null;
  const model = RUNWAY_API_MODEL[modelId];
  if (runwayImageModes(model) !== 'both') return null;
  const spec = RUNWAY_VIDEO_SPECS[model];
  const frames = spec.endFrame ? 'a start frame, an optional end frame' : 'a start frame';
  const cap = spec.referencesIncludeFrames ? `${spec.maxReferences} images at most, frames included` : `up to ${spec.maxReferences} reference images`;
  return `${spec.label.replace(/^Runway /, '')} takes ${frames} and reference images together (${cap})${spec.referencesNeedStart ? '; reference images need a start frame' : ''}.`;
};

/**
 * Why these Runway settings cannot be sent, checked before any paid step (Filming writes the motion
 * prompt with Gemini first): Grok Imagine 1.5 takes reference images up to 720p. null when fine.
 */
export const runwaySettingsProblem = (modelId: string, mode: RunwayImageMode, picked: RunwayResolution): string | null => {
  if (!isRunwayVideoModel(modelId)) return null;
  const model = RUNWAY_API_MODEL[modelId];
  const spec = RUNWAY_VIDEO_SPECS[model];
  const max = spec.referencesMaxResolution;
  if (!max || !runwayUsesReferences(model, mode)) return null;
  const resolution = effectiveRunwayResolution(modelId, picked);
  if (spec.resolutions.indexOf(resolution) <= spec.resolutions.indexOf(max)) return null;
  return `${spec.label} takes reference images up to ${max}. Pick ${max} or lower, or switch to keyframes.`;
};

export type RunwayGenerateRequest = {
  prompt: string;
  /** Start frame. */
  image?: { base64: string; mimeType: string };
  endImage?: RunwayImageInput;
  referenceImages?: RunwayImageInput[];
  /** Reference audio clips (#58); refused with keyframes, see runwayAudioProblem. */
  referenceAudio?: RunwayAudioInput[];
  /** Keyframes or references, for models that take one or the other (see runwayImageModes). */
  imageMode: RunwayImageMode;
  aspectRatio: string;
  duration: number;
  settings: RunwayVideoSettings;
  projectPath?: string | null;
  onStatus: (message: string) => void;
  /** Called as soon as Runway accepts the task (billed from then on); see RunwayPendingTask. */
  onTaskStarted?: (task: { taskId: string; label: string }) => void;
};

/** The request input for a UI generation: images picked for the mode, settings clamped to what the model offers. */
export const buildRunwayGenerateInput = (modelId: RunwayVideoModelId, request: RunwayGenerateRequest): Omit<RunwayVideoInput, 'onStatus'> => ({
  model: RUNWAY_API_MODEL[modelId],
  prompt: request.prompt,
  ...pickRunwayImages(RUNWAY_API_MODEL[modelId], request.imageMode, {
    startImage: request.image,
    endImage: request.endImage,
    referenceImages: request.referenceImages,
  }),
  ratio: request.aspectRatio === '9:16' ? '9:16' : '16:9',
  duration: request.duration,
  resolution: effectiveRunwayResolution(modelId, request.settings.resolution),
  draft: runwayHasDraft(modelId) && request.settings.draft,
  audio: runwayHasAudioToggle(modelId) ? request.settings.audio : undefined,
  ...(request.referenceAudio?.length ? { referenceAudio: request.referenceAudio } : {}),
});

/** Media ids of Seedance drafts start with this; the rest is the Runway task id (see runwayService.ts). */
export const RUNWAY_DRAFT_ID_PREFIX = 'runway-seedance25-draft-';

export const isRunwaySeedanceDraft = (item: MediaItem) => item.id.startsWith(RUNWAY_DRAFT_ID_PREFIX);

/** The Runway task id of a Seedance draft, or null for any other video. */
export const runwayDraftTaskId = (item: MediaItem): string | null => (isRunwaySeedanceDraft(item) ? item.id.slice(RUNWAY_DRAFT_ID_PREFIX.length) : null);

/** How long a draft can be upscaled: 7 days in Runway's guide, 14 in its API reference. The shorter one is the safe one. */
export const RUNWAY_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
