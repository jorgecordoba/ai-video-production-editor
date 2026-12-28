import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaItem, TimelineClip } from '../types';
import { activeTracks, basicClip, hasPlainFraming, hasRemovedLook, removedFromClips, removedNotice, sourceTimeAt, stillTimeOf } from './basicClip.ts';

const clip = (extra: Record<string, unknown> = {}) => ({ id: 'c', mediaId: 'm', trackId: 'v', start: 1, end: 3, duration: 2, speed: 1, sourceIn: 4, sourceOut: 6, effect: null, ...extra }) as unknown as TimelineClip;

test('an old clip keeps its cut, its speed, its volume and its framing, and nothing else', () => {
  const old = clip({
    speed: 0.5, sourceOut: 5, volume: 0.4, transform: { scale: 2, opacity: 0, position: { x: 10, y: 90 }, rotation: 45 },
    effects: [{ id: 'e', effect: 'Noir High Contrast', intensity: 80 }], filters: { brightness: 140 }, fxStack: [{ id: 'n' }], transitionOut: { type: 'Cross Fade', duration: 1 },
    keyframes: [{ id: 'k', time: 0, value: 0, property: 'opacity', easing: 'linear' }], kenBurns: { enabled: true }, chromaKey: { color: '#0f0', tolerance: 1 }, blendMode: 'screen',
  });
  assert.deepEqual(basicClip(old), { id: 'c', mediaId: 'm', trackId: 'v', start: 1, end: 3, speed: 0.5, sourceIn: 4, sourceOut: 5, volume: 0.4, scale: 2, opacity: 0, x: 10, y: 90 });
  assert.equal(hasRemovedLook(old), true);
  assert.equal(hasRemovedLook(clip({ effects: [], filters: { brightness: 100, grain: 0, lut: 'none' }, blendMode: 'normal', transform: { scale: 2, opacity: 1, position: { x: 50, y: 50 } } })), false);
});

test('a speed ramp plays at its average speed, silent unless its sound was asked for', () => {
  const ramp = (audio: string) => clip({ speed: 1.5, speedRamp: { points: [{ source: 4, speed: 1 }], audio } });
  assert.equal(basicClip(ramp('mute'))!.volume, 0);
  assert.equal(basicClip(ramp('pitch'))!.volume, 1);
  assert.equal(basicClip(ramp('pitch'))!.speed, 1.5);
  assert.equal(basicClip(clip({ speedRamp: 'broken' }))!.volume, 1);
});

test('titles, disabled clips and clips without a length are not shown', () => {
  const empty = { id: 'text-overlay-1', type: 'image' } as MediaItem;
  const picture = { id: 'm', type: 'video' } as MediaItem;
  assert.equal(basicClip(clip({ textConfig: { content: 'Hi' } }), empty), null);
  assert.ok(basicClip(clip({ textConfig: { content: 'Hi' } }), picture), 'a video with a text on it stays');
  assert.equal(basicClip(clip({ disabled: true })), null);
  assert.equal(basicClip(clip({ end: 1 })), null);
  assert.equal(basicClip(clip({ end: NaN })), null);
});

test('values that make no sense do not reach the picture', () => {
  const made = basicClip(clip({ speed: -3, volume: 'x', sourceIn: -2, sourceOut: undefined, transform: { scale: NaN, opacity: 4, position: null } }))!;
  assert.deepEqual([made.speed, made.volume, made.sourceIn, made.sourceOut, made.scale, made.opacity, made.x], [0.05, 1, 0, 2, 1, 1, 50]);
});

test('the time in the file follows the speed and stops at the end of the piece', () => {
  const slow = basicClip(clip({ speed: 0.5, sourceOut: 4.8 }))!;
  assert.equal(sourceTimeAt(slow, 0), 4);
  assert.equal(sourceTimeAt(slow, 2), 4.5);
  assert.equal(sourceTimeAt(slow, 3), 4.8);
});

test('a still is asked a millisecond inside its picture, never past the piece or the file (#125)', () => {
  assert.equal(stillTimeOf(1), 1.001);
  assert.equal(stillTimeOf(1, 1), 1);
  assert.equal(stillTimeOf(1, 5, 1), 0.9999);
});

test('muted tracks and those next to a solo one are off; sounds have their own solo', () => {
  const on = activeTracks([{ id: 'v1', type: 'video' }, { id: 'v2', type: 'video', isSolo: true }, { id: 'a1', type: 'audio', isMuted: true }, { id: 'a2', type: 'audio' }]);
  assert.deepEqual([on('v1', 'video'), on('v2', 'image'), on('v1', 'audio'), on('a1', 'audio'), on('a2', 'audio'), on('gone', 'video')], [false, true, true, false, true, false]);
});

test('the notice says what is not shown, and nothing for plain clips', () => {
  const items = [{ id: 'text-overlay-1', type: 'image' }, { id: 'm', type: 'video' }] as MediaItem[];
  const count = removedFromClips([clip({ effect: 'Sepia' }), clip({ speedRamp: { points: [{}] } }), clip({ mediaId: 'text-overlay-1', textConfig: {} }), clip({ effect: 'Sepia', disabled: true })], items);
  assert.deepEqual(count, { titles: 1, looks: 1, ramps: 1 });
  assert.equal(removedNotice(count), '1 clip has effects, colour, text, keyframes or transitions, which are no longer shown; 1 plays at the average speed of its speed ramp; 1 title is left out');
  assert.equal(removedNotice(removedFromClips([clip()], items)), '');
  assert.equal(hasPlainFraming(clip({ transform: { scale: 1, opacity: 1, position: { x: 50, y: 50 } } })), true);
  assert.equal(hasPlainFraming(clip({ transform: { scale: 1, opacity: 0, position: { x: 50, y: 50 } } })), false);
});
