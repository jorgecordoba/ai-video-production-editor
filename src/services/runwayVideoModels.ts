import { providerResult } from '../utils/providerMedia.ts';
import type { MediaItem, RunwayPendingTask, TaskProvider } from '../types';
import type { GenerationCostEstimate } from '../utils/generationPricing';
import { collectMediaIntoProject } from './projectService.ts';
import { providerLabel } from './providerTasks.ts';
import { collectRunwayTask, enhanceRunwaySeedanceDraft, generateVideoWithRunway, hasRunwayApiKey } from './runwayService.ts';
import { estimateRunwayVideoCost, runwayVideoCostDetail } from './runwayVideoPricing.ts';
import { buildRunwayGenerateInput, effectiveRunwayResolution, isRunwayVideoModel, RUNWAY_API_MODEL, runwayHasAudioToggle, runwayHasDraft, RUNWAY_DRAFT_ID_PREFIX, type RunwayGenerateRequest, type RunwayVideoModelId, type RunwayVideoSettings } from './runwayVideoOptions.ts';

// The model tables and option helpers live in runwayVideoOptions.ts (pure, used by the contract tests).
export * from './runwayVideoOptions.ts';

export { hasRunwayApiKey };

/**
 * Runway models in the Video workspace: Gen-4.5, Seedance 2.5, Kling 4.0, MiniMax H3,
 * WAN 3.0 and WAN 3.0 Prime. The workspace spreads these entries into its model tables and
 * calls the helpers below, so the Runway code lives here instead of in the workspace.
 */

