import { useMemo, useRef, useState } from 'react';
import type { MediaItem, RunwayPendingTask, ShotPrompt } from '../types';
import { type RunwayResolution } from '../services/runwayService';
import { paidTaskEnder } from '../services/paidSubmit';
import { providerLabel, TaskStillRunningError } from '../services/providerTasks';
import { RUNWAY_DRAFT_ID_PREFIX } from '../services/runwayVideoOptions';
import { draftEnhanceStatus, enhancedDraftTaskIds, runwayTasksInFlight, trackRunwayTask, withoutPendingTask, withPendingTask } from '../utils/runwayPendingTasks';
import { usePricesVersion } from './usePricesVersion';
import { RUNWAY_VIDEO_SPECS, runwayDropsLoneEndFrame, runwayImageModes, runwayBilledInputs, runwayInputImageCount, runwayUsesEndFrame, runwayUsesReferences, type RunwayImageMode } from '../services/runwayVideoRequest';
import {
  RUNWAY_API_MODEL,
  effectiveRunwayResolution,
  collectRunwayTaskResult,
  enhanceRunwayDraftTask,
  estimateRunwayCost,
  generateRunwayVideo,
  isRunwayVideoModel,
  runwayBothImagesHint,
  runwayCostDetail,
  runwayHasAudioToggle,
  runwayHasDraft,
  runwayResolutionOptions,
  type RunwayGenerateRequest,
  type RunwayVideoModelId,
} from '../services/runwayVideoModels';

/**
 * Keyframes or references for the selected Runway model. Separate from useRunwayVideo so the
 * workspace can read it early, where it decides which frame and reference controls to show.
 */
export const useRunwayImageMode = (modelId: string) => {
  const [mode, setMode] = useState<RunwayImageMode>('keyframes');
  const model = isRunwayVideoModel(modelId) ? RUNWAY_API_MODEL[modelId] : null;
  return {
    mode,
    setMode,
    /** 'start-only', 'choose' (keyframes or references) or 'both' (Kling 4.0, 4.0 Flash, O3); null for other models. */
    modes: model ? runwayImageModes(model) : null,
    usesEndFrame: model ? runwayUsesEndFrame(model, mode) : false,
    usesReferences: model ? runwayUsesReferences(model, mode) : false,
    /** The sentence shown for 'both' models (what they take together); null otherwise. */
    bothHint: runwayBothImagesHint(modelId),
    /** Does keyframes mode take an end frame (Grok Imagine 1.5 takes a start frame only)? */
    keyframesTakeEnd: model ? runwayUsesEndFrame(model, 'keyframes') : false,
  };
};

export type RunwayImageModeState = ReturnType<typeof useRunwayImageMode>;

