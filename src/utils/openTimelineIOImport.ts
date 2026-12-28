import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { asFileUrl, fileAddress, isServedAddress, playbackAddress, sameFileUrl } from './fileUrl.ts';
import { LONGEST, MOST_CLIPS, isPlainFile, label } from './sequence.ts';

type OtioObject = Record<string, unknown>;

/** In seconds. The editor gives it an id. */
export type ImportedMarker = { time: number; name: string; color: string; comment: string; duration: number };

export type OpenTimelineIOImportResult = {
  projectName: string;
  fps: number;
  width: number;
  height: number;
  mediaItems: MediaItem[];
  timelineTracks: TimelineTrack[];
  timelineClips: TimelineClip[];
  markers?: ImportedMarker[];
  warnings: string[];
};

export type OpenTimelineIOImportMode = 'replace' | 'append';

export type ApplyOpenTimelineIOImportInput = {
  mode: OpenTimelineIOImportMode;
  currentMediaItems: MediaItem[];
  currentTimelineTracks: TimelineTrack[];
  currentTimelineClips: TimelineClip[];
  imported: OpenTimelineIOImportResult;
};

export type AppliedOpenTimelineIOImport = {
  mediaItems: MediaItem[];
  timelineTracks: TimelineTrack[];
  timelineClips: TimelineClip[];
  markers: ImportedMarker[];
  activeTrackId: string | null;
  importedMediaCount: number;
  reusedMediaCount: number;
  importedTrackCount: number;
  importedClipCount: number;
  warnings: string[];
  summary: string;
};

const DEFAULT_FPS = 30;
const DEFAULT_WIDTH = 1920;
const DEFAULT_HEIGHT = 1080;
/** One frame at the fastest rate. */
const MIN_CLIP_DURATION = 1 / 120;

const isObject = (value: unknown): value is OtioObject =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

const getObject = (value: unknown, key: string): OtioObject | null => {
  if (!isObject(value)) return null;
  const child = value[key];
  return isObject(child) ? child : null;
};

const getArray = (value: unknown, key: string): unknown[] => {
  if (!isObject(value)) return [];
  const child = value[key];
  return Array.isArray(child) ? child : [];
};

const getString = (value: unknown, fallback = '') => (
  typeof value === 'string' && value.trim() ? value.trim() : fallback
);

const getNumber = (value: unknown, fallback = 0) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const getAiMetadata = (value: unknown): OtioObject => {
  const metadata = getObject(value, 'metadata');
  const aiMetadata = getObject(metadata, 'ai_video_editor');
  return aiMetadata || {};
};

/** 23.976, 29.97 and 59.94 stay so; the rest are whole. */
const normalizeFps = (value: unknown) => {
  const fps = getNumber(value, DEFAULT_FPS);
  if (fps < 1 || fps > 240) return DEFAULT_FPS;
  return [23.976, 29.97, 59.94].find((rate) => Math.abs(rate - fps) < 0.006) ?? Math.round(fps);
};

/** The media in use: since 0.15 a clip can name several, one of them active. */
const getMediaReference = (clip: OtioObject) => {
  const references = getObject(clip, 'media_references');
  const key = getString(clip.active_media_reference_key, 'DEFAULT_MEDIA');
  return (references && Object.hasOwn(references, key) ? getObject(references, key) : null) ?? getObject(clip, 'media_reference');
};

/** The rate of a file made elsewhere: the one its first clip counts with. */
const firstRate = (tracks: OtioObject[]) => {
  for (const track of tracks) for (const child of getArray(track, 'children').filter(isObject)) {
    for (const range of [getObject(child, 'source_range'), getObject(getMediaReference(child), 'available_range')]) {
      const rate = getNumber(getObject(range, 'duration')?.rate);
      if (rate > 0) return rate;
    }
  }
  return DEFAULT_FPS;
};

/** A clip that lists its effects says it there: our note of the speed may be older than a change made in another editor. */
const getSpeed = (clip: OtioObject): number => {
  if (!Array.isArray(clip.effects)) return getNumber(getAiMetadata(clip).speed, 1);
  return clip.effects.filter(isObject).filter((effect) => effect.enabled !== false).reduce((speed, effect) => {
    const schema = getString(effect.OTIO_SCHEMA);
    return /^FreezeFrame\./.test(schema) ? 0 : /^LinearTimeWarp\./.test(schema) ? speed * getNumber(effect.time_scalar, 1) : speed;
  }, 1);
};

