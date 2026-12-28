/** What an undo of the timeline takes back (#108): clips and tracks, so that no clip is left without its track. */
import type { TimelineClip, TimelineTrack } from '../types';
import type { SequenceMarker } from './markers.ts';

export type TimelineState = {
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  markers: SequenceMarker[];
  /** Another one for each timeline that was imported over the one there was. */
  montage: number;
};

/** Markers are not undone one by one: they only come and go with the whole timeline that an import replaced. */
export const carryMarkers = (from: TimelineState, to: TimelineState): TimelineState => (from.montage === to.montage ? { ...to, markers: from.markers } : to);
