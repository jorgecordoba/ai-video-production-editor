import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { basicClip } from '../playback/basicClip.ts';
import { addClip, canAddTrack, clipAt, duplicateClip, editPoints, itemsById, moveClip, removeClip, clipToSplit, setClipVolume, SHORTEST_CLIP, snapTo, splitClip, tidyClip, trackFor, trackLabel, trimClip, trimToSource, waveOfClip } from './basicTimeline.ts';

const media = [{ id: 'film', type: 'video', duration: 10 }, { id: 'still', type: 'image', duration: 5 }] as MediaItem[];
const items = itemsById(media);
/** A clip of `film` that starts 2 s inside it. */
const clip = (id: string, start: number, end: number, extra: Record<string, unknown> = {}) => ({ id, mediaId: 'film', trackId: 'v1', start, end, duration: end - start, speed: 1, sourceIn: 2, sourceOut: 2 + end - start, effect: null, ...extra }) as unknown as TimelineClip;
const places = (clips: TimelineClip[]) => clips.map(({ id, start, end }) => [id, start, end]);
const source = (clips: TimelineClip[], id: string) => { const found = clips.find((entry) => entry.id === id)!; return [found.sourceIn, found.sourceOut, found.duration]; };

test('a file goes to the end of its track, or where it is dropped: the later clips make room', () => {
  const clips = [clip('a', 0, 3), clip('b', 4, 6)];
  assert.deepEqual(places(addClip(clips, media[0], 'v1', 'new')).at(-1), ['new', 6, 16]);
  assert.deepEqual(places(addClip(clips, media[0], 'v1', 'new', { start: 3, sourceIn: 1, sourceOut: 3 })), [['a', 0, 3], ['b', 5, 7], ['new', 3, 5]]);
  assert.deepEqual(places(addClip(clips, media[0], 'v1', 'new', { start: 1, sourceOut: 1 })), [['a', 1, 4], ['b', 4, 6], ['new', 0, 1]], 'on the first half of a clip: before it');
  assert.deepEqual(places(addClip(clips, media[0], 'v1', 'new', { start: 2, sourceOut: 1 })), [['a', 0, 3], ['b', 4, 6], ['new', 3, 4]], 'on the second half: after it');
  assert.deepEqual(source(addClip([], media[0], 'v1', 'x', { sourceIn: 99, sourceOut: -1 }), 'x').map((value) => Math.round(value! * 100) / 100), [9.96, 10, 0.04]);
  assert.deepEqual(places(addClip([], media[1], 'v1', 'p', { sourceIn: 0, sourceOut: 12 })), [['p', 0, 12]], 'a picture is shown for as long as asked');
  assert.deepEqual(source(addClip([], { ...media[0], duration: undefined }, 'v1', 'x', { sourceIn: 8, sourceOut: 12 }), 'x'), [8, 12, 4], 'nobody measured the file');
  assert.equal(source(addClip([], { ...media[0], duration: 0.03 }, 'v1', 'x'), 'x')[0], 0);
});

test('the waveform of a clip is the part it plays, and only a list of numbers is one (#176)', () => {
  const sound = { id: 'hasOwnProperty', type: 'audio', duration: 10 } as MediaItem;
  const wave = Array.from({ length: 100 }, (_, index) => index / 100);
  assert.deepEqual(waveOfClip(wave, clip('a', 0, 3), sound), wave.slice(20, 50));
  // The cache is a plain record: an item with that id finds a function of every record there.
  const cache: Record<string, number[]> = {};
  for (const odd of [cache[sound.id], 'xxxxxxxx', { length: 5 }, 7, null, undefined, [], wave.map(() => 'x'), wave.map(() => ({ toString: 1, valueOf: 1 })), wave.map(() => null)]) assert.equal(waveOfClip(odd, clip('a', 0, 3), sound), null);
  assert.equal(waveOfClip(wave, clip('a', 0, 3), { ...sound, duration: undefined }), null);
});

test('moving keeps the length and never overlaps, on its track and on another', () => {
  const clips = [clip('a', 0, 3), clip('b', 3, 5), clip('c', 0, 4, { trackId: 'v2' })];
  assert.deepEqual(places(moveClip(clips, 'a', 5)), [['a', 5, 8], ['b', 3, 5], ['c', 0, 4]]);
  assert.deepEqual(places(moveClip(clips, 'a', 1)), [['a', 1, 4], ['b', 4, 6], ['c', 0, 4]]);
  assert.deepEqual(places(moveClip(clips, 'b', -2, 'v2')), [['a', 0, 3], ['b', 0, 2], ['c', 2, 6]]);
  assert.equal(moveClip(clips, 'gone', 1), clips);
});

