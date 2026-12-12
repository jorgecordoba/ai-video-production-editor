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
  const { images } = runway;
  if (!showResolution && !runway.hasAudioToggle && !runway.hasDraft && images.modes === 'start-only') return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {images.modes === 'choose' && (
        <fieldset className="md:col-span-2 space-y-1">
          <legend className="text-xs uppercase tracking-[0.12em] text-gray-500">Images</legend>
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input type="radio" name="runway-image-mode" checked={images.mode === 'keyframes'} onChange={() => images.setMode('keyframes')} />
            Keyframes: start frame and optional end frame
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input type="radio" name="runway-image-mode" checked={images.mode === 'references'} onChange={() => images.setMode('references')} />
            References: cast, location and prop images (the start frame, if set, is sent as the first reference)
          </label>
          <p className="text-xs text-gray-500">This model takes keyframes or references, not both in one request.</p>
        </fieldset>
      )}
      {images.modes === 'both' && (
        <p className="text-xs text-gray-400 md:col-span-2">Kling 4.0 takes a start frame, an optional end frame and reference images together (10 images at most, frames included).</p>
      )}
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
  // Started, waiting to be collected, or done: another click would pay Runway again.
  const status = runway.enhanceStatus(item);
  const label = status === 'running' ? 'Enhancing to 1080p…'
    : status === 'pending' ? 'Enhancement pending: Collect it above'
      : status === 'done' ? 'Enhanced to 1080p'
        : 'Enhance draft to 1080p';
  return (
    <button type="button" className="app-button app-secondary text-xs w-full" disabled={disabled || Boolean(status)} onClick={() => { void runway.enhanceDraft(item); }}>
      {label}
    </button>
  );
};
