import test from 'node:test';
import assert from 'node:assert/strict';
import { clipsAtTrackEnd, describeTimelineHandoff, libraryItemsForTakes, type ShotTakeForTimeline, describeTimelineReplace, earlierTakeMediaIds, replaceClipsMedia, shotsWithEarlierTakesOnTimeline, withLibraryItems } from './takesToTimeline.ts';
import type { MediaItem, TimelineClip } from '../types';

const take = (shot: number, url: string, duration?: number): ShotTakeForTimeline => ({ shot, label: `1.${shot}`, description: 'Docks at sunset', url, duration });

test('libraryItemsForTakes reuses a Library item with the same URL and adds the others once (#29)', () => {
  const library: MediaItem[] = [{ id: 'old', name: 'Shot 1.1', type: 'video', url: 'a.mp4', source: 'generated' }];
  const first = libraryItemsForTakes([take(1, 'a.mp4', 6.2), take(2, 'b.mp4', 4)], library, (t) => `new-${t.shot}`);
  assert.equal(first.added, 1);
  assert.deepEqual(first.items.map((item) => item.id), ['old', 'new-2']);
  assert.equal(first.items[0].duration, 6.2, 'a missing duration is filled in');
  assert.equal(first.mediaItems.length, 2);
  assert.equal(first.items[1].name, 'Shot 1.2: Docks at sunset');
  // Sending the same takes again adds nothing.
  const again = libraryItemsForTakes([take(1, 'a.mp4', 6.2), take(2, 'b.mp4', 4)], first.mediaItems, (t) => `dup-${t.shot}`);
  assert.equal(again.added, 0);
  assert.deepEqual(again.items.map((item) => item.id), ['old', 'new-2']);
  assert.equal(again.mediaItems, first.mediaItems, 'Library unchanged');
  // A stored length that differs from the new reading is corrected (else the clip is cut short).
  const stale = libraryItemsForTakes([take(1, 'a.mp4', 12)], [{ ...library[0], duration: 5 }], () => 'x');
  assert.equal(stale.items[0].duration, 12);
  assert.equal(stale.mediaItems[0].duration, 12);
  // An estimate (the shot's setting, the video could not be read) never replaces a stored length.
  const estimate = libraryItemsForTakes([{ ...take(1, 'a.mp4', 5), durationIsEstimate: true }], [{ ...library[0], duration: 12 }], () => 'x');
  assert.equal(estimate.items[0].duration, 12);
  // The same URL twice in one hand-off is one item.
  const twice = libraryItemsForTakes([take(3, 'c.mp4'), take(4, 'c.mp4')], [], (t) => `n-${t.shot}`);
  assert.equal(twice.added, 1);
  assert.deepEqual(twice.items.map((item) => item.id), ['n-3', 'n-3']);
});

test('clipsAtTrackEnd places the clips after the track end, each for its real length (#29)', () => {
  const existing = [{ id: 'c0', mediaId: 'x', trackId: 'v1', start: 0, end: 12, duration: 12, speed: 1, effect: null }, { id: 'c1', mediaId: 'y', trackId: 'v2', start: 0, end: 40, duration: 40, speed: 1, effect: null }] as TimelineClip[];
  const clips = clipsAtTrackEnd(existing, 'v1', [{ id: 'a', duration: 6.2 }, { id: 'b' }], (i) => `clip-${i}`);
  assert.deepEqual(clips.map((clip) => [clip.mediaId, clip.start, clip.end, clip.sourceOut]), [['a', 12, 18.2, 6.2], ['b', 18.2, 23.2, 5]]);
  assert.deepEqual(clipsAtTrackEnd([], 'v1', [{ id: 'a', duration: 3 }], () => 'x').map((clip) => clip.start), [0]);
});

test('describeTimelineHandoff (#29)', () => {
  assert.equal(describeTimelineHandoff(1, '1.2', 12.4), 'Shot 1.2 added to the timeline at 0:12.');
  assert.equal(describeTimelineHandoff(3, '1.1', 65), '3 shots added to the timeline from 1:05.');
});

