import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { playedClips } from './compositor.ts';

const items = [{ id: 'film', type: 'video' }, { id: 'still', type: 'image' }] as MediaItem[];
const tracks = [{ id: 'v1', type: 'video' }, { id: 'v2', type: 'video' }] as TimelineTrack[];
const clip = (id: string, trackId: string, start: number, end: number, mediaId = 'film') => ({ id, trackId, mediaId, start, end, speed: 1, sourceIn: start, sourceOut: end }) as unknown as TimelineClip;

test('clips of one file share a player, unless they are on at the same time', () => {
  const played = playedClips([clip('a', 'v1', 0, 4), clip('b', 'v1', 4, 8), clip('over', 'v2', 2, 5), clip('p', 'v1', 8, 9, 'still'), clip('q', 'v2', 8, 9, 'still')], tracks, items);
  const players = Object.fromEntries(played.map((entry) => [entry.clip.id, entry.player]));
  assert.equal(players.a, players.b);
  assert.notEqual(players.over, players.a);
  assert.equal(players.p, players.q, 'a picture can be drawn twice');
  assert.deepEqual(played.map((entry) => entry.clip.id), ['a', 'b', 'p', 'over', 'q']);
});