const rationalTimeToSeconds = (value: unknown, fallbackRate: number) => {
  if (!isObject(value)) return 0;
  const frames = getNumber(value.value, 0);
  const rate = getNumber(value.rate, fallbackRate);
  if (rate <= 0) return 0;
  const seconds = frames / rate;
  // A timecode near midnight at 23.976 counts a little more than a day.
  if (Math.abs(seconds) > LONGEST * 1.01) throw new Error('This timeline has a time longer than a day.');
  return seconds;
};

const timeRangeDurationSeconds = (value: unknown, fallbackRate: number) => {
  const duration = getObject(value, 'duration');
  return rationalTimeToSeconds(duration, fallbackRate);
};

const timeRangeStartSeconds = (value: unknown, fallbackRate: number) => {
  const startTime = getObject(value, 'start_time');
  return rationalTimeToSeconds(startTime, fallbackRate);
};

const sanitizeIdPart = (value: string) => {
  const normalized = value
    .toLowerCase()
    .replace(/\.[a-z0-9]{1,6}$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'item';
};

/** The next number for each name, so that a thousand of the same do not count from 2 each time. */
const nextNumbers = new WeakMap<Set<string>, Map<string, number>>();
const makeUniqueId = (candidate: string, usedIds: Set<string>) => {
  const clean = sanitizeIdPart(candidate);
  const base = clean in Object.prototype ? 'item' : clean;
  const next = nextNumbers.get(usedIds) ?? new Map<string, number>();
  nextNumbers.set(usedIds, next);
  let id = base;
  for (let index = next.get(base) ?? 2; usedIds.has(id); index += 1) {
    id = `${base}-${index}`;
    next.set(base, index + 1);
  }
  usedIds.add(id);
  return id;
};

const makeUniquePreservedId = (candidate: unknown, fallback: string, usedIds: Set<string>) => {
  // Names every object has, like "constructor", would be found in lists where nobody put them.
  const given = label(getString(candidate));
  const preferred = given in Object.prototype ? '' : given;
  if (preferred && !usedIds.has(preferred)) {
    usedIds.add(preferred);
    return preferred;
  }
  return makeUniqueId(preferred || fallback, usedIds);
};

const basenameFromUrl = (url: string) => {
  const cleanUrl = url.split(/[?#]/)[0] || url;
  const rawName = cleanUrl.split('/').filter(Boolean).pop() || cleanUrl;
  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
};

const inferMediaType = (url: string, trackType: TimelineTrack['type']): MediaItem['type'] => {
  if (trackType === 'audio') return 'audio';
  if (/\.(wav|mp3|m4a|aac|flac|ogg|aiff?)(?:$|[?#])/i.test(url)) return 'audio';
  if (/\.(png|jpe?g|webp|gif|bmp|svg|exr|tiff?)(?:$|[?#])/i.test(url)) return 'image';
  return 'video';
};

const isGap = (child: OtioObject) =>
  getString(child.OTIO_SCHEMA).toLowerCase().startsWith('gap');

const isTransition = (child: OtioObject) =>
  getString(child.OTIO_SCHEMA).toLowerCase().startsWith('transition');

const isClip = (child: OtioObject) =>
  getString(child.OTIO_SCHEMA).toLowerCase().startsWith('clip');

const isSupportedBlendMode = (value: unknown): TimelineClip['blendMode'] | undefined => {
  const blendMode = getString(value);
  const supported = new Set([
    'normal',
    'screen',
    'overlay',
    'multiply',
    'darken',
    'lighten',
    'color-dodge',
    'soft-light',
    'difference',
  ]);
  return supported.has(blendMode) ? blendMode as TimelineClip['blendMode'] : undefined;
};

const normalizeDuration = (value: number) =>
  Math.max(MIN_CLIP_DURATION, Number(value.toFixed(6)));

const getMediaInterchangeKey = (item: MediaItem) =>
  fileAddress(String(item.sourceUrl || item.originUrl || item.url || '').trim());

const getTimelineEnd = (clips: TimelineClip[]) =>
  clips.reduce((max, clip) => Math.max(max, Number(clip.end) || 0), 0);

/** How long an item lasts: what it says, or else what it holds. */
const lengthOf = (item: OtioObject, fps: number, depth = 0): number => {
  const range = getObject(item, 'source_range');
  if (range) return Math.max(0, timeRangeDurationSeconds(range, fps));
  if (isClip(item)) return Math.max(0, timeRangeDurationSeconds(getObject(getMediaReference(item), 'available_range'), fps));
  if (depth > 20) return 0;
  const parts = getArray(item, 'children').filter(isObject).filter((child) => !isTransition(child)).map((child) => lengthOf(child, fps, depth + 1));
  const isStack = /^Stack\./.test(getString(item.OTIO_SCHEMA));
  return parts.reduce((length, part) => (isStack ? Math.max(length, part) : length + part), 0);
};

/** Its clips, with where each is and what it reads. Of a track of pictures, those whose sound we wrote apart. */
const placesOf = (track: OtioObject, isPicture: boolean) => {
  let at = 0;
  return new Set(getArray(track, 'children').filter(isObject).filter((child) => !isTransition(child)).flatMap((child) => {
    const from = at;
    at += lengthOf(child, DEFAULT_FPS);
    if (!isClip(child) || (isPicture && getAiMetadata(child).sound_apart !== true)) return [];
    const media = getMediaReference(child);
    const starts = [getObject(child, 'source_range'), getObject(media, 'available_range')].map((range) => timeRangeStartSeconds(range, DEFAULT_FPS).toFixed(4));
    const { clip_id: id, volume } = getAiMetadata(child);
    return [JSON.stringify([id, volume, media?.target_url, from.toFixed(4), at.toFixed(4), starts, getSpeed(child), child.enabled !== false])];
  }));
};
const isSound = (track: OtioObject) => getString(track.kind).toLowerCase() === 'audio';
/**
 * The sound of our own videos is written apart for other editors. While it says the same as its picture it is left out
 * here, where a video comes with its sound; once changed or removed there, it is the picture that has to be silent.
 */
const withoutCopiedSound = (all: OtioObject[]) => {
  const sounds = new Map(all.filter(isSound).map((track) => [getString(getAiMetadata(track).sound_of), track] as const));
  const copies = new Set<OtioObject>();
  const silent = new Set<OtioObject>();
  for (const picture of all.filter((track) => !isSound(track))) {
    const places = placesOf(picture, true);
    if (!places.size) continue;
    const id = getString(getAiMetadata(picture).track_id);
    const sound = id ? sounds.get(id) : undefined;
    sounds.delete(id); // compared once, however many pictures claim it
    const isSame = () => {
      const heard = placesOf(sound!, false);
      return heard.size === places.size && [...heard].every((place) => places.has(place));
    };
    if (sound && (sound.enabled === false) === (picture.enabled === false) && !getObject(sound, 'source_range') && !getObject(picture, 'source_range') && isSame()) copies.add(sound);
    else silent.add(picture);
  }
  return { tracks: all.filter((track) => !copies.has(track)), silent };
};

export const parseOpenTimelineIOToTimeline = (otioText: string): OpenTimelineIOImportResult => {
  const root = JSON.parse(otioText) as unknown;
  if (!isObject(root) || !getString(root.OTIO_SCHEMA).toLowerCase().startsWith('timeline')) {
    throw new Error('The selected file is not an OpenTimelineIO timeline JSON file.');
  }

  const rootMetadata = getAiMetadata(root);
  const size = (value: unknown, standard: number) => Math.min(16384, Math.max(16, Math.round(getNumber(value, standard))));
  const width = size(rootMetadata.width, DEFAULT_WIDTH);
  const height = size(rootMetadata.height, DEFAULT_HEIGHT);
  const projectName = label(getString(root.name)) || 'Imported OTIO Timeline';
  const stack = getObject(root, 'tracks');
  const allTracks = getArray(stack, 'children').filter(isObject);
  const tooMany = () => new Error(`This timeline has more than ${MOST_CLIPS} clips.`);
  // Gaps and the sound of our own videos are not clips here, but looking at them takes time as well.
  if (allTracks.length > MOST_CLIPS || allTracks.reduce((count, track) => count + getArray(track, 'children').length, 0) > MOST_CLIPS * 5) throw tooMany();
  const { tracks: trackObjects, silent } = withoutCopiedSound(allTracks);
  if (trackObjects.reduce((count, track) => count + getArray(track, 'children').filter((child) => isObject(child) && isClip(child)).length, 0) > MOST_CLIPS) throw tooMany();
  const fps = normalizeFps(rootMetadata.fps ?? firstRate(trackObjects));
  const mediaItems: MediaItem[] = [];
  const timelineTracks: TimelineTrack[] = [];
  const timelineClips: TimelineClip[] = [];
  const warnings: string[] = [];
  const usedTrackIds = new Set<string>();
  const usedMediaIds = new Set<string>();
  const usedClipIds = new Set<string>();
  const mediaIdByUrl = new Map<string, string>();
  const mediaById = new Map<string, MediaItem>();
  /** Pictures from other programs, which keep every sound on tracks of its own. */
  const foreignPictures: { clip: TimelineClip; url: string }[] = [];
  const heard = new Map<string, TimelineClip[]>();
  // The whole film can show only a part of what it holds, and so can each track.
  const shown = getObject(stack, 'source_range');
  const shownFrom = shown ? timeRangeStartSeconds(shown, fps) : 0;
  const shownFor = shown ? timeRangeDurationSeconds(shown, fps) : Infinity;

  trackObjects.forEach((trackObject, trackIndex) => {
    const trackName = label(getString(trackObject.name)) || `Track ${trackIndex + 1}`;
    const trackKind = getString(trackObject.kind).toLowerCase();
    const trackType: TimelineTrack['type'] = trackKind === 'audio' ? 'audio' : 'video';
    const trackMetadata = getAiMetadata(trackObject);
    const trackId = makeUniquePreservedId(
      trackMetadata.track_id,
      `${trackType}-${trackName}`,
      usedTrackIds,
    );
    const track: TimelineTrack = {
      id: trackId,
      name: trackName,
      type: trackType,
      isLocked: false,
      isMuted: trackObject.enabled === false,
      isTargeted: true,
      isSolo: false,
    };
    timelineTracks.push(track);

    const window = getObject(trackObject, 'source_range');
    const trackOpens = window ? timeRangeStartSeconds(window, fps) : 0;
    const opens = trackOpens + shownFrom;
    const closes = Math.min(window ? trackOpens + timeRangeDurationSeconds(window, fps) : Infinity, opens + shownFor);
    let cursor = 0;
    getArray(trackObject, 'children').filter(isObject).forEach((child, childIndex) => {
      // A transition lies over its neighbours; the rest takes up time.
      const at = cursor;
      if (!isTransition(child)) cursor += lengthOf(child, fps);
      if (cursor > LONGEST) throw new Error('This timeline is longer than a day.');
      if (isGap(child)) return;
      if (!isClip(child)) {
        warnings.push(`Skipped unsupported OTIO item on ${trackName} at index ${childIndex + 1}.`);
        return;
      }
      const start = Math.max(at, opens, trackOpens);
      const length = Math.min(cursor, closes) - start;
      if (length < MIN_CLIP_DURATION / 2) return; // outside the part that is shown, or empty

      const mediaReference = getMediaReference(child);
      const availableRange = getObject(mediaReference, 'available_range');
      // Without a range of its own, a clip is its whole media.
      const sourceRange = getObject(child, 'source_range') ?? availableRange;
      const duration = normalizeDuration(length);
      const target = getString(mediaReference?.target_url).replace(/^file:\/\/localhost\//i, 'file:///');
      const written = isServedAddress(target) ? target : asFileUrl(target); // the app never writes its own addresses to a file
      if (!isPlainFile(written)) {
        // A web address would be asked for as soon as the clip is shown.
        warnings.push(`Skipped clip "${label(getString(child.name)) || `Clip ${childIndex + 1}`}": ${written ? 'its media is not a file on a disk' : 'it has no media'}.`);
        return;
      }
      const targetUrl = playbackAddress(sameFileUrl(written));

      const mediaReferenceMetadata = getAiMetadata(mediaReference);
      // On a track of sounds only the sound of a video is used: as a video it would be drawn over the film.
      const mediaKey = `${trackType} ${targetUrl}`;
      let mediaId = mediaIdByUrl.get(mediaKey);
      const clipName = label(getString(child.name)) || label(basenameFromUrl(targetUrl));
      const mediaType = trackType === 'audio' ? 'audio' : getString(mediaReferenceMetadata.media_type) as MediaItem['type'] || inferMediaType(targetUrl, trackType);
      // A camera file starts at its timecode: here its first frame is 0.
      const from = timeRangeStartSeconds(sourceRange, fps);
      const fileStart = timeRangeStartSeconds(availableRange, fps);
      const stated = getSpeed(child);
      const speed = stated > 0 ? Math.min(100, Math.max(0.05, stated)) : 1;
      if (stated <= 0) warnings.push(`"${clipName}" is frozen or plays backwards there: here it plays at normal speed.`);
      // Some programs count from 0 all the same. A frame before the first is the rounding between two rates.
      const first = from >= fileStart - 0.1 ? Math.max(0, from - fileStart) : from;
      const sourceIn = Number((first + (start - at) * speed).toFixed(6));
      // As long as the file says it is, or else as far as it is read: a slowed clip lasts longer than its file.
      const availableDuration = timeRangeDurationSeconds(availableRange, fps) || sourceIn + duration * speed;

      if (!mediaId) {
        mediaId = makeUniquePreservedId(
          mediaReferenceMetadata.media_id,
          `otio-media-${mediaItems.length + 1}`,
          usedMediaIds,
        );
        const made: MediaItem = {
          id: mediaId,
          name: clipName,
          type: mediaType === 'audio' || mediaType === 'image' ? mediaType : 'video',
          url: targetUrl,
          sourceUrl: targetUrl,
          originUrl: targetUrl,
          source: 'upload',
          duration: Number(availableDuration.toFixed(6)),
          generatedBy: 'OpenTimelineIO Import',
        };
        mediaItems.push(made);
        mediaById.set(mediaId, made);
        mediaIdByUrl.set(mediaKey, mediaId);
      } else {
        const known = mediaById.get(mediaId)!;
        known.duration = Math.max(known.duration ?? 0, Number(availableDuration.toFixed(6)));
      }

      const childMetadata = getAiMetadata(child);
      const clipId = makeUniquePreservedId(
        childMetadata.clip_id,
        `otio-clip-${timelineClips.length + 1}`,
        usedClipIds,
      );
      const clipDuration = Number(duration.toFixed(6));
      const timelineStart = Number((start - opens).toFixed(6));
      const timelineEnd = Number((timelineStart + clipDuration).toFixed(6));
      const volume = silent.has(trackObject) && childMetadata.sound_apart === true ? 0 : childMetadata.volume === undefined ? undefined : Math.min(10, Math.max(0, getNumber(childMetadata.volume, 1)));
      const blendMode = isSupportedBlendMode(childMetadata.blend_mode);

      const made: TimelineClip = {
        id: clipId,
        mediaId,
        trackId,
        start: timelineStart,
        end: timelineEnd,
        duration: clipDuration,
        speed,
        sourceIn,
        sourceOut: Number((sourceIn + clipDuration * speed).toFixed(6)),
        ...(volume === undefined || volume === 1 ? {} : { volume }),
        ...(child.enabled === false ? { disabled: true } : {}),
        blendMode,
        effect: null,
      };
      timelineClips.push(made);
      if (trackType === 'audio') { const same = heard.get(targetUrl); if (same) same.push(made); else heard.set(targetUrl, [made]); }
      else if (childMetadata.sound_apart === undefined && volume !== 0) foreignPictures.push({ clip: made, url: targetUrl });
    });
  });

  // Its sound is on a track of its own: with that of the picture it would be heard twice.
  for (const { clip, url } of foreignPictures) if (heard.get(url)?.some((sound) => sound.start < clip.end - 0.001 && clip.start < sound.end - 0.001)) clip.volume = 0;

  if (timelineTracks.length === 0 || timelineClips.length === 0) {
    throw new Error(['No importable OTIO clips were found.', ...warnings.slice(0, 3)].join(' '));
  }

  const markers = getArray(stack, 'markers').filter(isObject).slice(0, 2000).flatMap((marker): ImportedMarker[] => {
    const range = getObject(marker, 'marked_range');
    const from = timeRangeStartSeconds(range, fps) - shownFrom;
    const to = Math.min(shownFor, from + Math.max(0, timeRangeDurationSeconds(range, fps)));
    if (shown && (from >= shownFor || to < 0 || (to === 0 && from < 0))) return [];
    const time = Math.max(0, from);
    const color = getString(marker.color).toLowerCase();
    return [{
      time, duration: Math.max(0, to - time), name: label(marker.name) || 'Marker',
      color: color === 'purple' || color === 'magenta' ? 'violet' : color, comment: label(marker.comment, 1000),
    }];
  });

  return {
    projectName,
    fps,
    width,
    height,
    mediaItems,
    timelineTracks,
    timelineClips,
    markers,
    warnings,
  };
};

export const applyOpenTimelineIOImportToProject = ({
  mode,
  currentMediaItems,
  currentTimelineTracks,
  currentTimelineClips,
  imported,
}: ApplyOpenTimelineIOImportInput): AppliedOpenTimelineIOImport => {
  // The sound of a video is not the video.
  const referenceOf = (item: MediaItem) => { const address = getMediaInterchangeKey(item); return address && `${item.type === 'audio' ? 'audio' : 'picture'} ${address}`; };
  const mediaByReference = new Map<string, MediaItem>();
  currentMediaItems.forEach((item) => {
    const key = referenceOf(item);
    if (key) mediaByReference.set(key, item);
  });

  const usedMediaIds = new Set(currentMediaItems.map((item) => item.id));
  const mediaIdRemap = new Map<string, string>();
  const newMediaItems: MediaItem[] = [];
  let reusedMediaCount = 0;

  imported.mediaItems.forEach((item, index) => {
    const key = referenceOf(item);
    const existing = key ? mediaByReference.get(key) : null;
    if (existing) {
      mediaIdRemap.set(item.id, existing.id);
      reusedMediaCount += 1;
      return;
    }

    const id = makeUniquePreservedId(item.id, `otio-media-${index + 1}`, usedMediaIds);
    mediaIdRemap.set(item.id, id);
    newMediaItems.push({ ...item, id });
  });

  const replacingTimeline = mode === 'replace';
  const trackIdRemap = new Map<string, string>();
  const usedTrackIds = new Set(replacingTimeline ? [] : currentTimelineTracks.map((track) => track.id));
  const importedTracks = imported.timelineTracks.map((track, index) => {
    const id = makeUniquePreservedId(track.id, `${track.type}-${track.name || index + 1}`, usedTrackIds);
    trackIdRemap.set(track.id, id);
    return {
      ...track,
      id,
      isLocked: false,
      isSolo: false,
    };
  });

  const hasTargetedTrack = (tracks: TimelineTrack[], type: 'video' | 'audio') =>
    tracks.some((track) => track.type === type && track.isTargeted);
  const normalizeTargets = (tracks: TimelineTrack[]) => tracks.map((track) => ({
    ...track,
    isTargeted: track.isTargeted || !hasTargetedTrack(tracks, track.type),
  }));

  const timelineOffset = replacingTimeline ? 0 : getTimelineEnd(currentTimelineClips);
  const usedClipIds = new Set(replacingTimeline ? [] : currentTimelineClips.map((clip) => clip.id));
  const importedClips = imported.timelineClips.map((clip, index) => {
    const id = makeUniquePreservedId(clip.id, `otio-clip-${index + 1}`, usedClipIds);
    const start = Number((clip.start + timelineOffset).toFixed(6));
    const end = Number((clip.end + timelineOffset).toFixed(6));
    return {
      ...clip,
      id,
      mediaId: mediaIdRemap.get(clip.mediaId) || clip.mediaId,
      trackId: trackIdRemap.get(clip.trackId) || clip.trackId,
      start,
      end,
    };
  });

  const timelineTracks = normalizeTargets(
    replacingTimeline
      ? importedTracks
      : [...currentTimelineTracks, ...importedTracks],
  );
  const timelineClips = replacingTimeline
    ? importedClips
    : [...currentTimelineClips, ...importedClips];
  const importedMediaCount = newMediaItems.length;
  const importedTrackCount = importedTracks.length;
  const importedClipCount = importedClips.length;
  const summary = `${mode === 'replace' ? 'Replaced timeline with' : 'Appended'} ${importedClipCount} OTIO clip(s), ${importedTrackCount} track(s), ${importedMediaCount} new media asset(s), and ${reusedMediaCount} reused media asset(s).`;

  return {
    mediaItems: [...currentMediaItems, ...newMediaItems],
    timelineTracks,
    timelineClips,
    markers: (imported.markers ?? []).map((marker) => ({ ...marker, time: marker.time + timelineOffset })),
    activeTrackId: importedTracks[0]?.id || timelineTracks[0]?.id || null,
    importedMediaCount,
    reusedMediaCount,
    importedTrackCount,
    importedClipCount,
    warnings: imported.warnings,
    summary,
  };
};
