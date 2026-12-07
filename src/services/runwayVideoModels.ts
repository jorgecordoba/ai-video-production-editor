import type { MediaItem } from '../types';
import type { GenerationCostEstimate } from '../utils/generationPricing';
import { collectMediaIntoProject } from './projectService';
import { enhanceRunwaySeedanceDraft, generateVideoWithRunway, hasRunwayApiKey, type RunwaySeedanceResolution } from './runwayService';

export { hasRunwayApiKey };

/**
 * Runway models in the Video workspace (Gen-4.5, Seedance 2.5). The workspace spreads
 * these entries into its model tables and calls the helpers below, so the Runway code
 * lives here instead of in the workspace.
 */

export const RUNWAY_VIDEO_MODEL_IDS = ['runway-gen45', 'runway-seedance25'] as const;
export type RunwayVideoModelId = typeof RUNWAY_VIDEO_MODEL_IDS[number];

export const isRunwayVideoModel = (id: string): id is RunwayVideoModelId => RUNWAY_VIDEO_MODEL_IDS.includes(id as RunwayVideoModelId);

export const RUNWAY_MODEL_OPTIONS = [
  { id: 'runway-gen45' as const, label: 'Runway Gen-4.5', provider: 'Runway', supportsImage: true },
  { id: 'runway-seedance25' as const, label: 'Runway Seedance 2.5', provider: 'Runway', supportsImage: true },
];

export const RUNWAY_ASPECT_RATIOS: Record<RunwayVideoModelId, Array<'16:9' | '9:16'>> = {
  'runway-gen45': ['16:9', '9:16'],
  'runway-seedance25': ['16:9', '9:16'],
};

export const RUNWAY_PRICING: Record<RunwayVideoModelId, { provider: 'runway'; kind: 'video'; model: string }> = {
  'runway-gen45': { provider: 'runway', kind: 'video', model: 'gen4.5' },
  'runway-seedance25': { provider: 'runway', kind: 'video', model: 'seedance2_5' },
};

export const RUNWAY_DURATION_OPTIONS: Record<RunwayVideoModelId, { supported: boolean; options: number[]; fallback: number }> = {
  'runway-gen45': { supported: true, options: [2, 3, 4, 5, 6, 7, 8, 9, 10], fallback: 5 },
  'runway-seedance25': { supported: true, options: [4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30], fallback: 5 },
};

export type RunwaySeedanceSettings = { resolution: RunwaySeedanceResolution; draft: boolean };

// Unverified as of 2026-12-07: verify credits/s (20/30/68/110), the draft rate, the 80-credit minimum,
// $0.01 per credit and draftTaskId enhancement billing against https://docs.dev.runwayml.com/guides/pricing/
const SEEDANCE_CREDITS_PER_SECOND: Record<RunwaySeedanceResolution, number> = { '480p': 20, '720p': 30, '1080p': 68, '4k': 110 };
const SEEDANCE_DRAFT_CREDITS_PER_SECOND = 20;
const SEEDANCE_MIN_CREDITS = 80;
const USD_PER_CREDIT = 0.01;

/** Seedance cost depends on resolution and draft mode, which the shared rate table cannot express. */
export const estimateRunwaySeedanceCost = (settings: RunwaySeedanceSettings, seconds: number): GenerationCostEstimate => {
  const creditsPerSecond = settings.draft ? SEEDANCE_DRAFT_CREDITS_PER_SECOND : SEEDANCE_CREDITS_PER_SECOND[settings.resolution];
  const credits = Math.max(SEEDANCE_MIN_CREDITS, creditsPerSecond * seconds);
  const usd = credits * USD_PER_CREDIT;
  return {
    rate: { id: 'runway-seedance25', provider: 'runway', model: 'seedance2_5', kind: 'video', unitCost: creditsPerSecond * USD_PER_CREDIT, unitLabel: 'second' },
    units: seconds,
    unitLabel: 'second',
    providerUsd: usd,
    hostedUsd: usd,
    credits,
  };
};

export const runwaySeedanceCostDetail = (settings: RunwaySeedanceSettings, unitSummary: string) =>
  `${settings.draft ? 'Draft renders at 480p' : `Output ${settings.resolution}`}; ${unitSummary}. Runway bills your own key directly.`;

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
  image?: { base64: string; mimeType: string };
  aspectRatio: string;
  duration: number;
  seedance: RunwaySeedanceSettings;
  projectPath?: string | null;
  onStatus: (message: string) => void;
};

/** Generate with a Runway model and keep a copy of the result. */
export const generateRunwayVideo = async (modelId: RunwayVideoModelId, request: RunwayGenerateRequest): Promise<MediaItem> => {
  const ratio = request.aspectRatio === '9:16' ? '9:16' : '16:9';
  const item = modelId === 'runway-seedance25'
    ? await generateVideoWithRunway({ model: 'seedance2_5', prompt: request.prompt, image: request.image, ratio, duration: request.duration, resolution: request.seedance.resolution, draft: request.seedance.draft, onStatus: request.onStatus })
    : await generateVideoWithRunway({ prompt: request.prompt, image: request.image, ratio, duration: request.duration, onStatus: request.onStatus });
  request.onStatus('Saving Runway video to the project…');
  return keepRunwayVideo(item, request.projectPath);
};

const DRAFT_ID_PREFIX = 'runway-seedance25-draft-';

export const isRunwaySeedanceDraft = (item: MediaItem) => item.id.startsWith(DRAFT_ID_PREFIX);

/** Enhance a finished Seedance draft to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraft = async (item: MediaItem, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> => {
  const taskId = item.id.slice(DRAFT_ID_PREFIX.length);
  const enhanced = await enhanceRunwaySeedanceDraft(taskId, item.duration || 5, onStatus);
  return keepRunwayVideo(enhanced, projectPath);
};
