/**
 * The one sequence that every export reads (#98): the timeline of the basic editor and a rough cut of filmed shots become
 * the same tracks, clips and markers. Times are whole frames of the sequence, so cuts that touch keep touching.
 */
import { mockNotes } from './mockNotes.ts';
import type { MediaItem, ShotPrompt, TimelineClip, TimelineTrack } from '../types';
import { removedEffectsOf } from './removedEffects.ts';
import { clipSourceTimeAt, hasSpeedRamp } from '../playback/speedRamp.ts';
import { asFileUrl } from './fileUrl.ts';

/** Frames per second as a fraction: 24000/1001 is 23.976. */
export type SequenceRate = { num: number; den: number };

export type SequenceClip = {
  id: string;
  name: string;
  mediaId: string;
  kind: MediaItem['type'];
  /** Inside the project folder ("media/…"), so that a moved project keeps its files; null for a file outside it. */
  path: string | null;
  /** Its address when it was exported. */
  url: string;
  /** In frames of the sequence, as `duration`. */
  start: number;
  duration: number;
  /** The part of its file it uses, in frames of the sequence. A still uses none. */
  sourceIn: number;
  sourceDuration: number;
  /** The length of the whole file, measured, never less than what the clip uses. Null for a still. */
  mediaDuration: number | null;
  /** What the file says of itself. */
  file: Omit<MediaFacts, 'exists'>;
  /** 1 is as recorded. */
  volume: number;
  speed: number;
  /** The shot it is a take of. */
  shot?: number;
};
export type SequenceTrack = { id: string; name: string; clips: SequenceClip[] };
export type SequenceMarker = { frame: number; name: string; duration?: number; comment?: string; color?: string };
export type Sequence = {
  name: string;
  rate: SequenceRate;
  width: number;
  height: number;
  duration: number;
  /** From the bottom to the top. */
  video: SequenceTrack[];
  audio: SequenceTrack[];
  markers: SequenceMarker[];
  /** What the sequence cannot say and the user should know: effects, speed changes… */
  notes: string[];
};

/** What is known of a file on the disk. `duration` in seconds; null when it cannot be measured. */
export type MediaFacts = {
  exists: boolean;
  duration: number | null;
  /** The length of the picture alone, when a sound outlasts it. */
  pictureDuration?: number;
  width?: number;
  height?: number;
  fps?: number;
  hasAudio?: boolean;
  audioRate?: number;
  audioChannels?: number;
  /** How many sounds it holds, one per language or microphone. */
  audioStreams?: number;
  /** The timecode a camera wrote in it, "01:00:00:00". */
  timecode?: string;
  /** Made by the mock mode (#124). */
  mock?: boolean;
};
export type SequenceSources = {
  /** The path of an address inside the project folder, or null. */
  projectPath: (url: string) => string | null;
  /** It decides which files may be looked at: an address outside the project can lead anywhere. */
  look: (media: { path: string | null; url: string; kind: MediaItem['type'] }) => Promise<MediaFacts>;
};

type Frame = { projectName: string; fps: number; width: number; height: number };
export type TimelineSequenceInput = Frame & {
  mediaItems: MediaItem[];
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  /** In seconds. */
  markers?: Array<{ time: number; name?: string; duration?: number; comment?: string; color?: string }>;
};
/** The shots in the order they are shown; those without a take are left out. Without a rate or a size, those most takes have. */
export type ShotSequenceInput = Pick<Frame, 'projectName'> & Partial<Frame> & { shots: ShotPrompt[]; labelOf?: (shot: ShotPrompt) => string };

const SHOWN_PROBLEMS = 20;
/** An export that would lead to missing or wrong media: says everything that has to be put right. */
export class SequenceProblems extends Error {
  problems: string[];
  constructor(problems: string[]) {
    const more = problems.length - SHOWN_PROBLEMS;
    super(`The sequence cannot be exported yet:\n${problems.slice(0, SHOWN_PROBLEMS).map((problem) => `• ${problem}`).join('\n')}${more > 0 ? `\n• … and ${more} more.` : ''}`);
    this.problems = problems;
  }
}