export const estimateRunwayCost = (modelId: RunwayVideoModelId, settings: RunwayVideoSettings, seconds: number, imageCount = 0): (GenerationCostEstimate & { credits: number }) | null =>
  estimateRunwayVideoCost(RUNWAY_API_MODEL[modelId], effectiveRunwayResolution(modelId, settings.resolution), seconds, {
    draft: runwayHasDraft(modelId) && settings.draft,
    imageCount,
    // Same default as the request builder (audio on unless switched off).
    audio: runwayHasAudioToggle(modelId) ? settings.audio !== false : undefined,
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
 * blob URL when no project folder is open. The generation is already paid for, so a copy that
 * fails (network, disk, permissions) never discards it: the result keeps its Runway URL, which
 * still works for a while, and project saves store it as a file (or keep it pending) from there.
 */
export const keepRunwayVideo = async (item: MediaItem, projectPath?: string | null, onStatus?: (message: string) => void, providerName = 'Runway'): Promise<MediaItem> => {
  if (!/^blob:/i.test(item.url)) providerResult(item.url, providerName); // it is read below, and again by the next save
  try {
    if (projectPath) {
      const collected = await collectMediaIntoProject({ folderPath: projectPath, item });
      return { ...item, url: collected.url };
    }
    const response = await fetch(item.url);
    if (!response.ok) throw new Error(`download failed (${response.status})`);
    return { ...item, url: URL.createObjectURL(await response.blob()) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[${providerName}] could not copy the result; keeping its provider URL`, reason);
    onStatus?.(`Could not copy the ${providerName} result into the project yet (${reason}); it stays linked to ${providerName} and is saved with the project.`);
    return item;
  }
};


/** Generate with a Runway model and keep a copy of the result. */
export const generateRunwayVideo = async (modelId: RunwayVideoModelId, request: RunwayGenerateRequest): Promise<MediaItem> => {
  const item = await generateVideoWithRunway({ ...buildRunwayGenerateInput(modelId, request), onStatus: request.onStatus, onTaskStarted: request.onTaskStarted });
  request.onStatus('Saving Runway video to the project…');
  return keepRunwayVideo(item, request.projectPath, request.onStatus);
};


/** Enhance a Seedance draft task to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraftTask = async (
  taskId: string,
  duration: number,
  projectPath: string | null | undefined,
  onStatus: (message: string) => void,
  onTaskStarted?: (task: { taskId: string; label: string }) => void,
): Promise<MediaItem> => {
  const enhanced = await enhanceRunwaySeedanceDraft(taskId, duration, onStatus, onTaskStarted);
  return keepRunwayVideo(enhanced, projectPath, onStatus);
};

/**
 * Collect a task started earlier and keep a copy, as generating or enhancing would. fal jobs are
 * asked from fal, Higgsfield, BytePlus, MachGen, xAI, MAGI-2, Replicate and LTX jobs from their providers (review 4, #15); their services load only then.
 */
export const collectTaskResults = async (pending: RunwayPendingTask, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem[]> => {
  const imageCollectors: Partial<Record<TaskProvider, () => Promise<MediaItem[]>>> = {
    fal: async () => (await import('./falAiService')).collectFalImageJob(pending, onStatus),
    replicate: async () => (await import('./replicateService')).collectReplicateImageJob(pending, onStatus),
    higgsfield: async () => (await import('./higgsfieldService')).collectHiggsfieldImageJob(pending, onStatus),
    machgen: async () => [await (await import('./machgenService')).collectMachgenImageJob(pending, onStatus)],
  };
  const collectImages = pending.kind === 'image' && pending.provider && Object.hasOwn(imageCollectors, pending.provider) && imageCollectors[pending.provider];
  if (!collectImages) return [await collectRunwayTaskResult(pending, projectPath, onStatus)];
  return Promise.all((await collectImages()).map((item) => keepRunwayVideo(item, projectPath, onStatus, providerLabel(pending.provider))));
};

/** The same for a task with one result: a video, or a Runway image. */
export const collectRunwayTaskResult = async (pending: RunwayPendingTask, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> => {
  if (pending.kind === 'image' && (pending.provider || 'runway') !== 'runway') throw new Error(`Image task ${pending.taskId} names ${pending.provider}, which has no image collect; nothing was asked.`);
  if (pending.provider === 'fal') {
    const { collectFalVideoJob } = await import('./falAiService');
    return keepRunwayVideo(await collectFalVideoJob(pending, onStatus), projectPath, onStatus, 'fal');
  }
  if (pending.provider === 'higgsfield') {
    const { collectHiggsfieldVideoJob } = await import('./higgsfieldService');
    return keepRunwayVideo(await collectHiggsfieldVideoJob(pending, onStatus), projectPath, onStatus, 'Higgsfield');
  }
  if (pending.provider === 'byteplus') {
    const { collectBytePlusVideoJob } = await import('./byteplusService');
    return keepRunwayVideo(await collectBytePlusVideoJob(pending, onStatus), projectPath, onStatus, 'BytePlus');
  }
  if (pending.provider === 'machgen') {
    const { collectMachgenVideoJob } = await import('./machgenService');
    return keepRunwayVideo(await collectMachgenVideoJob(pending, onStatus), projectPath, onStatus, 'MachGen');
  }
  if (pending.provider === 'xai') {
    const { collectGrokVideoJob } = await import('./xaiService');
    return keepRunwayVideo(await collectGrokVideoJob(pending, onStatus), projectPath, onStatus, 'xAI');
  }
  if (pending.provider === 'magi2') {
    const { collectMagi2VideoJob } = await import('./magi2Editor');
    return keepRunwayVideo(await collectMagi2VideoJob(pending, onStatus), projectPath, onStatus, 'MAGI-2');
  }
  if (pending.provider === 'replicate') {
    const { collectReplicateVideoJob } = await import('./replicateService');
    return keepRunwayVideo(await collectReplicateVideoJob(pending, onStatus), projectPath, onStatus, 'Replicate');
  }
  if (pending.provider === 'ltx') {
    const { collectLtxHdrJob } = await import('./ltxService');
    onStatus(`Asking LTX for HDR job ${pending.taskId}…`);
    return keepRunwayVideo(await collectLtxHdrJob(pending), projectPath, onStatus, 'LTX');
  }
  return keepRunwayVideo(await collectRunwayTask(pending, onStatus), projectPath, onStatus);
};

/** Enhance a finished Seedance draft to 1080p (billed separately) and keep a copy. */
export const enhanceRunwayDraft = (item: MediaItem, projectPath: string | null | undefined, onStatus: (message: string) => void): Promise<MediaItem> =>
  enhanceRunwayDraftTask(item.id.slice(RUNWAY_DRAFT_ID_PREFIX.length), item.duration || 5, projectPath, onStatus);