test('an edge moves as far as the file and the neighbour allow, and the pictures stay in place', () => {
  const clips = [clip('a', 0, 3), clip('b', 5, 8)];
  const later = trimClip(clips, 'b', 'start', 6, items);
  assert.deepEqual(places(later)[1], ['b', 6, 8]);
  assert.deepEqual(source(later, 'b'), [3, 5, 2]);
  assert.deepEqual(places(trimClip(clips, 'b', 'start', 0, items))[1], ['b', 3, 8], 'two seconds of the file come before it');
  assert.deepEqual(places(trimClip([clip('a', 0, 4), clips[1]], 'b', 'start', 0, items))[1], ['b', 4, 8], 'the neighbour');
  assert.deepEqual(places(trimClip(clips, 'a', 'end', 99, items))[0], ['a', 0, 5], 'the neighbour');
  assert.deepEqual(places(trimClip(clips, 'b', 'end', 99, items))[1], ['b', 5, 13], 'the end of the file');
  assert.deepEqual(places(trimClip(clips, 'b', 'end', 0, items))[1], ['b', 5, 5 + SHORTEST_CLIP]);
  const slow = trimClip([clip('s', 0, 4, { speed: 0.5, sourceOut: 4 })], 's', 'end', 2, items);
  assert.deepEqual(source(slow, 's'), [2, 3, 1]);
  assert.deepEqual(places(trimClip([clip('p', 1, 2, { mediaId: 'still', sourceIn: 0, sourceOut: 1 })], 'p', 'end', 30, items)), [['p', 1, 30]], 'a picture lasts as long as wanted');
});

test('a cut gives two clips that go on where the other stops, with everything they had', () => {
  const old = clip('a', 1, 5, { speed: 0.5, sourceOut: 4, fxStack: [{ id: 'n' }], unknownField: 7, transform: { scale: 2 } });
  const [first, second, other] = splitClip([old, clip('b', 5, 6)], 'a', 2, 'new', items)! as Array<TimelineClip & { unknownField?: number }>;
  assert.deepEqual([first.start, first.end, first.sourceIn, first.sourceOut], [1, 2, 2, 2.5]);
  assert.deepEqual([second.id, second.start, second.end, second.sourceIn, second.sourceOut], ['new', 2, 5, 2.5, 4]);
  assert.deepEqual([second.unknownField, second.fxStack, second.transform], [7, [{ id: 'n' }], { scale: 2 }]);
  assert.equal(other.id, 'b');
  assert.equal(splitClip([old], 'a', 1, 'new', items), null, 'not at its edge');
  assert.equal(splitClip([old], 'a', 9, 'new', items), null);
  const [, held] = splitClip([clip('h', 0, 6, { sourceOut: 3 })], 'h', 4, 'new', items)!;
  assert.ok(held.sourceIn! < held.sourceOut! && held.sourceIn! > 2.99, 'a held picture goes on');
  assert.deepEqual(source(splitClip([clip('h', 0, 6, { sourceOut: 3 })], 'h', 4, 'new', items)!, 'h'), [2, 3, 1], 'and the first piece shows no more of the file');
  assert.equal(splitClip([clip('f', 0, 2)], 'f', 1 / 24, 'new', items)!.length, 2, 'a single frame');
});

test('a last picture that is held stays held when an edge moves, and ends where it is typed', () => {
  const held = [clip('h', 0, 6, { sourceIn: 0, sourceOut: 2 })];
  assert.deepEqual(source(trimClip(held, 'h', 'end', 5, items), 'h'), [0, 2, 2]);
  assert.deepEqual(source(trimClip(held, 'h', 'end', 1, items), 'h'), [0, 1, 1]);
  assert.deepEqual(source(trimClip(held, 'h', 'start', 0.5, items), 'h'), [0.5, 2, 1.5]);
  const rest = splitClip(held, 'h', 4, 'new', items)!.find(({ id }) => id === 'new')!;
  assert.equal(basicClip(rest, media[0])!.sourceOut, 2, 'after a cut too: the file may go on with another picture');
  assert.equal(trimClip([rest], 'new', 'end', 5, items)[0].sourceOut, 2);
  const late = source(trimClip(held, 'h', 'start', 4, items), 'h');
  assert.ok(late[0]! < late[1]! && late[1] === 2);
  assert.deepEqual(places(trimToSource(held, 'h', 1.5, items)), [['h', 0, 1.5]]);
  assert.deepEqual(source(trimToSource(held, 'h', 3, items), 'h'), [0, 3, 3]);
});

