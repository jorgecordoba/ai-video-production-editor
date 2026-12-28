/**
 * Animation model behind the Effect Controls panel: one "track" per
 * animatable value of a timeline clip — Motion/Opacity/Volume (stored in
 * `clip.keyframes`). All functions are pure and return a new clip.
 *
 * Track keys: `clip:<property>`.
 * Times are clip-local seconds from the clip's source-in (timeline offset ×
 * speed) — the clock PreviewPlayer uses for `keyframeTime`.
 */
import type { Keyframe, TimelineClip } from '../types';
import {
  findKeyframeAt,
  interpolateKeyframes,
  KEYFRAME_TIME_TOLERANCE,
  sortKeyframes,
  upsertKeyframe,
  type KeyframeEasing,
} from './keyframes.ts';
import { clipLocalSourceTime, clipTimelineTimeAtLocal } from './speedRamp.ts';

export type ClipAnimProperty = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';

export const CLIP_ANIM_DEFAULTS: Record<ClipAnimProperty, number> = { x: 50, y: 50, scale: 1, rotation: 0, opacity: 1, volume: 1 };

export type KeyPoint = { id: string; time: number; value: number; easing: KeyframeEasing };

export type KeySelection = Array<{ key: string; id: string }>;

export type ParsedTrackKey = { kind: 'clip'; property: ClipAnimProperty };

export const clipTrackKey = (property: ClipAnimProperty) => `clip:${property}`;

export function parseTrackKey(key: string): ParsedTrackKey | null {
  if (key.startsWith('clip:')) {
    const property = key.slice(5) as ClipAnimProperty;
    return Object.hasOwn(CLIP_ANIM_DEFAULTS, property) ? { kind: 'clip', property } : null;
  }
  return null;
}

let idCounter = 0;
export const newKeyframeId = () => {
  idCounter += 1;
  return `kf-${Date.now().toString(36)}-${idCounter}`;
};

/** Clip-local keyframe time at a timeline position. */
export const clipLocalTime = (clip: TimelineClip, playhead: number) => clipLocalSourceTime(clip, playhead);
/** Length of the clip on the keyframe clock. */
export const clipLocalDuration = (clip: TimelineClip) => Math.max(0, clipLocalSourceTime(clip, clip.end));
/** Timeline position of a clip-local time. */
export const timelineTimeOf = (clip: TimelineClip, localTime: number) => clipTimelineTimeAtLocal(clip, localTime);

const asEasing = (value: string | undefined): KeyframeEasing =>
  value === 'ease-in' || value === 'ease-out' || value === 'ease-in-out' || value === 'hold' ? value : 'linear';

export function getTrackPoints(clip: TimelineClip, key: string): KeyPoint[] {
  const parsed = parseTrackKey(key);
  if (!parsed) return [];
  return sortKeyframes(
    (clip.keyframes ?? [])
      .filter((frame) => frame.property === parsed.property)
      .map((frame) => ({ id: frame.id, time: frame.time, value: frame.value, easing: asEasing(frame.easing) })),
  );
}

export function setTrackPoints(clip: TimelineClip, key: string, points: KeyPoint[]): TimelineClip {
  const parsed = parseTrackKey(key);
  if (!parsed) return clip;
  const others = (clip.keyframes ?? []).filter((frame) => frame.property !== parsed.property);
  const own: Keyframe[] = sortKeyframes(points).map((point) => ({ id: point.id, time: point.time, value: point.value, easing: point.easing, property: parsed.property }));
  return { ...clip, keyframes: [...others, ...own] };
}

export function getStaticValue(clip: TimelineClip, key: string): number {
  const parsed = parseTrackKey(key);
  if (!parsed) return 0;
  const transform = clip.transform;
  switch (parsed.property) {
    case 'x': return transform?.position.x ?? CLIP_ANIM_DEFAULTS.x;
    case 'y': return transform?.position.y ?? CLIP_ANIM_DEFAULTS.y;
    case 'scale': return transform?.scale ?? CLIP_ANIM_DEFAULTS.scale;
    case 'rotation': return transform?.rotation ?? CLIP_ANIM_DEFAULTS.rotation;
    case 'opacity': return transform?.opacity ?? CLIP_ANIM_DEFAULTS.opacity;
    case 'volume': return clip.volume ?? CLIP_ANIM_DEFAULTS.volume;
    default: return 0;
  }
}

export function setStaticValue(clip: TimelineClip, key: string, value: number): TimelineClip {
  const parsed = parseTrackKey(key);
  if (!parsed) return clip;
  if (parsed.property === 'volume') return { ...clip, volume: value };
  const base = clip.transform ?? { scale: 1, opacity: 1, position: { x: 50, y: 50 } };
  const transform = { ...base, position: { ...base.position } };
  if (parsed.property === 'x') transform.position.x = value;
  else if (parsed.property === 'y') transform.position.y = value;
  else if (parsed.property === 'scale') transform.scale = value;
  else if (parsed.property === 'rotation') transform.rotation = value;
  else if (parsed.property === 'opacity') transform.opacity = value;
  return { ...clip, transform };
}

export const isAnimated = (clip: TimelineClip, key: string) => getTrackPoints(clip, key).length > 0;

