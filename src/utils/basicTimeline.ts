/**
 * The edits of the basic timeline (#108): add, move, trim, cut, close a gap. Each takes the clips and returns new ones; what it
 * does not touch, old fields of the removed effects included, stays as it is. On a track, clips never overlap: the later ones
 * make room.
 */
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { hasRemovedRamp } from '../playback/basicClip.ts';
import { DEFAULT_TIMELINE_FPS } from './timecode.ts';

/** Of each kind, that can be added. A project that already has more keeps them. */
export const MOST_TRACKS = 3;
/** One frame. */
export const SHORTEST_CLIP = 1 / DEFAULT_TIMELINE_FPS;
/** Of a file: a clip can hold one picture for as long as it lasts, and what comes after it in the file is not shown. */
const LEAST_PIECE = 0.0005;
const HAIR = 1e-4;

type Items = ReadonlyMap<string, MediaItem>;
export const itemsById = (items: MediaItem[]): Items => new Map(items.map((item) => [item.id, item]));

export const kindOfTrack = (item: Pick<MediaItem, 'type'> | undefined): TimelineTrack['type'] => (item?.type === 'audio' ? 'audio' : 'video');
const speedOf = (clip: TimelineClip) => Math.max(0.05, clip.speed || 1);
/** How much of its file there is. A picture can be shown for as long as wanted, and so can a file nobody measured. */
const lengthOfFile = (clip: TimelineClip, items: Items) => {
  const item = items.get(clip.mediaId);
  return item && item.type !== 'image' && Number(item.duration) > 0 ? Number(item.duration) : Infinity;
};

const finite = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
/** The numbers of a clip put in order, whoever wrote them. */
export const tidyClip = (clip: TimelineClip, items: Items): TimelineClip => {
  const speed = speedOf(clip);
  const file = lengthOfFile(clip, items);
  const asked = { start: finite(clip.start), end: finite(clip.end), sourceIn: Math.max(0, finite(clip.sourceIn)) };
  const start = Math.max(0, asked.start);
  const end = Math.max(start + SHORTEST_CLIP, asked.end);
  // What is before the start of the timeline is not shown: the rest keeps its place.
  const skipped = items.get(clip.mediaId)?.type === 'image' ? 0 : (start - asked.start) * speed;
  const wanted = asked.sourceIn + skipped;
  const sourceIn = wanted < file - LEAST_PIECE ? wanted : Math.max(0, file - SHORTEST_CLIP * speed);
  const askedOut = finite(clip.sourceOut) || asked.sourceIn + (finite(clip.duration) || (end - asked.start) * speed);
  const sourceOut = Math.min(file, askedOut) >= sourceIn + LEAST_PIECE ? Math.min(file, askedOut) : sourceIn + SHORTEST_CLIP * speed;
  return { ...clip, start, end, speed, sourceIn, sourceOut, duration: sourceOut - sourceIn };
};

/** The part of a sound's waveform that a clip plays. Only a list of numbers counts: the cache of an item called "hasOwnProperty" holds a function (#176). */
export const waveOfClip = (wave: unknown, clip: TimelineClip, item?: MediaItem): number[] | null => {
  const length = item?.duration;
  if (!Array.isArray(wave) || !wave.length || !length) return null;
  const from = Math.floor(((clip.sourceIn ?? 0) / length) * wave.length);
  const part = wave.slice(from, Math.max(from + 2, Math.ceil(((clip.sourceOut ?? length) / length) * wave.length)));
  return part.length > 1 && part.every(Number.isFinite) ? part : null;
};

export const clipsOfTrack = (clips: TimelineClip[], trackId: string): TimelineClip[] => clips.filter((clip) => clip.trackId === trackId).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
export const endOfTimeline = (clips: TimelineClip[]): number => clips.reduce((most, clip) => Math.max(most, clip.end), 0);
export const clipAt = (clips: TimelineClip[], trackId: string, time: number) => clips.find((clip) => clip.trackId === trackId && time >= clip.start && time < clip.end);

/** The clips after `first` move on until none overlaps. Those before it stay. */
const makeRoom = (clips: TimelineClip[], first: TimelineClip): TimelineClip[] => {
  const moved = new Map<string, TimelineClip>();
  let free = first.end;
  for (const clip of clipsOfTrack(clips, first.trackId)) {
    if (clip.id === first.id || clip.start < first.start - HAIR) continue;
    if (clip.start >= free - HAIR) break;
    const next = { ...clip, start: free, end: free + (clip.end - clip.start) };
    moved.set(clip.id, next);
    free = next.end;
  }
  return moved.size ? clips.map((clip) => moved.get(clip.id) ?? clip) : clips;
};

/** Where a clip that is dropped at `start` can begin: over another, it goes after it if it was dropped on its second half, or before it. */
const freeStart = (clips: TimelineClip[], trackId: string, id: string, start: number): number => {
  const under = clipsOfTrack(clips, trackId).find((clip) => clip.id !== id && start > clip.start + HAIR && start < clip.end - HAIR);
  if (!under) return Math.max(0, start);
  return start - under.start > (under.end - under.start) / 2 ? under.end : under.start;
};