test('earlier takes of a shot are found by take URL or by the shot they came from (#30)', () => {
  const shots = [
    { shot: 1, urls: ['a1', 'a2'], shownUrl: 'a2' },
    { shot: 2, urls: ['b1', 'moved'], shownUrl: 'b1' },
  ];
  const media = [
    { id: 'm-a1', name: '', type: 'video', url: 'a1', source: 'generated' },
    { id: 'm-a2', name: '', type: 'video', url: 'a2', source: 'generated', fromShot: 1 },
    { id: 'm-old', name: '', type: 'video', url: 'a0', source: 'generated', fromShot: 1 },
    { id: 'm-moved', name: '', type: 'video', url: 'moved', source: 'generated', fromShot: 1 },
    { id: 'm-img', name: '', type: 'image', url: 'a1', source: 'generated' },
  ] as MediaItem[];
  // Shown take excluded; a discarded take (fromShot) included; a take now on shot 2 excluded.
  assert.deepEqual([...earlierTakeMediaIds(shots[0], shots, media)].sort(), ['m-a1', 'm-old']);
  const clips = [
    { id: 'c1', mediaId: 'm-a1', trackId: 'v1', start: 0, end: 4, duration: 4, speed: 1, effect: null },
    { id: 'c2', mediaId: 'm-old', trackId: 'v2', start: 0, end: 4, duration: 4, speed: 1, effect: null },
    { id: 'c3', mediaId: 'm-a2', trackId: 'v1', start: 4, end: 8, duration: 4, speed: 1, effect: null },
  ] as TimelineClip[];
  const counts = shotsWithEarlierTakesOnTimeline(shots, media, clips, [{ id: 'v1', isLocked: false }, { id: 'v2', isLocked: true }]);
  assert.deepEqual([...counts.entries()], [[1, { clips: 2, locked: 1 }]]);
});

test('replacing a shot clip keeps its look, resets the trim and ripples its track (#30)', () => {
  const clips = [
    { id: 'before', mediaId: 'x', trackId: 'v1', start: 0, end: 2, duration: 2, speed: 1, effect: null },
    {
      id: 'old', mediaId: 'm-old', trackId: 'v1', start: 2, end: 5, duration: 6, speed: 1, sourceIn: 1, sourceOut: 4, effect: null,
      volume: 0.5, filters: { brightness: 1.2 }, transitionOut: { type: 'fade', duration: 1 }, speedRamp: { points: [] },
    },
    { id: 'after', mediaId: 'y', trackId: 'v1', start: 5, end: 7, duration: 2, speed: 1, effect: null },
    { id: 'old2', mediaId: 'm-old', trackId: 'v1', start: 7, end: 9, duration: 2, speed: 2, effect: null },
    { id: 'last', mediaId: 'z', trackId: 'v1', start: 9, end: 10, duration: 1, speed: 1, effect: null },
    { id: 'other', mediaId: 'w', trackId: 'a1', start: 5, end: 6, duration: 1, speed: 1, effect: null },
    { id: 'lockedOld', mediaId: 'm-old', trackId: 'v9', start: 0, end: 3, duration: 3, speed: 1, effect: null },
  ] as unknown as TimelineClip[];
  const { clips: next, replaced, lockedSkipped } = replaceClipsMedia(clips, new Set(['m-old']), { id: 'm-new', duration: 8 }, new Set(['v9']));
  const byId = new Map(next.map((clip) => [clip.id, clip]));
  assert.deepEqual(byId.get('before'), clips[0]);
  const old = byId.get('old')!;
  assert.equal(old.mediaId, 'm-new');
  assert.deepEqual([old.start, old.end, old.sourceIn, old.sourceOut, old.duration], [2, 10, 0, 8, 8]);
  assert.equal(old.volume, 0.5);
  assert.deepEqual(old.filters, { brightness: 1.2 });
  assert.deepEqual(old.transitionOut, { type: 'fade', duration: 1 });
  assert.equal('speedRamp' in old, false);
  // +5 s from the first replacement.
  assert.deepEqual([byId.get('after')!.start, byId.get('after')!.end], [10, 12]);
  // At speed 2 the 8 s take lasts 4 s on the timeline: +2 s more.
  const old2 = byId.get('old2')!;
  assert.deepEqual([old2.start, old2.end, old2.mediaId], [12, 16, 'm-new']);
  assert.deepEqual([byId.get('last')!.start, byId.get('last')!.end], [16, 17]);
  // Other tracks and locked tracks do not change.
  assert.deepEqual(byId.get('other'), clips[5]);
  assert.deepEqual(byId.get('lockedOld'), clips[6]);
  assert.equal(lockedSkipped, 1);
  assert.deepEqual(replaced, [{ trackId: 'v1', start: 2 }, { trackId: 'v1', start: 12 }]);
  // A shorter take pulls the later clips back.
  const shorter = replaceClipsMedia(clips.slice(0, 3), new Set(['m-old']), { id: 'm-new', duration: 1 }, new Set()).clips;
  assert.deepEqual(shorter.map((clip) => [clip.start, clip.end]), [[0, 2], [2, 3], [3, 5]]);
  assert.equal(describeTimelineReplace('1.2', [2, 100], 1), 'Shot 1.2: 2 clips replaced with the shown take, at 0:02 and 1:40. Other tracks were not moved. 1 on a locked track left as it was.');
  assert.equal(describeTimelineReplace('3', [12], 0), 'Shot 3: clip replaced with the shown take, at 0:12. Other tracks were not moved.');
});