const RATES = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 100, 119.88, 120];
export const sequenceRate = (fps: number): SequenceRate => {
  const known = RATES.find((rate) => Math.abs(rate - fps) < 0.006);
  if (known === undefined) throw new Error(`${fps} frames per second is not a rate that editors read. Use 23.976, 24, 25, 29.97, 30, 48, 50, 59.94 or 60.`);
  // 23.976, 29.97, 59.94: the next whole rate, slowed down by 1000/1001.
  return Number.isInteger(known) ? { num: known, den: 1 } : { num: Math.ceil(known) * 1000, den: 1001 };
};
export const framesOf = (seconds: number, { num, den }: SequenceRate) => Math.round((seconds * num) / den);
export const secondsOf = (frames: number, { num, den }: SequenceRate) => (frames * den) / num;

type Draft = Omit<SequenceClip, 'path' | 'url' | 'mediaDuration' | 'duration' | 'sourceDuration' | 'file'> & {
  /** Null: as long as its file. */
  duration: number | null;
  /** Where it stops reading its file, in frames, before rounding. */
  sourceEnd: number;
  /** The addresses its file is known by; the first of the project folder is taken, or else the first of the disk. */
  urls: unknown[];
};

/** A project file can hold any number: nothing here is longer than a day or has more clips than an editor takes. */
export const LONGEST = 24 * 3600;
export const MOST_CLIPS = 10_000;
const LOOKS_AT_ONCE = 4;

const size = (value: number, standard: number) => {
  const pixels = Math.round(Number(value));
  return pixels >= 16 && pixels <= 16384 ? pixels : standard;
};
// XML cannot hold control characters, and marks that turn the text around could fake a path.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const plain = (text: unknown) => (typeof text === 'string' || typeof text === 'number' ? String(text) : '').replace(HIDDEN, '');
/** A name in one line, without what is hidden in it. */
export const label = (text: unknown, most = 96) => [...plain(text).replace(/\s+/g, ' ').trim()].slice(0, most).join('');
const readable = (url: string) => { try { return label(decodeURI(url), 300); } catch { return label(url, 300); } };
const isInside = (path: string | null): path is string => Boolean(path) && plain(path) === path && !/^[\\/]|^[a-z]:|\0/i.test(path!) && !path!.split(/[\\/]/).includes('..');

/** A whole path on a disk. One that climbs or hides its slashes is not a file somebody chose. */
export const isPlainFile = (url: string) => plain(url) === url && /^file:\/\/(?:\/(?!\/)|[^/])/i.test(url) && !/%00|%5c|%2f|[\u0000-\u001f]/i.test(url) && !url.replace(/%2e/gi, '.').split(/[\\/?#]/).includes('..');

/** Which file a clip is: the one of the project, or else the first given one on the disk. */
const locate = (draft: Draft, sources: SequenceSources): { path: string | null; url: string } | null => {
  const known = draft.urls.filter((url): url is string => typeof url === 'string' && url !== '').map(asFileUrl);
  for (const url of known) {
    const path = sources.projectPath(url);
    // "media/./a.mp4" is the same file: it is measured once.
    if (isInside(path)) return { path: path.split('/').filter((name) => name && name !== '.').join('/'), url };
  }
  const url = known.find(isPlainFile);
  return url ? { path: null, url } : null;
};

type Looked = Map<Draft, { path: string | null; url: string; facts: MediaFacts }>;
/** Looks at every file once, a few at a time. */
const lookAtFiles = async (drafts: Draft[], sources: SequenceSources, problems: Set<string>): Promise<Looked> => {
  const files = new Map<string, { media: { path: string | null; url: string; kind: MediaItem['type'] }; drafts: Draft[] }>();
  for (const draft of drafts) {
    const place = locate(draft, sources);
    if (!place) {
      problems.add(`"${draft.name}" is not a file of the project yet. Save the project first, or import the file.`);
      continue;
    }
    const key = `${draft.kind} ${place.path ?? place.url}`;
    const file = files.get(key) ?? { media: { ...place, kind: draft.kind }, drafts: [] };
    file.drafts.push(draft);
    files.set(key, file);
  }
  const looked: Looked = new Map();
  const waiting = [...files.values()];
  await Promise.all(Array.from({ length: LOOKS_AT_ONCE }, async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) {
      const facts = await sources.look(file.media).catch((): MediaFacts => ({ exists: false, duration: null }));
      for (const draft of file.drafts) looked.set(draft, { path: file.media.path, url: file.media.url, facts });
    }
  }));
  // In the order of the clips, not in that of the answers.
  return new Map(drafts.flatMap((draft) => { const found = looked.get(draft); return found ? [[draft, found] as const] : []; }));
};

