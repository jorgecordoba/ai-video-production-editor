import type { MediaItem, TimelineClip } from '../types';

/** A shot's shown take, as Filming hands it to the Edit timeline (#29). */
export type ShotTakeForTimeline = {
  shot: number;
  /** The shot's label as shown in Filming ("1.2"). */
  label: string;
  description: string;
  url: string;
  /** The video's length in seconds. */
  duration?: number;
  /** The length is the shot's duration setting (the video could not be read): it never replaces a stored one. */
  durationIsEstimate?: boolean;
};

/**
 * The Library item for each take, in order: an existing video item with the same URL is reused
 * (its duration set from the new reading), otherwise a new one is made. `mediaItems` is the Library with
 * those updates and additions; `added` counts the new items.
 */
export const libraryItemsForTakes = (
  takes: ShotTakeForTimeline[],
  mediaItems: MediaItem[],
  makeId: (take: ShotTakeForTimeline, index: number) => string,
): { items: MediaItem[]; mediaItems: MediaItem[]; added: number } => {
  let library = mediaItems;
  let added = 0;
  const items = takes.map((take, index) => {
    const existing = library.find((item) => item.type === 'video' && item.url === take.url);
    if (existing) {
      // A new reading wins over a missing or different stored length (a stale 5 s would cut the take short).
      if (take.duration && (!existing.duration || (!take.durationIsEstimate && Math.abs(existing.duration - take.duration) > 0.05))) {
        const updated = { ...existing, duration: take.duration };
        library = library.map((item) => (item === existing ? updated : item));
        return updated;
      }
      return existing;
    }
    const description = take.description.trim();
    const item: MediaItem = {
      id: makeId(take, index),
      name: `Shot ${take.label}${description ? `: ${description.length > 40 ? `${description.slice(0, 40)}…` : description}` : ''}`,
      type: 'video',
      url: take.url,
      source: 'generated',
      ...(take.duration ? { duration: take.duration } : {}),
    };
    library = [...library, item];
    added += 1;
    return item;
  });
  return { items, mediaItems: library, added };
};

/**
 * Clips for `items` placed one after another on `trackId`, starting where that track's last clip
 * ends. Each clip plays its whole video (`fallbackDuration` when the length is unknown).
 */
export const clipsAtTrackEnd = (
  clips: TimelineClip[],
  trackId: string,
  items: Array<Pick<MediaItem, 'id' | 'duration'>>,
  makeId: (index: number) => string,
  fallbackDuration = 5,
): TimelineClip[] => {
  let start = clips.filter((clip) => clip.trackId === trackId).reduce((max, clip) => Math.max(max, clip.end), 0);
  return items.map((item, index) => {
    const duration = item.duration && item.duration > 0 ? item.duration : fallbackDuration;
    const clip: TimelineClip = {
      id: makeId(index),
      mediaId: item.id,
      trackId,
      start,
      end: start + duration,
      duration,
      speed: 1,
      sourceIn: 0,
      sourceOut: duration,
      effect: null,
    };
    start += duration;
    return clip;
  });
};

/** "Shot 1.2 added to the timeline at 0:12." / "3 shots added to the timeline from 1:05." */
export const describeTimelineHandoff = (count: number, firstLabel: string, startSeconds: number) => {
  const total = Math.max(0, Math.round(startSeconds));
  const at = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  return count === 1 ? `Shot ${firstLabel} added to the timeline at ${at}.` : `${count} shots added to the timeline from ${at}.`;
};
