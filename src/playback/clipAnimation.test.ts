import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clipLocalDuration,
  clipLocalTime,
  clipTrackKey,
  deleteKeyframes,
  getTrackPoints,
  listAnimatedTracks,
  moveKeyframes,
  parseTrackKey,
  setAnimationEnabled,
  setKeyframeEasing,
  setValueAtTime,
  toggleKeyframeAtTime,
  valueAtTime,
} from './clipAnimation.ts';
import type { TimelineClip } from '../types';

const makeClip = (overrides: Partial<TimelineClip> = {}): TimelineClip => ({
  id: 'c1',
  mediaId: 'm1',
  trackId: 't1',
  start: 10,
  end: 14,
  duration: 4,
  speed: 1,
  effect: null,
  ...overrides,
});

test('clip-local time and duration follow speed', () => {
  const clip = makeClip({ speed: 2 });
  assert.equal(clipLocalTime(clip, 11), 2);
  assert.equal(clipLocalDuration(clip), 8);
});

test('track keys round-trip', () => {
  assert.deepEqual(parseTrackKey(clipTrackKey('rotation')), { kind: 'clip', property: 'rotation' });
  assert.equal(parseTrackKey('fx:a:mix'), null); // of the removed GPU effects (#104)
  assert.equal(parseTrackKey('clip:constructor'), null);
  assert.equal(parseTrackKey('clip:nope'), null);
});

test('stopwatch on/off, value edits and navigator toggle on clip properties', () => {
  const key = clipTrackKey('scale');
  let clip = makeClip({ transform: { scale: 1.2, opacity: 1, position: { x: 50, y: 50 } } });
  clip = setAnimationEnabled(clip, key, 0, true);
  assert.deepEqual(getTrackPoints(clip, key).map((p) => [p.time, p.value]), [[0, 1.2]]);
  clip = setValueAtTime(clip, key, 2, 2);
  assert.equal(getTrackPoints(clip, key).length, 2);
  assert.ok(Math.abs(valueAtTime(clip, key, 1) - 1.6) < 1e-9);
  clip = setValueAtTime(clip, key, 2.005, 1.8); // within tolerance → update
  assert.equal(getTrackPoints(clip, key).length, 2);
  clip = toggleKeyframeAtTime(clip, key, 1); // add with interpolated value
  assert.equal(getTrackPoints(clip, key).length, 3);
  clip = toggleKeyframeAtTime(clip, key, 1); // remove again
  assert.equal(getTrackPoints(clip, key).length, 2);
  // Other keyframe kinds stay untouched.
  clip = { ...clip, keyframes: [...(clip.keyframes ?? []), { id: 'blur', time: 0, value: 4, property: 'textBlur', easing: 'linear' }] };
  clip = setAnimationEnabled(clip, key, 2, false);
  assert.equal(getTrackPoints(clip, key).length, 0);
  assert.equal(clip.transform?.scale, 1.8);
  assert.deepEqual(clip.keyframes?.map((k) => k.id), ['blur']);
});

test('rotation and volume are animatable clip tracks', () => {
  let clip = makeClip();
  clip = setValueAtTime(clip, clipTrackKey('rotation'), 0, 15);
  assert.equal(clip.transform?.rotation, 15);
  clip = setAnimationEnabled(clip, clipTrackKey('rotation'), 0, true);
  clip = setValueAtTime(clip, clipTrackKey('rotation'), 4, 90);
  assert.ok(Math.abs(valueAtTime(clip, clipTrackKey('rotation'), 2) - 52.5) < 1e-9);
  clip = setAnimationEnabled(clip, clipTrackKey('volume'), 1, true);
  assert.deepEqual(listAnimatedTracks(clip), [clipTrackKey('rotation'), clipTrackKey('volume')]);
});

test('move with clamp, easing and delete', () => {
  const key = clipTrackKey('x');
  const other = clipTrackKey('volume');
  let clip = setValueAtTime(setAnimationEnabled(makeClip(), key, 1, true), key, 3, 10);
  clip = setAnimationEnabled(clip, other, 0, true);
  const points = getTrackPoints(clip, key);
  // Everything by +5: clamped so that the last one stays inside the clip (4 s).
  const selection = [...points.map((p) => ({ key, id: p.id })), { key: other, id: getTrackPoints(clip, other)[0].id }];
  clip = moveKeyframes(clip, selection, 5);
  assert.deepEqual(getTrackPoints(clip, key).map((p) => p.time), [2, 4]);
  assert.deepEqual(getTrackPoints(clip, other).map((p) => p.time), [1]);
  clip = setKeyframeEasing(clip, [{ key, id: points[0].id }], 'hold');
  assert.equal(valueAtTime(clip, key, 3.9), 50);
  clip = deleteKeyframes(clip, selection, 0);
  assert.deepEqual(listAnimatedTracks(clip), []);
});

test('the effects of the removed GPU engine stay on a clip that is edited (#104)', () => {
  const fxStack = [{ id: 'fx1', effectId: 'gone', params: { a: 1 }, keyframes: { a: [{ time: 0, value: 1 }] } }];
  const clip = setValueAtTime(makeClip({ fxStack }), clipTrackKey('x'), 0, 10);
  assert.equal(clip.fxStack, fxStack);
  assert.deepEqual(listAnimatedTracks(clip), []);
});
