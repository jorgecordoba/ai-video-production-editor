import type { MediaItem } from '../types';
import type { GenerationCostEstimate } from '../utils/generationPricing';
import { collectMediaIntoProject } from './projectService';
import { enhanceRunwaySeedanceDraft, generateVideoWithRunway, hasRunwayApiKey } from './runwayService';
import { estimateRunwayVideoCost, runwayVideoCostDetail } from './runwayVideoPricing';
import { buildRunwayGenerateInput, effectiveRunwayResolution, isRunwayVideoModel, RUNWAY_API_MODEL, runwayHasDraft, RUNWAY_DRAFT_ID_PREFIX, type RunwayGenerateRequest, type RunwayVideoModelId, type RunwayVideoSettings } from './runwayVideoOptions';

// The model tables and option helpers live in runwayVideoOptions.ts (pure, used by the contract tests).
export * from './runwayVideoOptions';

export { hasRunwayApiKey };

/**
 * Runway models in the Video workspace: Gen-4.5, Seedance 2.5, Kling 4.0, MiniMax H3,
 * WAN 3.0 and WAN 3.0 Prime. The workspace spreads these entries into its model tables and
 * calls the helpers below, so the Runway code lives here instead of in the workspace.
 */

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


/** Generate with a Runway model and keep a copy of the result. */
export const generateRunwayVideo = async (modelId: RunwayVideoModelId, request: RunwayGenerateRequest): Promise<MediaItem> => {
  const item = await generateVideoWithRunway({ ...buildRunwayGenerateInput(modelId, request), onStatus: request.onStatus });
  request.onStatus('Saving Runway video to the project…');
  return keepRunwayVideo(item, request.projectPath);
};


/** Enhance a Seedance draft task to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraftTask = async (taskId: string, duration: number, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> => {
  const enhanced = await enhanceRunwaySeedanceDraft(taskId, duration, onStatus);
  return keepRunwayVideo(enhanced, projectPath);
};

/** Enhance a finished Seedance draft to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraft = (item: MediaItem, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> =>
  enhanceRunwayDraftTask(item.id.slice(RUNWAY_DRAFT_ID_PREFIX.length), item.duration || 5, projectPath, onStatus);
