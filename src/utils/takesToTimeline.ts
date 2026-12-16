import type { MediaItem, TimelineClip, TimelineTrack } from '../types';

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
      const newLength = Boolean(take.duration && (!existing.duration || (!take.durationIsEstimate && Math.abs(existing.duration - take.duration) > 0.05)));
      // The item remembers its shot, so its clips are found after the take leaves the shot (#30).
      const newShot = existing.fromShot !== take.shot && existing.source === 'generated';
      // An archived take used on the timeline is a normal Library item again (#43).
      const unarchive = Boolean(existing.archived && !existing.archived.alreadyInLibrary);
      if (newLength || newShot || unarchive) {
        const updated = { ...existing, ...(newLength ? { duration: take.duration } : {}), ...(newShot ? { fromShot: take.shot } : {}), ...(unarchive ? { archived: { ...existing.archived!, alreadyInLibrary: true } } : {}) };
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
      fromShot: take.shot,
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

/** A Filming shot's takes, as #30 needs them: every take URL and the one shown. */
export type ShotTakeUrls = { shot: number; urls: string[]; shownUrl: string | null };

/**
 * Library videos that are earlier takes of `target` (#30): a take still on the shot, or a video
 * that was sent or discarded from it (`fromShot`) and is not now a take of another shot. The
 * shown take is never one of them.
 */
export const earlierTakeMediaIds = (target: ShotTakeUrls, shots: ShotTakeUrls[], mediaItems: MediaItem[]): Set<string> => {
  const ownUrls = new Set(target.urls);
  const otherUrls = new Set(shots.filter((entry) => entry.shot !== target.shot).flatMap((entry) => entry.urls));
  const ids = new Set<string>();
  for (const item of mediaItems) {
    // Only videos the app generated: the user's own footage (uploads, stock) is never swapped out,
    // also when it was attached as a take or tagged in a hand-edited project file (#30 review).
    if (item.type !== 'video' || item.source !== 'generated' || !item.url || item.url === target.shownUrl) continue;
    // A video that is also a take of another shot is left alone: its clips may be that shot's.
    if (otherUrls.has(item.url)) continue;
    if (ownUrls.has(item.url) || (Number.isInteger(item.fromShot) && item.fromShot === target.shot)) ids.add(item.id);
  }
  return ids;
};

/**
 * For each shot with a shown take: how many timeline clips play one of its earlier takes (only
 * shots with at least one are listed). `locked` counts the ones on locked tracks, which are not replaced.
 */
export const shotsWithEarlierTakesOnTimeline = (
  shots: ShotTakeUrls[],
  mediaItems: MediaItem[],
  clips: TimelineClip[],
  tracks: Array<Pick<TimelineTrack, 'id' | 'isLocked'>>,
): Map<number, { clips: number; locked: number }> => {
  const lockedTracks = new Set(tracks.filter((track) => track.isLocked).map((track) => track.id));
  const result = new Map<number, { clips: number; locked: number }>();
  for (const shot of shots) {
    if (!shot.shownUrl) continue;
    const ids = earlierTakeMediaIds(shot, shots, mediaItems);
    if (!ids.size) continue;
    const matching = clips.filter((clip) => ids.has(clip.mediaId));
    if (!matching.length) continue;
    result.set(shot.shot, { clips: matching.length, locked: matching.filter((clip) => lockedTracks.has(clip.trackId)).length });
  }
  return result;
};

/**
 * Put `item` in place of every clip whose media is in `mediaIds` (#30), on unlocked tracks. Each
 * replaced clip keeps its place, effects, filters, transform, volume, speed, transition and
 * keyframes; its trim is reset to the whole new video (the old trim belonged to the old video) and a
 * speed ramp, which maps the old video's time, is dropped. Ripple: the clip takes the new length and
 * the later clips of its track move by the difference. Clips on other tracks do not move.
 */
export const replaceClipsMedia = (
  clips: TimelineClip[],
  mediaIds: Set<string>,
  item: Pick<MediaItem, 'id' | 'duration'>,
  lockedTrackIds: Set<string>,
  fallbackDuration = 5,
): { clips: TimelineClip[]; replaced: Array<{ trackId: string; start: number }>; lockedSkipped: number } => {
  const length = item.duration && item.duration > 0 ? item.duration : fallbackDuration;
  const byId = new Map<string, TimelineClip>();
  const shiftById = new Map<string, number>();
  const replaced: Array<{ trackId: string; start: number }> = [];
  let lockedSkipped = 0;
  const trackIds = [...new Set(clips.map((clip) => clip.trackId))];
  for (const trackId of trackIds) {
    const onTrack = clips.filter((clip) => clip.trackId === trackId);
    if (lockedTrackIds.has(trackId)) {
      lockedSkipped += onTrack.filter((clip) => mediaIds.has(clip.mediaId)).length;
      continue;
    }
    const targets = onTrack.filter((clip) => mediaIds.has(clip.mediaId));
    if (!targets.length) continue;
    const newLengthOf = (clip: TimelineClip) => length / (clip.speed > 0 ? clip.speed : 1);
    // Ripple: a clip moves by the length change of every replaced clip that ended (before the
    // change) at or before its start. From the original positions, so overlapping replaced clips add up.
    const shiftAt = (start: number) => targets
      .filter((target) => target.end <= start + 1e-6)
      .reduce((sum, target) => sum + newLengthOf(target) - (target.end - target.start), 0);
    for (const clip of onTrack) {
      const moved = shiftAt(clip.start);
      const start = clip.start + moved;
      if (!mediaIds.has(clip.mediaId)) {
        if (moved) {
          byId.set(clip.id, { ...clip, start, end: clip.end + moved });
          shiftById.set(clip.id, moved);
        }
        continue;
      }
      const newLength = newLengthOf(clip);
      const { speedRamp: _ramp, ...kept } = clip;
      const next: TimelineClip = {
        ...kept,
        mediaId: item.id,
        start,
        end: start + newLength,
        duration: length,
        sourceIn: 0,
        sourceOut: length,
        ...(clip.transitionOut ? { transitionOut: { ...clip.transitionOut, duration: Math.min(clip.transitionOut.duration, newLength) } } : {}),
      };
      byId.set(clip.id, next);
      if (moved) shiftById.set(clip.id, moved);
      replaced.push({ trackId, start });
    }
  }
  // Subtitles made from a clip move with it, also on another track.
  for (const clip of clips) {
    const source = clip.subtitleSegment?.sourceClipId;
    const moved = source ? shiftById.get(source) : undefined;
    if (!moved || byId.has(clip.id) || lockedTrackIds.has(clip.trackId)) continue;
    byId.set(clip.id, { ...clip, start: clip.start + moved, end: clip.end + moved });
  }
  return { clips: clips.map((clip) => byId.get(clip.id) || clip), replaced: replaced.sort((a, b) => a.start - b.start), lockedSkipped };
};

/** "Shot 1.2: 2 clips replaced with the shown take, at 0:12 and 1:40." */
export const describeTimelineReplace = (label: string, starts: number[], lockedSkipped: number) => {
  const at = (seconds: number) => {
    const total = Math.max(0, Math.round(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };
  const times = starts.map(at);
  const list = times.length <= 1 ? times.join('') : `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}`;
  const head = starts.length === 0
    ? `Shot ${label}: nothing replaced.`
    : `Shot ${label}: ${starts.length === 1 ? 'clip' : `${starts.length} clips`} replaced with the shown take, at ${list}.`;
  const locked = lockedSkipped ? ` ${lockedSkipped} on a locked track left as ${lockedSkipped === 1 ? 'it was' : 'they were'}.` : '';
  // Ripple moves only the clip's own track (and subtitles made from moved clips).
  const others = starts.length ? ' Other tracks were not moved.' : '';
  return `${head}${others}${locked}`;
};

/** `library` with `items` in it: an item with the same id is replaced, a missing one appended. */
export const withLibraryItems = (library: MediaItem[], items: MediaItem[]) => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const kept = library.map((entry) => byId.get(entry.id) || entry);
  const present = new Set(library.map((entry) => entry.id));
  return [...kept, ...items.filter((item) => !present.has(item.id))];
};