/** Fills in what only the file tells. */
const fit = (drafts: Draft[], looked: Looked, rate: SequenceRate, problems: Set<string>): Map<Draft, SequenceClip> => {
  const clips = new Map<Draft, SequenceClip>();
  for (const draft of drafts) {
    const found = looked.get(draft);
    if (!found) continue;
    const { urls: _urls, whole: _whole, sourceEnd, duration, ...rest } = draft as Draft & { whole?: unknown };
    const { path, url, facts: { exists, duration: seconds, timecode, ...rates } } = found;
    const file = { duration: seconds, ...rates, ...(timecode && /^\d\d:\d\d:\d\d[:;]\d\d$/.test(timecode) ? { timecode } : {}) };
    if (!exists) {
      problems.add(`"${rest.name}": the file ${path ? label(path, 300) : readable(url)} is missing.`);
      continue;
    }
    if (rest.kind === 'image') {
      clips.set(draft, { ...rest, path, url, file, duration: duration ?? 0, sourceDuration: 0, mediaDuration: null });
      continue;
    }
    if (!seconds || !Number.isFinite(seconds) || seconds <= 0 || seconds > LONGEST) {
      problems.add(`"${rest.name}": the length of ${path ? label(path, 300) : readable(url)} cannot be read, only guessed.`);
      continue;
    }
    const exact = (seconds * rate.num) / rate.den;
    // A whole shot ends before the sound that outlasts its picture by a part of a frame, so that no cut shows black.
    const shown = ((rates.pictureDuration ?? seconds) * rate.num) / rate.den;
    const length = duration ?? Math.max(1, Math.floor(Math.min(exact, shown) + 1 / 3));
    // A frame that starts before the end of the file has a picture.
    const mediaDuration = Math.max(1, Math.ceil(exact - 0.01));
    let { sourceIn } = rest;
    // The last picture it shows, against the last there is.
    const over = sourceIn + Math.floor((length - 1) * rest.speed + 1e-6) + 1 - mediaDuration;
    if (duration !== null && over > 0) {
      // Rounding both ends can ask for a little more than there is: then the clip starts that earlier.
      if (over > Math.ceil(rest.speed) || sourceIn < over || sourceEnd > exact + 0.5) {
        problems.add(`"${rest.name}" uses ${secondsOf(Math.max(over, sourceEnd - exact), rate).toFixed(2)} s more than its file has. Shorten the clip.`);
        continue;
      }
      sourceIn -= over;
    }
    const sourceDuration = Math.max(1, Math.min(Math.round(length * rest.speed), mediaDuration - sourceIn));
    clips.set(draft, { ...rest, path, url, file, duration: length, sourceIn, sourceDuration, mediaDuration });
  }
  return clips;
};
/** The value that comes most often; of two, the first. */
const mostOf = <T,>(values: T[]): T | undefined => {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const seen = counts.get(JSON.stringify(value));
    if (seen) seen.count += 1; else counts.set(JSON.stringify(value), { value, count: 1 });
  }
  return [...counts.values()].reduce<{ value: T; count: number } | undefined>((most, entry) => (!most || entry.count > most.count ? entry : most), undefined)?.value;
};

const finish = (frame: Frame, rate: SequenceRate, video: SequenceTrack[], audio: SequenceTrack[], markers: SequenceMarker[], notes: string[]): Sequence => {
  const clips = [...video, ...audio].flatMap((track) => track.clips);
  if (!clips.length) throw new SequenceProblems(['There is nothing to export: no clip on an active track, or no filmed shot.']);
  return {
    name: label(frame.projectName) || 'Sequence', rate, width: size(frame.width, 1920), height: size(frame.height, 1080),
    duration: clips.reduce((most, clip) => Math.max(most, clip.start + clip.duration), 0), video, audio, markers,
    notes: [...mockNotes([...new Map(clips.filter((clip) => clip.file.mock).map((clip) => [clip.path ?? clip.url, clip.name])).values()]), ...notes],
  };
};

/** As it comes: 0, 1, 100 %, "none", "normal", or nothing but these. A size or an opacity of 0 is not. */
const isNeutral = (value: unknown, depth = 0): boolean => !value || value === 1 || value === 100 || value === 'none' || value === 'normal'
  || (typeof value === 'object' && depth < 5 && Object.entries(value).every(([key, entry]) => isNeutral(entry, depth + 1) && !(entry === 0 && /^(scale|opacity|brightness|contrast|saturat)/i.test(key))));
