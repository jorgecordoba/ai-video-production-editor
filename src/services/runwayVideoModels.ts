import type { MediaItem } from '../types';
import type { GenerationCostEstimate } from '../utils/generationPricing';
import { collectMediaIntoProject } from './projectService';
import { enhanceRunwaySeedanceDraft, generateVideoWithRunway, hasRunwayApiKey } from './runwayService';
import { pickRunwayImages, RUNWAY_VIDEO_SPECS, type RunwayImageInput, type RunwayImageMode, type RunwayResolution, type RunwayVideoModel } from './runwayVideoRequest';
import { estimateRunwayVideoCost, runwayPricedResolutions, runwayVideoCostDetail } from './runwayVideoPricing';

export { hasRunwayApiKey };

/**
 * Runway models in the Video workspace: Gen-4.5, Seedance 2.5, Kling 4.0, MiniMax H3,
 * WAN 3.0 and WAN 3.0 Prime. The workspace spreads these entries into its model tables and
 * calls the helpers below, so the Runway code lives here instead of in the workspace.
 */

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
  { id: 'runway-wan3-prime' as const, label: 'Runway WAN 3.0 Prime', provider: 'Runway', supportsImage: true, hint: 'faster WAN 3.0, 2–30 s, audio' },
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

export const runwayHasAudioToggle = (modelId: RunwayVideoModelId) => RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].audio === 'toggle';
export const runwayHasDraft = (modelId: RunwayVideoModelId) => Boolean(RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[modelId]].draft);

export const estimateRunwayCost = (modelId: RunwayVideoModelId, settings: RunwayVideoSettings, seconds: number, imageCount = 0): GenerationCostEstimate | null =>
  estimateRunwayVideoCost(RUNWAY_API_MODEL[modelId], effectiveRunwayResolution(modelId, settings.resolution), seconds, {
    draft: runwayHasDraft(modelId) && settings.draft,
    imageCount,
  });

export const runwayCostDetail = (modelId: RunwayVideoModelId, settings: RunwayVideoSettings, unitSummary: string) =>
  runwayVideoCostDetail(RUNWAY_API_MODEL[modelId], effectiveRunwayResolution(modelId, settings.resolution), unitSummary, {
    draft: runwayHasDraft(modelId) && settings.draft,
  });

/** Readiness row for the API key (null for non-Runway models). */
export const runwayApiReadiness = (modelId: string): { detail: string; state: 'ready' | 'needed' } | null => {
  if (!isRunwayVideoModel(modelId)) return null;
  return hasRunwayApiKey() ? { detail: 'Runway key connected', state: 'ready' } : { detail: 'Add Runway API key', state: 'needed' };
};

/**
 * Runway result URLs expire: copy the video into the project folder, or into a session
 * blob URL when no project folder is open.
 */
export const keepRunwayVideo = async (item: MediaItem, projectPath?: string | null): Promise<MediaItem> => {
  if (projectPath) {
    const collected = await collectMediaIntoProject({ folderPath: projectPath, item });
    return { ...item, url: collected.url };
  }
  const response = await fetch(item.url);
  if (!response.ok) throw new Error('Could not download the Runway video for the project.');
  return { ...item, url: URL.createObjectURL(await response.blob()) };
};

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
};

/** Generate with a Runway model and keep a copy of the result. */
export const generateRunwayVideo = async (modelId: RunwayVideoModelId, request: RunwayGenerateRequest): Promise<MediaItem> => {
  const item = await generateVideoWithRunway({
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
    onStatus: request.onStatus,
  });
  request.onStatus('Saving Runway video to the project…');
  return keepRunwayVideo(item, request.projectPath);
};

const DRAFT_ID_PREFIX = 'runway-seedance25-draft-';

export const isRunwaySeedanceDraft = (item: MediaItem) => item.id.startsWith(DRAFT_ID_PREFIX);

/** The Runway task id of a Seedance draft, or null for any other video. */
export const runwayDraftTaskId = (item: MediaItem): string | null => (isRunwaySeedanceDraft(item) ? item.id.slice(DRAFT_ID_PREFIX.length) : null);

/** Runway keeps a draft upscalable for 7 days. */
export const RUNWAY_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Enhance a Seedance draft task to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraftTask = async (taskId: string, duration: number, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> => {
  const enhanced = await enhanceRunwaySeedanceDraft(taskId, duration, onStatus);
  return keepRunwayVideo(enhanced, projectPath);
};

/** Enhance a finished Seedance draft to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraft = (item: MediaItem, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> =>
  enhanceRunwayDraftTask(item.id.slice(DRAFT_ID_PREFIX.length), item.duration || 5, projectPath, onStatus);
