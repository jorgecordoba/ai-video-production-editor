import React from 'react';
import type { MediaItem } from '../types';
import type { RunwayVideoState } from '../hooks/useRunwayVideo';
import type { RunwaySeedanceResolution } from '../services/runwayService';
import { isRunwaySeedanceDraft } from '../services/runwayVideoModels';

/** Runway entries for the Video workspace model select. */
export const RunwayModelOptGroup: React.FC = () => (
  <optgroup label="Runway">
    <option value="runway-gen45">Gen-4.5 (text or start frame)</option>
    <option value="runway-seedance25">Seedance 2.5 (text or start frame)</option>
  </optgroup>
);

/** Seedance 2.5 resolution and draft mode; renders nothing for other models. */
export const RunwaySeedanceOptions: React.FC<{ runway: RunwayVideoState }> = ({ runway }) => {
  if (!runway.isSeedance) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <label className="text-xs uppercase tracking-[0.12em] text-gray-500">
        Resolution
        <select value={runway.resolution} onChange={(event) => runway.setResolution(event.target.value as RunwaySeedanceResolution)} className="app-select mt-2">
          <option value="480p">480p</option>
          <option value="720p">720p</option>
          <option value="1080p">1080p</option>
          <option value="4k">4K</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-gray-300">
        <input type="checkbox" checked={runway.draft} onChange={(event) => runway.setDraft(event.target.checked)} />
        Draft preview (always 480p)
      </label>
      {runway.draft && <p className="text-xs text-gray-400 md:col-span-2">Enhance a finished draft to 1080p from Latest results. Runway charges separately for the enhancement; drafts cannot be enhanced to 4K.</p>}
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