const hasLook = (clip: TimelineClip) => Boolean(clip.textConfig || clip.transitionOut || clip.chromaKey || removedEffectsOf(clip) || clip.kenBurns?.enabled)
  || ![clip.effect, clip.effects, clip.filters, clip.keyframes, clip.transform, clip.blendMode].every((entry) => isNeutral(entry));
/** A title is a clip of an empty picture that holds its text. */
const isTitle = (clip: TimelineClip, item?: MediaItem) => Boolean(clip.textConfig) && (!item || (item.type === 'image' && (/^text-overlay-/.test(item.id) || item.generatedBy === 'Edit Title Tool')));

/** `whole`: the clip before it was cut, not rounded, so that parts of parts do not add up their rounding. */
type Placed = Draft & { duration: number; whole: { start: number; sourceIn: number; sourceEnd: number } };
/** A part of a clip, from one frame of the sequence to another. */
const part = (clip: Placed, from: number, to: number): Placed => {
  const { whole } = clip;
  const sourceAt = (frame: number) => (clip.kind === 'image' ? 0 : whole.sourceIn + (frame - whole.start) * clip.speed);
  return { ...clip, start: from, duration: to - from, sourceIn: Math.round(sourceAt(from)), sourceEnd: Math.min(whole.sourceEnd, sourceAt(to)) };
};
/** The same name again gets a number that nobody else has. */
const uniqueIds = () => {
  const taken = new Set<string>();
  const next = new Map<string, number>();
  return (id: string) => {
    let made = id;
    for (let nth = next.get(id) ?? 2; taken.has(made); nth += 1) { made = `${id}~${nth}`; next.set(id, nth + 1); }
    taken.add(made);
    return made;
  };
};
/** On a track of pictures the clip that starts later covers the one before, which is seen again when it ends. */
const flatten = (clips: Placed[]): Placed[] => {
  const seen: Placed[] = [];
  for (const clip of clips) {
    const end = clip.start + clip.duration;
    const after: Placed[] = [];
    while (seen.length && seen[seen.length - 1].start + seen[seen.length - 1].duration > clip.start) {
      const under = seen.pop()!;
      const underEnd = under.start + under.duration;
      if (underEnd > end) after.push(under.start >= end ? under : part(under, end, underEnd));
      if (under.start < clip.start) { seen.push(part(under, under.start, clip.start)); break; }
    }
    seen.push(clip);
    while (after.length) seen.push(after.pop()!);
  }
  return seen;
};
/** Sounds that overlap are all heard, so they go to tracks of their own. */
const spread = (clips: Placed[]): Placed[][] => {
  const lines: Placed[][] = [];
  for (const clip of clips) {
    const free = lines.find((line) => line[line.length - 1].start + line[line.length - 1].duration <= clip.start);
    if (free) free.push(clip); else lines.push([clip]);
  }
  return lines;
};

