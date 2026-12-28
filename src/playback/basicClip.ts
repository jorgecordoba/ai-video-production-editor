/**
 * What a clip of the basic timeline is: a piece of a file, in a place, with a speed, a volume and a fixed framing.
 * Older projects have clips with looks, titles, transitions, keyframes or speed ramps, which left the app in #108. They
 * stay in the project file. The preview, the MP4 and the sequence for Resolve all show the clip that `basicClip` returns.
 */
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { removedEffectsOf } from '../utils/removedEffects.ts';

/** As it comes: 0, 1, 100 %, "none", "normal", or nothing but these. A size or an opacity of 0 is not. */
const isNeutral = (value: unknown, depth = 0): boolean => !value || value === 1 || value === 100 || value === 'none' || value === 'normal'
  || (typeof value === 'object' && depth < 5 && Object.entries(value).every(([key, entry]) => isNeutral(entry, depth + 1) && !(entry === 0 && /^(scale|opacity|brightness|contrast|saturat)/i.test(key))));

export const hasRemovedRamp = (clip: TimelineClip): boolean => {
  const points = (clip.speedRamp as { points?: unknown } | null | undefined)?.points;
  return Array.isArray(points) && points.length > 0;
};

/** A title is a clip of an empty picture that holds its text. */
export const isRemovedTitle = (clip: TimelineClip, item?: MediaItem): boolean => Boolean(clip.textConfig)
  && (!item || (item.type === 'image' && (/^text-overlay-/.test(item.id) || item.generatedBy === 'Edit Title Tool')));

/** The clip has something that is no longer shown. A speed ramp is told apart: it plays at its average speed. */
export const hasRemovedLook = (clip: TimelineClip): boolean => Boolean(clip.textConfig || clip.transitionOut || clip.chromaKey || removedEffectsOf(clip) || clip.kenBurns?.enabled || clip.transform?.rotation)
  || ![clip.effect, clip.effects, clip.filters, clip.keyframes, clip.blendMode].every((entry) => isNeutral(entry));

/** It fills the frame as it comes. */
export const hasPlainFraming = ({ transform }: TimelineClip): boolean => !transform
  || ((transform.scale ?? 1) === 1 && (transform.opacity ?? 1) === 1 && (transform.position?.x ?? 50) === 50 && (transform.position?.y ?? 50) === 50);

const within = (value: unknown, fallback: number, least: number, most: number) => {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.min(most, Math.max(least, number)) : fallback;
};

export type BasicClip = {
  id: string;
  mediaId: string;
  trackId: string;
  start: number;
  end: number;
  speed: number;
  sourceIn: number;
  sourceOut: number;
  /** 0 to 1. */
  volume: number;
  scale: number;
  opacity: number;
  /** Where its centre is, in % of the frame. */
  x: number;
  y: number;
};

/** Null for what is not shown: a disabled clip, a title, a clip without a length. */
export const basicClip = (clip: TimelineClip, item?: MediaItem): BasicClip | null => {
  const start = Number(clip.start);
  const end = Number(clip.end);
  if (clip.disabled === true || isRemovedTitle(clip, item) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  // With a ramp, `speed` holds its average.
  const speed = within(clip.speed || 1, 1, 0.05, 100);
  const time = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const sourceIn = Math.max(0, time(clip.sourceIn));
  const sourceOut = time(clip.sourceOut) || sourceIn + (time(clip.duration) || (end - start) * speed);
  return {
    id: clip.id, mediaId: clip.mediaId, trackId: clip.trackId, start, end, speed, sourceIn, sourceOut: Math.max(sourceIn + 0.0005, sourceOut),
    // The sound of a ramp was off unless it was asked for.
    volume: hasRemovedRamp(clip) && clip.speedRamp?.audio !== 'pitch' ? 0 : within(clip.volume, 1, 0, 1),
    scale: within(clip.transform?.scale, 1, 0.05, 4), opacity: within(clip.transform?.opacity, 1, 0, 1),
    x: within(clip.transform?.position?.x, 50, -1000, 1000), y: within(clip.transform?.position?.y, 50, -1000, 1000),
  };
};

/** The time in its file that a clip shows at a time of the timeline. */
export const sourceTimeAt = (clip: BasicClip, time: number): number => Math.min(clip.sourceOut, clip.sourceIn + Math.max(0, time - clip.start) * clip.speed);

/**
 * Where to put a video so that it shows the picture of `sourceTime`. A time that falls on the edge between two pictures
 * is cut down to microseconds by the browser, or was added up from steps, and then shows the one before (#125): a
 * millisecond later is still the same picture. Never past the end of the clip, where the next picture starts.
 */
export const stillTimeOf = (sourceTime: number, fileLength?: number, sourceOut?: number): number => {
  const inside = sourceTime + 0.001;
  const time = sourceOut !== undefined && sourceOut > 0.0001 ? Math.min(inside, sourceOut - 0.0001) : inside;
  return fileLength && fileLength > 0 && Number.isFinite(fileLength) ? Math.min(time, fileLength) : time;
};

export type TrackSwitches = Pick<TimelineTrack, 'id' | 'type' | 'volume'> & { isMuted?: boolean; isSolo?: boolean };
/** Which tracks are seen and heard: not the muted ones, nor those next to a solo one. By media: a sound on a video track follows the solo of the sounds. */
export const activeTracks = (tracks: TrackSwitches[]) => {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const solo = { video: tracks.some((track) => track.type === 'video' && track.isSolo), audio: tracks.some((track) => track.type === 'audio' && track.isSolo) };
  return (trackId: string, kind: MediaItem['type']): boolean => {
    const track = byId.get(trackId);
    return Boolean(track && !track.isMuted && (!solo[kind === 'audio' ? 'audio' : 'video'] || track.isSolo));
  };
};
/** How loud a track is, from 0 to 1. Its clips are heard at their volume times this. */
export const volumeOfTrack = (track: { volume?: unknown } | undefined): number => within(track?.volume, 1, 0, 1);

/** How many clips of the timeline have something that no longer shows, for the notices of Edit and Deliver. */
export const removedFromClips = (clips: TimelineClip[], items: MediaItem[]) => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const count = { titles: 0, looks: 0, ramps: 0 };
  for (const clip of clips) {
    if (!clip || clip.disabled === true) continue;
    if (isRemovedTitle(clip, byId.get(clip.mediaId))) { count.titles += 1; continue; }
    if (hasRemovedLook(clip)) count.looks += 1;
    if (hasRemovedRamp(clip)) count.ramps += 1;
  }
  return count;
};
/** In words, or an empty text. */
export const removedNotice = ({ titles, looks, ramps }: ReturnType<typeof removedFromClips>): string => [
  looks && `${looks} clip${looks === 1 ? ' has' : 's have'} effects, colour, text, keyframes or transitions, which are no longer shown`,
  ramps && `${ramps} play${ramps === 1 ? 's' : ''} at the average speed of ${ramps === 1 ? 'its' : 'their'} speed ramp`,
  titles && `${titles} title${titles === 1 ? ' is' : 's are'} left out`,
].filter(Boolean).join('; ');