test('a cut takes the selected clip, and never one of a locked track', () => {
  const clips = [clip('a', 0, 10), clip('b', 0, 10, { trackId: 'v2' })];
  const tracks = [{ id: 'v1', type: 'video', isLocked: true }, { id: 'v2', type: 'video' }] as TimelineTrack[];
  assert.equal(clipToSplit(clips, tracks, 5, null, 'v1')!.id, 'b');
  assert.equal(clipToSplit(clips, tracks, 5, 'a', 'v2'), null, 'not another in its place');
  assert.equal(clipToSplit(clips, tracks, 10, 'b', 'v2'), null);
});

test('deleting leaves the gap or closes it, on its track only', () => {
  const clips = [clip('a', 0, 2), clip('b', 2, 5), clip('c', 6, 7), clip('d', 6, 7, { trackId: 'v2' })];
  assert.deepEqual(places(removeClip(clips, 'b')), [['a', 0, 2], ['c', 6, 7], ['d', 6, 7]]);
  assert.deepEqual(places(removeClip(clips, 'b', true)), [['a', 0, 2], ['c', 3, 4], ['d', 6, 7]]);
  assert.deepEqual(places(duplicateClip(clips, 'a', 'copy')), [['a', 0, 2], ['b', 4, 7], ['c', 7, 8], ['d', 6, 7], ['copy', 2, 4]]);
});

test('a clip with numbers that make no sense is put in order', () => {
  const made = tidyClip(clip('x', -1, NaN, { speed: 0, sourceIn: 50, sourceOut: 3 }), items);
  assert.deepEqual([made.start, made.end, made.speed, made.sourceIn, Math.round(made.sourceOut! * 100) / 100], [0, SHORTEST_CLIP, 1, 10 - SHORTEST_CLIP, 10]);
  const early = tidyClip(clip('y', -0.5, 3.5, { sourceIn: 0, sourceOut: 4 }), items);
  assert.deepEqual([early.start, early.end, early.sourceIn, early.sourceOut], [0, 3.5, 0.5, 4], 'what is before the start is skipped');
  assert.ok(tidyClip(clip('z', 0, 1, { speed: 2, sourceIn: 9.99, sourceOut: 99 }), items).sourceOut! <= 10 + 1e-9);
});

test('volume: of an old speed ramp, it is heard once it is given one', () => {
  assert.equal(setClipVolume(clip('a', 0, 1), 4).volume, 1);
  assert.equal(setClipVolume(clip('a', 0, 1), 4).speedRamp, undefined);
  assert.deepEqual(setClipVolume(clip('a', 0, 1, { speedRamp: { points: [{ source: 0, speed: 1 }], audio: 'mute' } }), 0.5).speedRamp, { points: [{ source: 0, speed: 1 }], audio: 'pitch' });
});

test('snapping, cuts and tracks', () => {
  assert.equal(snapTo(1.05, [0, 1, 1.2], 0.1), 1);
  assert.equal(snapTo(1.5, [0, 1], 0.1), 1.5);
  assert.equal(snapTo(1.51, [0, 1], 0.1), 1.5, 'the nearest frame');
  assert.equal(snapTo(1.51, [1.513], 0.1), 1.513, 'a cut that is not on a frame is still a cut');
  assert.deepEqual(editPoints([clip('a', 1, 2), clip('b', 2, 3)]), [0, 1, 2, 3]);
  const tracks = [{ id: 'v1', type: 'video' }, { id: 'a1', type: 'audio' }, { id: 'v2', type: 'video', isTargeted: true }, { id: 'v3', type: 'video', isLocked: true }] as TimelineTrack[];
  assert.equal(canAddTrack(tracks, 'video'), false);
  assert.equal(canAddTrack(tracks, 'audio'), true);
  assert.equal(trackLabel(tracks, 'v2'), 'V2');
  assert.equal(trackFor(tracks, 'video', 'v1')!.id, 'v1');
  assert.equal(trackFor(tracks, 'video', 'v3')!.id, 'v2', 'a locked track takes nothing');
  assert.equal(trackFor([], 'audio'), null);
  assert.equal(clipAt([clip('a', 1, 2)], 'v1', 2), undefined);
});
