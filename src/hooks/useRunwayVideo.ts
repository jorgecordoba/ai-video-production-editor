import { useMemo, useState } from 'react';
import type { MediaItem } from '../types';
import type { RunwaySeedanceResolution } from '../services/runwayService';
import {
  enhanceRunwayDraft,
  estimateRunwaySeedanceCost,
  generateRunwayVideo,
  runwaySeedanceCostDetail,
  type RunwayGenerateRequest,
  type RunwayVideoModelId,
} from '../services/runwayVideoModels';

/** Runway state and actions for the Video workspace (Seedance resolution/draft, cost, generate, enhance). */
export const useRunwayVideo = ({
  modelId,
  durationSeconds,
  projectPath,
  setStatus,
  setIsGenerating,
  onAdd,
}: {
  modelId: string;
  durationSeconds: number;
  projectPath?: string | null;
  setStatus: (message: string) => void;
  setIsGenerating: (value: boolean) => void;
  onAdd: (item: MediaItem) => void;
}) => {
  const [resolution, setResolution] = useState<RunwaySeedanceResolution>('720p');
  const [draft, setDraft] = useState(false);
  const seedance = useMemo(() => ({ resolution, draft }), [resolution, draft]);
  const isSeedance = modelId === 'runway-seedance25';

  /** Null unless Seedance is selected: its price depends on resolution and draft mode. */
  const costEstimate = useMemo(
    () => (isSeedance ? estimateRunwaySeedanceCost(seedance, durationSeconds) : null),
    [durationSeconds, isSeedance, seedance],
  );
  const costDetail = (unitSummary: string) => (isSeedance ? runwaySeedanceCostDetail(seedance, unitSummary) : null);

  const generate = (id: RunwayVideoModelId, request: Pick<RunwayGenerateRequest, 'prompt' | 'image' | 'aspectRatio' | 'duration'>) =>
    generateRunwayVideo(id, { ...request, seedance, projectPath, onStatus: setStatus });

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

  return { resolution, setResolution, draft, setDraft, isSeedance, costEstimate, costDetail, generate, enhanceDraft };
};

export type RunwayVideoState = ReturnType<typeof useRunwayVideo>;