/** The active clips of the active tracks. Muted ones, and those next to a solo one, are not exported, as in the film itself. */
export const sequenceFromTimeline = async (input: TimelineSequenceInput, sources: SequenceSources): Promise<Sequence> => {
  const rate = sequenceRate(input.fps);
  if (input.timelineClips.length > MOST_CLIPS || input.timelineTracks.length > MOST_CLIPS) throw new SequenceProblems([`The timeline has more than ${MOST_CLIPS} clips or tracks.`]);
  const media = new Map(input.mediaItems.map((item) => [item.id, item]));
  const tracks = new Map(input.timelineTracks.map((track) => [track.id, { track, clips: [] as Placed[] }]));
  const solo = { video: input.timelineTracks.some((track) => track.type === 'video' && track.isSolo), audio: input.timelineTracks.some((track) => track.type === 'audio' && track.isSolo) };
  const count = { text: 0, look: 0, ramp: 0, nowhere: 0, held: 0 };
  const problems = new Set<string>();
  const starts = new Map<Placed, number>();
  const inFrames = (seconds: number) => (seconds * rate.num) / rate.den;
  for (const clip of input.timelineClips) {
    if (!clip || clip.disabled === true) continue;
    const item = media.get(clip.mediaId);
    const place = tracks.get(clip.trackId);
    if (!place) { count.nowhere += 1; continue; }
    if (place.track.isMuted || (solo[item?.type === 'audio' || (!item && place.track.type === 'audio') ? 'audio' : 'video'] && !place.track.isSolo)) continue;
    if (isTitle(clip, item)) { count.text += 1; continue; }
    const from = Number(clip.start);
    const to = Number(clip.end);
    if (!item) { problems.add(`A clip at ${from.toFixed(2)} s has lost its media.`); continue; }
    const name = label(item.name) || label(clip.id) || 'Clip';
    const sourceIn = item.type === 'image' ? 0 : Math.max(0, Number(clip.sourceIn) || 0);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to > LONGEST || from < -LONGEST || sourceIn > LONGEST) { problems.add(`"${name}" has a place on the timeline that makes no sense.`); continue; }
    const start = Math.max(0, framesOf(from, rate));
    const duration = framesOf(to, rate) - start;
    if (duration <= 0) continue; // shorter than a frame
    if (hasLook(clip)) count.look += 1;
    let speed = Math.min(100, Math.max(0.05, Number(clip.speed) || 1));
    if (item.type === 'image') speed = 1;
    else if (hasSpeedRamp(clip)) {
      count.ramp += 1;
      const used = clipSourceTimeAt({ ...clip, sourceIn }, to) - sourceIn;
      if (used > 0 && to > from) speed = Math.min(100, Math.max(0.05, used / (to - from)));
    } else if (clip.sourceOut !== undefined && sourceIn + (to - from) * speed > Number(clip.sourceOut) + secondsOf(1, rate)) count.held += 1;
    // What is before the start of the sequence is not shown.
    const skipped = from < 0 ? -from * speed : 0;
    const firstFrame = item.type === 'image' ? 0 : inFrames(sourceIn + skipped);
    const sourceEnd = inFrames(sourceIn + (to - from) * speed);
    const muted = hasSpeedRamp(clip) && clip.speedRamp.audio !== 'pitch';
    const placed: Placed = {
      id: label(clip.id) || `clip-${place.clips.length + 1}`, name, mediaId: label(item.id), kind: item.type,
      // Outside the project, the original comes before the copy made to play it.
      urls: [item.url, item.sourceUrl, item.originUrl].some((url) => typeof url === 'string' && sources.projectPath(asFileUrl(url)) !== null) ? [item.url, item.sourceUrl, item.originUrl] : [item.sourceUrl, item.originUrl, item.url],
      start, duration, sourceIn: Math.round(firstFrame), sourceEnd, whole: { start, sourceIn: firstFrame, sourceEnd },
      volume: muted ? 0 : Number.isFinite(clip.volume) ? Math.min(10, Math.max(0, clip.volume!)) : 1, speed,
      ...(Number.isFinite(item.fromShot) ? { shot: item.fromShot } : {}),
    };
    starts.set(placed, from);
    place.clips.push(placed);
  }
  const video: Array<{ track: TimelineTrack; clips: Placed[] }> = [];
  const audio: typeof video = [];
  for (const { track, clips } of tracks.values()) {
    // By the time they start, not by its frame: of two in the same frame, the later one is on top.
    clips.sort((a, b) => starts.get(a)! - starts.get(b)! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const sounds = clips.filter((clip) => track.type === 'audio' || clip.kind === 'audio');
    const pictures = flatten(clips.filter((clip) => !sounds.includes(clip)));
    if (pictures.length) video.push({ track, clips: pictures });
    for (const line of spread(sounds.filter((clip) => clip.kind !== 'image'))) audio.push({ track, clips: line });
  }
  const placed = [...video, ...audio].flatMap(({ clips }) => clips);
  const resolved = fit(placed, await lookAtFiles(placed, sources, problems), rate, problems);
  if (problems.size) throw new SequenceProblems([...problems]);
  const clipId = uniqueIds();
  const trackId = uniqueIds();
  const build = (lines: typeof video, letter: string): SequenceTrack[] => {
    const lineOf = new Map<TimelineTrack, number>();
    return lines.map(({ track, clips }, index) => {
      const nth = (lineOf.get(track) ?? 0) + 1;
      lineOf.set(track, nth);
      const named = label(track.name);
      return {
        id: trackId(label(track.id) || letter), name: named ? `${named}${nth > 1 ? ` (${nth})` : ''}` : `${letter}${index + 1}`,
        clips: clips.map((clip) => { const made = resolved.get(clip)!; return { ...made, id: clipId(made.id) }; }),
      };
    });
  };
  const clipsText = (n: number) => `${n} clip${n === 1 ? '' : 's'}`;
  const sequence = finish(input, rate, build(video, 'V'), build(audio, 'A'), [], [
    ...(count.look ? [`${clipsText(count.look)} with effects, colour, text, keyframes or transitions: only the cut is exported.`] : []),
    ...(count.ramp ? [`${clipsText(count.ramp)} with a speed ramp: exported at its average speed.`] : []),
    ...(count.held ? [`${clipsText(count.held)} longer than the part chosen of its file: it goes on instead of holding the last picture.`] : []),
    ...(count.text ? [`${count.text} title${count.text === 1 ? '' : 's'} left out.`] : []),
    ...(count.nowhere ? [`${clipsText(count.nowhere)} on no track left out.`] : []),
  ]);
  const markers = (input.markers ?? []).slice(0, MOST_CLIPS).filter((marker) => marker && marker.time >= 0 && marker.time <= LONGEST)
    .map(({ time, name, duration, comment, color }): SequenceMarker => {
      const frames = duration! > 0 && duration! <= LONGEST ? framesOf(duration!, rate) : 0;
      return { frame: framesOf(time, rate), name: label(name) || 'Marker', ...(frames ? { duration: frames } : {}), ...(label(comment, 1000) ? { comment: label(comment, 1000) } : {}), ...(label(color) ? { color: label(color) } : {}) };
    }).sort((a, b) => a.frame - b.frame);
  sequence.markers = markers.filter(({ frame }) => frame < sequence.duration);
  const late = markers.length - sequence.markers.length;
  if (late) sequence.notes.push(`${late} marker${late === 1 ? '' : 's'} after the last clip left out.`);
  return sequence;
};