/** Runway state and actions for the Video workspace (resolution, draft, audio, cost, generate, enhance). */
export const useRunwayVideo = ({
  modelId,
  images,
  durationSeconds,
  pickedImages,
  projectPath,
  setStatus,
  setIsGenerating,
  onAdd,
  pendingTasks = [],
  onPendingTasksChange,
  projectMedia = [],
  projectShots = [],
}: {
  modelId: string;
  images: RunwayImageModeState;
  durationSeconds: number;
  /** What the user has picked as start / end frame and references, for per-image prices. */
  pickedImages?: { hasStart?: boolean; hasEnd?: boolean; referenceCount?: number; audioCount?: number };
  projectPath?: string | null;
  setStatus: (message: string) => void;
  setIsGenerating: (value: boolean) => void;
  onAdd: (item: MediaItem) => void;
  /** The project's videos and shots: drafts they show as enhanced are never offered again. */
  projectMedia?: MediaItem[];
  projectShots?: ShotPrompt[];
  /** Runway tasks started here whose result is not collected yet (saved with the project). */
  pendingTasks?: RunwayPendingTask[];
  onPendingTasksChange?: (update: (prev: RunwayPendingTask[]) => RunwayPendingTask[]) => void;
}) => {
  const [collectingTaskIds, setCollectingTaskIds] = useState<string[]>([]);
  // Recorded as soon as Runway accepts a task, so one the app stops waiting for can be collected.
  const ended = paidTaskEnder();
  const taskStore = {
    add: (task: RunwayPendingTask) => onPendingTasksChange?.((prev) => withPendingTask(prev, task)),
    remove: (taskId: string) => { onPendingTasksChange?.((prev) => withoutPendingTask(prev, taskId)); ended(taskId); },
  };
  const [pickedResolution, setResolution] = useState<RunwayResolution>('720p');
  const [draft, setDraft] = useState(false);
  const currentPrices = usePricesVersion();
  const [audio, setAudio] = useState(true);
  const runwayModel = isRunwayVideoModel(modelId) ? modelId : null;
  // One picked resolution is kept across models; each model uses it if it can, else its default.
  const resolution = runwayModel ? effectiveRunwayResolution(runwayModel, pickedResolution) : pickedResolution;
  const settings = useMemo(() => ({ resolution, draft, audio }), [resolution, draft, audio]);

  const resolutionOptions = runwayModel ? runwayResolutionOptions(runwayModel) : [];
  const hasDraft = runwayModel ? runwayHasDraft(runwayModel) : false;
  const hasAudioToggle = runwayModel ? runwayHasAudioToggle(runwayModel) : false;

  /** Null for non-Runway models: Runway prices depend on resolution and draft mode. */
  const costEstimate = useMemo(
    () => (runwayModel
      ? estimateRunwayCost(runwayModel, settings, durationSeconds, runwayBilledInputs(RUNWAY_API_MODEL[runwayModel], runwayInputImageCount(RUNWAY_API_MODEL[runwayModel], images.mode, pickedImages || {}), pickedImages?.audioCount ?? 0))
      : null),
    [durationSeconds, runwayModel, settings, images.mode, pickedImages?.hasStart, pickedImages?.hasEnd, pickedImages?.referenceCount, pickedImages?.audioCount, currentPrices],
  );
  const costDetail = (unitSummary: string) => (runwayModel ? runwayCostDetail(runwayModel, settings, unitSummary) : null);

  const generate = (id: RunwayVideoModelId, request: Pick<RunwayGenerateRequest, 'prompt' | 'image' | 'endImage' | 'referenceImages' | 'referenceAudio' | 'aspectRatio' | 'duration'>) => {
    // Refused before paying: the end frame would be dropped and the video filmed from text alone.
    if (runwayDropsLoneEndFrame(RUNWAY_API_MODEL[id], images.mode, { hasStart: Boolean(request.image), hasEnd: Boolean(request.endImage) })) {
      return Promise.reject(new Error(`${RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[id]].label} does not use an end frame without a start frame${images.mode === 'references' ? ' in references mode' : ''}. Add a start frame, remove the end frame, or use Seedance, MiniMax H3, WAN 3.0 or HappyWan in keyframes mode. Nothing was sent.`));
    }
    return trackRunwayTask(
      { kind: 'video', duration: request.duration, model: RUNWAY_API_MODEL[id], draft: runwayHasDraft(id) && settings.draft },
      (onTaskStarted) => generateRunwayVideo(id, { ...request, imageMode: images.mode, settings, projectPath, onStatus: setStatus, onTaskStarted }),
      taskStore,
    );
  };

  // Drafts being enhanced (a ref too, so a double click cannot start two paid tasks) and drafts
  // enhanced this session: the button only lists this session's results.
  const enhancingRef = useRef(new Set<string>());
  const [enhancingDraftIds, setEnhancingDraftIds] = useState<string[]>([]);
  const [enhancedDraftIds, setEnhancedDraftIds] = useState<string[]>([]);
  const savedEnhancedIds = useMemo(() => enhancedDraftTaskIds(projectMedia, projectShots), [projectMedia, projectShots]);
  const enhanceStatus = (item: MediaItem) => draftEnhanceStatus(item.id.slice(RUNWAY_DRAFT_ID_PREFIX.length), {
    running: enhancingDraftIds, done: [...enhancedDraftIds, ...savedEnhancedIds], pendingTasks,
  });

  const enhanceDraft = async (item: MediaItem) => {
    const draftTaskId = item.id.slice(RUNWAY_DRAFT_ID_PREFIX.length);
    if (enhancingRef.current.has(draftTaskId) || enhanceStatus(item)) return;
    enhancingRef.current.add(draftTaskId);
    setEnhancingDraftIds((prev) => [...prev, draftTaskId]);
    setIsGenerating(true);
    setStatus('Enhancing Seedance draft to 1080p…');
    try {
      const duration = item.duration || 5;
      const enhanced = await trackRunwayTask(
        { kind: 'draft-enhance', duration, draftTaskId },
        (onTaskStarted) => enhanceRunwayDraftTask(draftTaskId, duration, projectPath, setStatus, onTaskStarted),
        taskStore,
      );
      onAdd(enhanced);
      setEnhancedDraftIds((prev) => [...prev, draftTaskId]);
      setStatus('Enhanced 1080p video added to the project.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Runway enhancement failed.');
    } finally {
      enhancingRef.current.delete(draftTaskId);
      setEnhancingDraftIds((prev) => prev.filter((id) => id !== draftTaskId));
      setIsGenerating(false);
    }
  };

  /** Ask Runway for a task the app stopped waiting for and add its result to the project. */
  const collectTask = async (taskId: string) => {
    const pending = pendingTasks.find((task) => task.taskId === taskId);
    // Still being waited for here: it delivers by itself (review 4, #12).
    if (!pending || collectingTaskIds.includes(taskId) || runwayTasksInFlight.has(taskId)) return;
    setCollectingTaskIds((prev) => [...prev, taskId]);
    try {
      const item = await collectRunwayTaskResult(pending, projectPath, setStatus);
      onAdd(item);
      if (pending.kind === 'draft-enhance' && pending.draftTaskId) setEnhancedDraftIds((prev) => [...prev, pending.draftTaskId as string]);
      taskStore.remove(taskId);
      setStatus(`${providerLabel(pending.provider)} result collected and added to the project.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof TaskStillRunningError) {
        setStatus(`The ${providerLabel(pending.provider)} task is still not done. ${message}`);
      } else {
        // The task ended without a result (failed, cancelled or expired): nothing left to collect.
        taskStore.remove(taskId);
        setStatus(`${providerLabel(pending.provider)} task could not be collected: ${message}`);
      }
    } finally {
      setCollectingTaskIds((prev) => prev.filter((id) => id !== taskId));
    }
  };

  const forgetTask = (taskId: string) => {
    const name = providerLabel(pendingTasks.find((task) => task.taskId === taskId)?.provider);
    if (!window.confirm(`Stop tracking this ${name} task? ${name} bills it once started; if it finished, its result will not be added.`)) return;
    taskStore.remove(taskId);
  };

  return {
    pendingTasks, collectingTaskIds, collectTask, forgetTask,
    resolution, setResolution, resolutionOptions,
    draft, setDraft, hasDraft,
    audio, setAudio, hasAudioToggle,
    isRunway: Boolean(runwayModel),
    images,
    costEstimate, costDetail, generate, enhanceDraft, enhanceStatus,
  };
};

export type RunwayVideoState = ReturnType<typeof useRunwayVideo>;