test('a take sent to the timeline remembers its shot (#30)', () => {
  const take = { shot: 4, label: '4', description: '', url: 'u', duration: 3 };
  const fresh = libraryItemsForTakes([take], [], () => 'new');
  assert.equal(fresh.items[0].fromShot, 4);
  const reused = libraryItemsForTakes([take], [{ id: 'e', name: 'E', type: 'video', url: 'u', source: 'generated', duration: 3 }], () => 'new');
  assert.equal(reused.items[0].fromShot, 4);
  assert.equal(reused.items[0].id, 'e');
});

test('replace on timeline: shared videos, overlapping clips and subtitles (#30 review)', () => {
  // A video that is a take of shots 1 and 2 is not replaced from shot 1.
  const shots = [{ shot: 1, urls: ['shared', 'a2'], shownUrl: 'a2' }, { shot: 2, urls: ['shared'], shownUrl: 'shared' }];
  const media = [{ id: 'm-shared', name: '', type: 'video', url: 'shared', source: 'generated', fromShot: 1 }] as MediaItem[];
  assert.equal(earlierTakeMediaIds(shots[0], shots, media).size, 0);
  // Overlapping replaced clips both count for the clip after them.
  const clips = [
    { id: 'a', mediaId: 'old', trackId: 'v', start: 0, end: 10, duration: 10, speed: 1, effect: null },
    { id: 'b', mediaId: 'old', trackId: 'v', start: 5, end: 15, duration: 10, speed: 1, effect: null },
    { id: 'c', mediaId: 'x', trackId: 'v', start: 25, end: 26, duration: 1, speed: 1, effect: null },
    { id: 's', mediaId: 'sub', trackId: 't', start: 25, end: 26, duration: 1, speed: 1, effect: null, subtitleSegment: { groupId: 'g', sourceClipId: 'c', segmentIndex: 0, startOffset: 0, endOffset: 1, words: [] } },
  ] as unknown as TimelineClip[];
  const next = new Map(replaceClipsMedia(clips, new Set(['old']), { id: 'new', duration: 20 }, new Set()).clips.map((clip) => [clip.id, clip]));
  assert.deepEqual([next.get('a')!.start, next.get('a')!.end, next.get('b')!.start, next.get('b')!.end], [0, 20, 5, 25]);
  assert.equal(next.get('c')!.start, 45);
  // The subtitle of the moved clip moves with it.
  assert.deepEqual([next.get('s')!.start, next.get('s')!.end], [45, 46]);
});

test('withLibraryItems replaces by id and appends the rest (#30 review)', () => {
  const a = { id: 'a', name: 'A', type: 'video', url: 'a', source: 'generated' } as MediaItem;
  const b = { id: 'b', name: 'B', type: 'video', url: 'b', source: 'generated' } as MediaItem;
  assert.deepEqual(withLibraryItems([a], [{ ...a, fromShot: 1 }, b]).map((item) => [item.id, item.fromShot]), [['a', 1], ['b', undefined]]);
});

test("the user's own footage is never an earlier take (#30 review)", () => {
  const shots = [{ shot: 1, urls: ['upload', 'a2'], shownUrl: 'a2' }];
  const media = [
    { id: 'm-up', name: '', type: 'video', url: 'upload', source: 'upload' },
    { id: 'm-tag', name: '', type: 'video', url: 'stock', source: 'unsplash', fromShot: 1 },
  ] as MediaItem[];
  assert.equal(earlierTakeMediaIds(shots[0], shots, media).size, 0);
  const reused = libraryItemsForTakes([{ shot: 1, label: '1', description: '', url: 'upload' }], [media[0]], () => 'n');
  assert.equal(reused.items[0].fromShot, undefined);
});

test('an archived take sent to the timeline from another shot belongs to that shot, and is a normal item again (#43 review)', () => {
  const archived = { at: '', reason: 'discarded' as const, shot: 1, label: '1', slot: 'take' as const };
  const item = { id: 'm', name: '', type: 'video', url: 'v1', source: 'generated', fromShot: 1, duration: 5, archived } as MediaItem;
  const sent = libraryItemsForTakes([{ shot: 5, label: '5', description: '', url: 'v1', duration: 5 }], [item], () => 'x').items[0];
  assert.equal(sent.fromShot, 5);
  assert.equal(sent.archived?.alreadyInLibrary, true);
  // Shot 5 shows a new take: the clip is replaced from shot 5, not from shot 1.
  const shots = [{ shot: 1, urls: ['v3'], shownUrl: 'v3' }, { shot: 5, urls: ['v2'], shownUrl: 'v2' }];
  assert.deepEqual([...earlierTakeMediaIds(shots[1], shots, [sent])], ['m']);
  assert.deepEqual([...earlierTakeMediaIds(shots[0], shots, [sent])], []);
});