/** The shown take of each filmed shot, one after another, as long as its file. A marker where each scene starts. */
export const sequenceFromShots = async (input: ShotSequenceInput, sources: SequenceSources): Promise<Sequence> => {
  const filmed = input.shots.filter((shot) => shot?.videoUrl && !shot.isFilming);
  if (filmed.length > MOST_CLIPS) throw new SequenceProblems([`There are more than ${MOST_CLIPS} shots.`]);
  const drafts = filmed.map((shot): Draft => ({
    id: `shot-${label(shot.shot)}`, name: label(`Shot ${input.labelOf?.(shot) ?? shot.shot}: ${shot.description || shot.prompt || 'Video'}`), mediaId: `shot-${label(shot.shot)}`,
    kind: 'video', urls: [shot.videoUrl], start: 0, duration: null, sourceIn: 0, sourceEnd: 0, volume: 1, speed: 1, ...(Number.isFinite(shot.shot) ? { shot: shot.shot } : {}),
  }));
  const problems = new Set<string>();
  const looked = await lookAtFiles(drafts, sources, problems);
  const files = [...looked.values()].map(({ facts }) => facts);
  const rates = files.flatMap(({ fps }) => { try { return [sequenceRate(fps!)]; } catch { return []; } });
  const rate = input.fps ? sequenceRate(input.fps) : mostOf(rates) ?? sequenceRate(30);
  const picture = mostOf(files.flatMap(({ width, height }) => (width && height ? [{ width, height }] : [])));
  const resolved = fit(drafts, looked, rate, problems);
  if (problems.size) throw new SequenceProblems([...problems]);
  let start = 0;
  const clips: SequenceClip[] = [];
  const markers: SequenceMarker[] = [];
  drafts.forEach((draft, index) => {
    const clip = { ...resolved.get(draft)!, start };
    const scene = filmed[index].sceneNumber;
    if (scene != null && scene !== filmed[index - 1]?.sceneNumber) markers.push({ frame: start, name: `Scene ${label(scene)}` });
    clips.push(clip);
    start += clip.duration;
  });
  const missing = input.shots.length - filmed.length;
  const frame = { projectName: input.projectName, fps: 0, width: input.width ?? picture?.width ?? 1920, height: input.height ?? picture?.height ?? 1080 };
  return finish(frame, rate, [{ id: 'video-1', name: 'V1', clips }], [], markers, missing ? [`${missing} shot${missing === 1 ? '' : 's'} without a take left out.`] : []);
};
