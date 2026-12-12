/**
 * The Runway video models, options and settings the editor offers (Video workspace and Filming),
 * and the mapping from those settings to a request input. Pure: no fetch, no project files, so the
 * offline contract tests (runwayContract.test.ts) can enumerate exactly what the UI can send.
 */
import type { MediaItem } from '../types';
import type { RunwayVideoInput } from './runwayService.ts';
import { pickRunwayImages, RUNWAY_VIDEO_SPECS, type RunwayImageInput, type RunwayImageMode, type RunwayResolution, type RunwayVideoModel } from './runwayVideoRequest.ts';
import { runwayPricedResolutions } from './runwayVideoPricing.ts';

export const RUNWAY_VIDEO_MODEL_IDS = ['runway-gen45', 'runway-seedance25', 'runway-kling4', 'runway-hailuo3', 'runway-wan3', 'runway-wan3-prime'] as const;
export type RunwayVideoModelId = typeof RUNWAY_VIDEO_MODEL_IDS[number];

export const isRunwayVideoModel = (id: string): id is RunwayVideoModelId => RUNWAY_VIDEO_MODEL_IDS.includes(id as RunwayVideoModelId);

/** App model id -> Runway API model. */
export const RUNWAY_API_MODEL: Record<RunwayVideoModelId, RunwayVideoModel> = {
  'runway-gen45': 'gen4.5',
  'runway-seedance25': 'seedance2_5',
  'runway-kling4': 'kling_4',
  'runway-hailuo3': 'hailuo3',
  'runway-wan3': 'wan3',
  'runway-wan3-prime': 'wan3_prime',
};

/** Label and select text for each model; also used by RunwayModelOptGroup. */
export const RUNWAY_MODEL_OPTIONS = [
  { id: 'runway-gen45' as const, label: 'Runway Gen-4.5', provider: 'Runway', supportsImage: true, hint: 'text or start frame, 2–10 s' },
  { id: 'runway-seedance25' as const, label: 'Runway Seedance 2.5', provider: 'Runway', supportsImage: true, hint: 'text or start frame, 4–30 s, audio, draft' },
  { id: 'runway-kling4' as const, label: 'Runway Kling 4.0', provider: 'Runway', supportsImage: true, hint: 'text or start frame, 3–30 s, audio' },
  { id: 'runway-hailuo3' as const, label: 'Runway MiniMax H3', provider: 'Runway', supportsImage: true, hint: 'text or start frame, 5–15 s, 768p/2K' },
  { id: 'runway-wan3' as const, label: 'Runway WAN 3.0', provider: 'Runway', supportsImage: true, hint: 'text or start frame, 2–30 s, audio' },
  { id: 'runway-wan3-prime' as const, label: 'Runway WAN 3.0 Prime', provider: 'Runway', supportsImage: true, hint: 'text or start frame, 2–30 s, audio; costs more than WAN 3.0' },
];

const BOTH_ASPECTS: Array<'16:9' | '9:16'> = ['16:9', '9:16'];
export const RUNWAY_ASPECT_RATIOS: Record<RunwayVideoModelId, Array<'16:9' | '9:16'>> = {
  'runway-gen45': BOTH_ASPECTS,
  'runway-seedance25': BOTH_ASPECTS,
  'runway-kling4': BOTH_ASPECTS,
  'runway-hailuo3': BOTH_ASPECTS,
  'runway-wan3': BOTH_ASPECTS,
  'runway-wan3-prime': BOTH_ASPECTS,
};

/** Rate-table keys at each model's default resolution; the Runway hook replaces the estimate with the exact one. */
export const RUNWAY_PRICING: Record<RunwayVideoModelId, { provider: 'runway'; kind: 'video'; model: string }> = {
  'runway-gen45': { provider: 'runway', kind: 'video', model: 'gen4.5' },
  'runway-seedance25': { provider: 'runway', kind: 'video', model: 'seedance2_5:720p' },
  'runway-kling4': { provider: 'runway', kind: 'video', model: 'kling_4:720p' },
  'runway-hailuo3': { provider: 'runway', kind: 'video', model: 'hailuo3:768p' },
  'runway-wan3': { provider: 'runway', kind: 'video', model: 'wan3:720p' },
  'runway-wan3-prime': { provider: 'runway', kind: 'video', model: 'wan3_prime:720p' },
};

const WAN_DURATIONS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];
export const RUNWAY_DURATION_OPTIONS: Record<RunwayVideoModelId, { supported: boolean; options: number[]; fallback: number }> = {
  'runway-gen45': { supported: true, options: [2, 3, 4, 5, 6, 7, 8, 9, 10], fallback: 5 },
  'runway-seedance25': { supported: true, options: [4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30], fallback: 5 },
  'runway-kling4': { supported: true, options: [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], fallback: 5 },
  'runway-hailuo3': { supported: true, options: [5, 6, 7, 8, 9, 10, 12, 15], fallback: 6 },
  'runway-wan3': { supported: true, options: WAN_DURATIONS, fallback: 5 },
  'runway-wan3-prime': { supported: true, options: WAN_DURATIONS, fallback: 5 },
};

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

export const runwayHasAudioToggle = (modelId: RunwayVideoModelId) => RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].audio === 'toggle';
export const runwayHasDraft = (modelId: RunwayVideoModelId) => Boolean(RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].draft);

export type RunwayGenerateRequest = {
  prompt: string;
  /** Start frame. */
  image?: { base64: string; mimeType: string };
  endImage?: RunwayImageInput;
  referenceImages?: RunwayImageInput[];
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
});

/** Media ids of Seedance drafts start with this; the rest is the Runway task id (see runwayService.ts). */
export const RUNWAY_DRAFT_ID_PREFIX = 'runway-seedance25-draft-';

export const isRunwaySeedanceDraft = (item: MediaItem) => item.id.startsWith(RUNWAY_DRAFT_ID_PREFIX);

/** The Runway task id of a Seedance draft, or null for any other video. */
export const runwayDraftTaskId = (item: MediaItem): string | null => (isRunwaySeedanceDraft(item) ? item.id.slice(RUNWAY_DRAFT_ID_PREFIX.length) : null);

/** Runway keeps a draft upscalable for 7 days. */
export const RUNWAY_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