export function valueAtTime(clip: TimelineClip, key: string, time: number): number {
  return interpolateKeyframes(getTrackPoints(clip, key), time, getStaticValue(clip, key));
}

/** Value edit: updates/creates the keyframe at `time` while animated, otherwise the constant value. */
export function setValueAtTime(clip: TimelineClip, key: string, time: number, value: number): TimelineClip {
  const points = getTrackPoints(clip, key);
  if (points.length === 0) return setStaticValue(clip, key, value);
  return setTrackPoints(clip, key, upsertKeyframe(points, time, value, (t, v) => ({ id: newKeyframeId(), time: t, value: v, easing: 'linear' })));
}

/**
 * Stopwatch: `enable` creates the first keyframe at `time` with the current
 * value; disabling removes every keyframe and keeps the value at `time` as the
 * new constant (like an NLE stopwatch).
 */
export function setAnimationEnabled(clip: TimelineClip, key: string, time: number, enable: boolean): TimelineClip {
  if (enable) {
    if (isAnimated(clip, key)) return clip;
    return setTrackPoints(clip, key, [{ id: newKeyframeId(), time: Math.max(0, time), value: getStaticValue(clip, key), easing: 'linear' }]);
  }
  const current = valueAtTime(clip, key, time);
  return setStaticValue(setTrackPoints(clip, key, []), key, current);
}

/** Navigator "◆": removes the keyframe at `time`, or adds one with the current value. */
export function toggleKeyframeAtTime(clip: TimelineClip, key: string, time: number): TimelineClip {
  const points = getTrackPoints(clip, key);
  const index = findKeyframeAt(points, time, KEYFRAME_TIME_TOLERANCE);
  if (index >= 0) {
    const value = valueAtTime(clip, key, time);
    const rest = points.filter((_, i) => i !== index);
    const next = setTrackPoints(clip, key, rest);
    // Removing the last keyframe leaves the property constant at that value.
    return rest.length === 0 ? setStaticValue(next, key, value) : next;
  }
  const value = valueAtTime(clip, key, time);
  return setTrackPoints(clip, key, [...points, { id: newKeyframeId(), time: Math.max(0, time), value, easing: 'linear' }]);
}

const groupSelection = (selection: KeySelection) => {
  const map = new Map<string, Set<string>>();
  selection.forEach(({ key, id }) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(id);
  });
  return map;
};

/** Moves the selected keyframes by `delta` seconds; the whole selection is clamped to [0, duration]. */
export function moveKeyframes(clip: TimelineClip, selection: KeySelection, delta: number, duration = clipLocalDuration(clip)): TimelineClip {
  const groups = groupSelection(selection);
  let lo = Infinity;
  let hi = -Infinity;
  groups.forEach((ids, key) => getTrackPoints(clip, key).forEach((point) => {
    if (!ids.has(point.id)) return;
    lo = Math.min(lo, point.time);
    hi = Math.max(hi, point.time);
  }));
  if (!Number.isFinite(lo)) return clip;
  const clamped = Math.max(-lo, Math.min(Math.max(0, duration) - hi, delta));
  if (clamped === 0) return clip;
  let next = clip;
  groups.forEach((ids, key) => {
    const points = getTrackPoints(next, key).map((point) => (ids.has(point.id) ? { ...point, time: point.time + clamped } : point));
    next = setTrackPoints(next, key, points);
  });
  return next;
}

export function deleteKeyframes(clip: TimelineClip, selection: KeySelection, time = 0): TimelineClip {
  let next = clip;
  groupSelection(selection).forEach((ids, key) => {
    const points = getTrackPoints(next, key);
    const rest = points.filter((point) => !ids.has(point.id));
    if (rest.length === points.length) return;
    const value = valueAtTime(next, key, time);
    next = setTrackPoints(next, key, rest);
    if (rest.length === 0) next = setStaticValue(next, key, value);
  });
  return next;
}

export function setKeyframeEasing(clip: TimelineClip, selection: KeySelection, easing: KeyframeEasing): TimelineClip {
  let next = clip;
  groupSelection(selection).forEach((ids, key) => {
    next = setTrackPoints(next, key, getTrackPoints(next, key).map((point) => (ids.has(point.id) ? { ...point, easing } : point)));
  });
  return next;
}

/** Every animated track of a clip. */
export function listAnimatedTracks(clip: TimelineClip): string[] {
  return (Object.keys(CLIP_ANIM_DEFAULTS) as ClipAnimProperty[]).map(clipTrackKey).filter((key) => isAnimated(clip, key));
}

/** Clip-level features the HQ FFmpeg export does not reproduce yet (shown as export hints). */
export function clipExportWarnings(clip: TimelineClip): string[] {
  const warnings: string[] = [];
  const keyframes = clip.keyframes ?? [];
  if (Math.abs(clip.transform?.rotation ?? 0) > 1e-6 || keyframes.some((frame) => frame.property === 'rotation')) {
    warnings.push('Rotation is not yet applied in HQ export (preview only).');
  }
  if (keyframes.some((frame) => frame.easing === 'hold' && frame.property !== 'effectIntensity')) {
    warnings.push('Hold keyframes are interpolated linearly in HQ export.');
  }
  return warnings;
}
