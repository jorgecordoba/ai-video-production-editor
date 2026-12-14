import test from 'node:test';
import assert from 'node:assert/strict';
import { clipsAtTrackEnd, describeTimelineHandoff, libraryItemsForTakes, type ShotTakeForTimeline } from './takesToTimeline.ts';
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