const put = (clips: TimelineClip[], clip: TimelineClip): TimelineClip[] => {
  const length = clip.end - clip.start;
  const start = freeStart(clips, clip.trackId, clip.id, clip.start);
  const placed = { ...clip, start, end: start + length };
  return makeRoom(clips.some((entry) => entry.id === clip.id) ? clips.map((entry) => (entry.id === clip.id ? placed : entry)) : [...clips, placed], placed);
};

/** A clip with the whole of a file, or the part chosen of it, at the end of its track when no place is given. */
export const addClip = (clips: TimelineClip[], item: MediaItem, trackId: string, id: string, at: { start?: number; sourceIn?: number; sourceOut?: number } = {}): TimelineClip[] => {
  const still = item.type === 'image';
  const file = !still && item.duration && item.duration > 0 ? item.duration : Infinity;
  const length = file < Infinity ? file : Math.max(0, at.sourceIn ?? 0) + (item.duration || 5);
  // A picture has no times of its own: what is asked for is how long it shows.
  const most = still && at.sourceOut !== undefined ? Math.max(0, at.sourceOut - (at.sourceIn ?? 0)) : length;
  const sourceIn = still ? 0 : Math.min(Math.max(0, at.sourceIn ?? 0), Math.max(0, length - SHORTEST_CLIP));
  const sourceOut = Math.max(sourceIn + SHORTEST_CLIP, still ? most : Math.min(file, at.sourceOut ?? length));
  const start = at.start ?? endOfTimeline(clipsOfTrack(clips, trackId));
  return put(clips, { id, mediaId: item.id, trackId, start, end: start + sourceOut - sourceIn, duration: sourceOut - sourceIn, speed: 1, sourceIn, sourceOut, effect: null });
};

export const moveClip = (clips: TimelineClip[], id: string, start: number, trackId?: string): TimelineClip[] => {
  const clip = clips.find((entry) => entry.id === id);
  if (!clip) return clips;
  return put(clips, { ...clip, trackId: trackId ?? clip.trackId, start: Math.max(0, start), end: Math.max(0, start) + clip.end - clip.start });
};

/** Moves an edge to a time, as far as its file and its neighbour allow. */
export const trimClip = (clips: TimelineClip[], id: string, edge: 'start' | 'end', time: number, items: Items): TimelineClip[] => {
  const saved = clips.find((entry) => entry.id === id);
  if (!saved) return clips;
  const clip = tidyClip(saved, items);
  const still = items.get(clip.mediaId)?.type === 'image';
  const others = clipsOfTrack(clips, clip.trackId).filter((entry) => entry.id !== id);
  const middle = (clip.start + clip.end) / 2;
  // A piece shorter than its clip is held on its last picture: moving an edge does not show more of the file.
  const isHeld = !still && (clip.end - clip.start) * clip.speed > clip.sourceOut! - clip.sourceIn! + 0.001;
  let next: TimelineClip;
  if (edge === 'start') {
    const before = others.filter((entry) => (entry.start + entry.end) / 2 < middle).reduce((most, entry) => Math.max(most, entry.end), 0);
    const least = Math.max(Math.min(before, clip.start), still ? 0 : clip.start - clip.sourceIn! / clip.speed);
    const start = Math.min(clip.end - SHORTEST_CLIP, Math.max(least, time));
    next = still ? { ...clip, start } : { ...clip, start, sourceIn: Math.min(Math.max(0, clip.sourceIn! + (start - clip.start) * clip.speed), clip.sourceOut! - 0.001) };
  } else {
    const after = others.filter((entry) => (entry.start + entry.end) / 2 > middle).reduce((least, entry) => Math.min(least, entry.start), Infinity);
    const most = Math.min(Math.max(after, clip.end), still ? Infinity : Math.max(isHeld ? clip.end : 0, clip.start + (lengthOfFile(clip, items) - clip.sourceIn!) / clip.speed));
    const end = Math.max(clip.start + SHORTEST_CLIP, Math.min(most, time));
    next = { ...clip, end };
  }
  const sourceIn = still ? 0 : next.sourceIn!;
  const most = still ? Infinity : isHeld ? clip.sourceOut! : lengthOfFile(clip, items);
  const sourceOut = Math.min(most, sourceIn + (next.end - next.start) * clip.speed);
  next = { ...next, sourceIn, sourceOut, duration: sourceOut - sourceIn };
  return clips.map((entry) => (entry.id === id ? next : entry));
};

/** Both pieces have a frame at least. */
export const canSplitAt = (clip: TimelineClip, time: number): boolean => time >= clip.start + SHORTEST_CLIP - HAIR && time <= clip.end - SHORTEST_CLIP + HAIR;
/** What a cut at a time cuts: the selected clip when it is there, even if its track is locked, or else one on an open track, first on the one in use. */
export const clipToSplit = (clips: TimelineClip[], tracks: TimelineTrack[], time: number, selectedId?: string | null, activeTrackId?: string | null): TimelineClip | null => {
  const locked = new Set(tracks.filter((track) => track.isLocked).map((track) => track.id));
  const under = clips.filter((clip) => canSplitAt(clip, time));
  const selected = under.find((clip) => clip.id === selectedId);
  if (selected) return locked.has(selected.trackId) ? null : selected;
  const open = under.filter((clip) => !locked.has(clip.trackId));
  return open.find((clip) => clip.trackId === activeTrackId) ?? open[0] ?? null;
};

