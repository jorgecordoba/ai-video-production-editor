import { useMemo, useState } from 'react';
import type { MediaItem } from '../types';
import type { RunwayResolution } from '../services/runwayService';
import { runwayImageModes, runwayUsesEndFrame, runwayUsesReferences, type RunwayImageMode } from '../services/runwayVideoRequest';
import {
  RUNWAY_API_MODEL,
  effectiveRunwayResolution,
  enhanceRunwayDraft,
  estimateRunwayCost,
  generateRunwayVideo,
  isRunwayVideoModel,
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
    /** 'start-only', 'choose' (keyframes or references) or 'both' (Kling 4.0); null for other models. */
    modes: model ? runwayImageModes(model) : null,
    usesEndFrame: model ? runwayUsesEndFrame(model, mode) : false,
    usesReferences: model ? runwayUsesReferences(model, mode) : false,
  };
};

export type RunwayImageModeState = ReturnType<typeof useRunwayImageMode>;

/** Runway state and actions for the Video workspace (resolution, draft, audio, cost, generate, enhance). */
export const useRunwayVideo = ({
  modelId,
  images,
  durationSeconds,
  projectPath,
  setStatus,
  setIsGenerating,
  onAdd,
}: {
  modelId: string;
  images: RunwayImageModeState;
  durationSeconds: number;
  projectPath?: string | null;
  setStatus: (message: string) => void;
  setIsGenerating: (value: boolean) => void;
  onAdd: (item: MediaItem) => void;
}) => {
  const [pickedResolution, setResolution] = useState<RunwayResolution>('720p');
  const [draft, setDraft] = useState(false);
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
    () => (runwayModel ? estimateRunwayCost(runwayModel, settings, durationSeconds) : null),
    [durationSeconds, runwayModel, settings],
  );
  const costDetail = (unitSummary: string) => (runwayModel ? runwayCostDetail(runwayModel, settings, unitSummary) : null);

  const generate = (id: RunwayVideoModelId, request: Pick<RunwayGenerateRequest, 'prompt' | 'image' | 'endImage' | 'referenceImages' | 'aspectRatio' | 'duration'>) =>
    generateRunwayVideo(id, { ...request, imageMode: images.mode, settings, projectPath, onStatus: setStatus });

  const enhanceDraft = async (item: MediaItem) => {
    setIsGenerating(true);
    setStatus('Enhancing Seedance draft to 1080p…');
    try {
      const enhanced = await enhanceRunwayDraft(item, projectPath, setStatus);
      onAdd(enhanced);
      setStatus('Enhanced 1080p video added to the project.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Runway enhancement failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  return {
    resolution, setResolution, resolutionOptions,
    draft, setDraft, hasDraft,
    audio, setAudio, hasAudioToggle,
    isRunway: Boolean(runwayModel),
    images,
    costEstimate, costDetail, generate, enhanceDraft,
  };
};

export type RunwayVideoState = ReturnType<typeof useRunwayVideo>;
