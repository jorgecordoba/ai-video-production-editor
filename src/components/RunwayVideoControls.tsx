import React from 'react';
import type { MediaItem } from '../types';
import type { RunwayVideoState } from '../hooks/useRunwayVideo';
import type { RunwayResolution } from '../services/runwayService';
import { RUNWAY_MODEL_OPTIONS, isRunwaySeedanceDraft } from '../services/runwayVideoModels';

const RESOLUTION_LABELS: Partial<Record<RunwayResolution, string>> = { '2k': '2K', '4k': '4K' };

/** Runway entries for the Video workspace model select. */
export const RunwayModelOptGroup: React.FC = () => (
  <optgroup label="Runway">
    {RUNWAY_MODEL_OPTIONS.map((option) => (
      <option key={option.id} value={option.id}>{option.label.replace(/^Runway /, '')} ({option.hint})</option>
    ))}
  </optgroup>
);

/** Resolution, audio and draft mode for the selected Runway model; renders nothing for other models. */
export const RunwayModelOptions: React.FC<{ runway: RunwayVideoState }> = ({ runway }) => {
  if (!runway.isRunway) return null;
  const showResolution = runway.resolutionOptions.length > 1;
  if (!showResolution && !runway.hasAudioToggle && !runway.hasDraft) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {showResolution && (
        <label className="text-xs uppercase tracking-[0.12em] text-gray-500">
          Resolution
          <select value={runway.resolution} onChange={(event) => runway.setResolution(event.target.value as RunwayResolution)} className="app-select mt-2">
            {runway.resolutionOptions.map((resolution) => (
              <option key={resolution} value={resolution}>{RESOLUTION_LABELS[resolution] || resolution}</option>
            ))}
          </select>
        </label>
      )}
      {runway.hasAudioToggle && (
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input type="checkbox" checked={runway.audio} onChange={(event) => runway.setAudio(event.target.checked)} />
          Generate audio
        </label>
      )}
      {runway.hasDraft && (
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input type="checkbox" checked={runway.draft} onChange={(event) => runway.setDraft(event.target.checked)} />
          Draft preview (always 480p)
        </label>
      )}
      {runway.hasDraft && runway.draft && <p className="text-xs text-gray-400 md:col-span-2">Enhance a finished draft to 1080p from Latest results. Runway charges separately for the enhancement; drafts cannot be enhanced to 4K.</p>}
    </div>
  );
};

/** "Enhance draft to 1080p" under a finished Seedance draft in Latest results. */
export const RunwayDraftEnhanceButton: React.FC<{ runway: RunwayVideoState; item: MediaItem; disabled: boolean }> = ({ runway, item, disabled }) => {
  if (!isRunwaySeedanceDraft(item)) return null;
  return (
    <button type="button" className="app-button app-secondary text-xs w-full" disabled={disabled} onClick={() => { void runway.enhanceDraft(item); }}>
      Enhance draft to 1080p
    </button>
  );
};