/** Ends a clip at a time of its file, as typed: a last picture that was held is not any more. */
export const trimToSource = (clips: TimelineClip[], id: string, time: number, items: Items): TimelineClip[] => {
  const saved = clips.find((entry) => entry.id === id);
  if (!saved) return clips;
  const clip = tidyClip(saved, items);
  const plain = { ...clip, end: Math.min(clip.end, clip.start + (clip.sourceOut! - clip.sourceIn!) / clip.speed) };
  return trimClip(clips.map((entry) => (entry.id === id ? plain : entry)), id, 'end', clip.start + (time - clip.sourceIn!) / clip.speed, items);
};

/** Two clips where there was one; null when the time is not inside it. */
export const splitClip = (clips: TimelineClip[], id: string, time: number, newId: string, items: Items): TimelineClip[] | null => {
  const saved = clips.find((entry) => entry.id === id);
  if (!saved || !canSplitAt(saved, time)) return null;
  const clip = tidyClip(saved, items);
  const cut = clip.sourceIn! + (time - clip.start) * clip.speed;
  const still = items.get(clip.mediaId)?.type === 'image';
  const firstOut = Math.min(cut, clip.sourceOut!);
  const first = still ? { ...clip, end: time, sourceIn: 0, sourceOut: time - clip.start, duration: time - clip.start }
    : { ...clip, end: time, sourceOut: firstOut, duration: firstOut - clip.sourceIn! };
  // The piece after a picture that was held on its last one keeps holding it.
  const sourceIn = still ? 0 : Math.min(cut, clip.sourceOut! - 0.001);
  const sourceOut = still ? clip.end - time : clip.sourceOut!;
  const second = { ...clip, id: newId, start: time, sourceIn, sourceOut, duration: sourceOut - sourceIn };
  return clips.flatMap((entry) => (entry.id === id ? [first, second] : [entry]));
};

/** `close`: what comes after it on its track takes its place. */
export const removeClip = (clips: TimelineClip[], id: string, close = false): TimelineClip[] => {
  const gone = clips.find((entry) => entry.id === id);
  if (!gone) return clips;
  const length = gone.end - gone.start;
  return clips.filter((entry) => entry.id !== id).map((entry) => (close && entry.trackId === gone.trackId && entry.start >= gone.end - HAIR ? { ...entry, start: entry.start - length, end: entry.end - length } : entry));
};

/** The same piece again, right after it. */
export const duplicateClip = (clips: TimelineClip[], id: string, newId: string): TimelineClip[] => {
  const clip = clips.find((entry) => entry.id === id);
  return clip ? put(clips, { ...clip, id: newId, start: clip.end, end: clip.end * 2 - clip.start }) : clips;
};

/** How loud a clip is, from 0 to 1. A clip with an old speed ramp was silent: it is heard once it is given a volume. */
export const setClipVolume = (clip: TimelineClip, volume: number): TimelineClip => ({
  ...clip, volume: Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1)),
  ...(hasRemovedRamp(clip) ? { speedRamp: { ...clip.speedRamp!, audio: 'pitch' as const } } : {}),
});

/** The nearest of `points` within `reach`, or else the nearest frame: a cut in the middle of one would fall on another when it is exported. */
export const snapTo = (time: number, points: Iterable<number>, reach: number, fps = DEFAULT_TIMELINE_FPS): number => {
  let best = Math.round(time * fps) / fps;
  let distance = reach;
  for (const point of points) if (Math.abs(point - time) < distance) { best = point; distance = Math.abs(point - time); }
  return best;
};
/** Where cuts are, for the arrows and to snap to. */
export const editPoints = (clips: TimelineClip[], except?: string): number[] => [...new Set([0, ...clips.filter((clip) => clip.id !== except).flatMap((clip) => [clip.start, clip.end])])].sort((a, b) => a - b);

export const canAddTrack = (tracks: TimelineTrack[], type: TimelineTrack['type']): boolean => tracks.filter((track) => track.type === type).length < MOST_TRACKS;
/** V1, V2… from the bottom, A1, A2… from the top. */
export const trackLabel = (tracks: TimelineTrack[], trackId: string): string => {
  const track = tracks.find((entry) => entry.id === trackId);
  return track ? `${track.type === 'video' ? 'V' : 'A'}${tracks.filter((entry) => entry.type === track.type).indexOf(track) + 1}` : '';
};
/** Where a new clip goes: the track in use, or the first free one of its kind. */
export const trackFor = (tracks: TimelineTrack[], type: TimelineTrack['type'], activeId?: string | null): TimelineTrack | null => {
  const open = tracks.filter((track) => track.type === type && !track.isLocked);
  return open.find((track) => track.id === activeId) ?? open.find((track) => track.isTargeted) ?? open[0] ?? null;
};
