import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { mockNotes, usedMedia } from './mockNotes.ts';
import { MOCK_KEY, installMockKeys, isPaidFor, modeLabel } from './providerMode.ts';

const fakeStorage = (entries: Record<string, string>) => {
  const kept = new Map(Object.entries(entries));
  return { kept, getItem(name: string) { return kept.get(name) ?? null; }, setItem(name: string, value: string) { kept.set(name, value); } };
};

test('a missing key reads as a made-up one, which is never stored', () => {
  const storage = fakeStorage({ gemini_api_key: 'real' });
  installMockKeys(storage, { mode: 'mock', live: [] });
  assert.equal(storage.getItem('gemini_api_key'), 'real');
  assert.equal(storage.getItem('fal_api_key'), MOCK_KEY);
  assert.equal(storage.getItem('sonauto_api_key'), null);
  storage.setItem('gemini_api_key', MOCK_KEY);
  storage.setItem('fal_api_key', 'typed');
  assert.deepEqual([...storage.kept], [['gemini_api_key', 'real'], ['fal_api_key', 'typed']]);
});

test('live providers and the live mode get no made-up key', () => {
  const mixed = fakeStorage({});
  installMockKeys(mixed, { mode: 'mixed', live: ['fal:a/*'] });
  assert.deepEqual([mixed.getItem('fal_api_key'), mixed.getItem('runway_api_key')], [null, MOCK_KEY]);
  const live = fakeStorage({});
  installMockKeys(live, { mode: 'live', live: [] });
  assert.equal(live.getItem('fal_api_key'), null);
});

test('only what is really sent counts as paid', () => {
  const mixed = { mode: 'mixed', live: ['gemini:veo-3.1-*', 'fal:a/b'] } as const;
  const paid = (provider: string, model: string) => isPaidFor(provider, model, { mode: mixed.mode, live: [...mixed.live] });
  assert.equal(isPaidFor('fal', 'a/b', { mode: 'live', live: [] }), true);
  assert.equal(isPaidFor('fal', 'a/b', { mode: 'mock', live: [] }), false);
  assert.deepEqual([paid('Google', 'veo-3.1-fast'), paid('gemini', 'gemini-3.5-flash')], [true, false]);
  assert.deepEqual([paid('fal', 'a/b'), paid('fal', 'a/c'), paid('fal', 'A name of the app')], [true, false, true]);
  assert.equal(paid('runway', 'gen4.5'), false);
  assert.equal(modeLabel('live', []), null);
  assert.match(modeLabel('mixed', ['fal:a/*', 'fal:b'])!.text, /fal live/);
});

test('a real job collected in the mock mode counts, a mock one does not', async () => {
  const { recordUsage, subscribeUsage } = await import('./usageTracker.ts');
  const seen: string[] = [];
  const stop = subscribeUsage(({ note }) => { seen.push(note ?? ''); });
  const record = (note: string, jobId?: string) => recordUsage({ provider: 'fal', model: 'a/b', kind: 'video', units: 1, unitLabel: 'second', note }, jobId);
  const scope = globalThis as { window?: unknown };
  const before = scope.window;
  scope.window = { studioBackend: { providerMode: { mode: 'mock', live: [] } } };
  try { record('no id'); record('real', '4f1c-77'); record('mock', 'mock-v-50-1280x720-1-ok-0-0001-x'); } finally { scope.window = before; stop(); }
  assert.deepEqual(seen, ['real']);
});

test('a cut says which of its files are mock media', () => {
  const media = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })) as MediaItem[];
  const clips = [{ mediaId: 'a', trackId: 'v' }, { mediaId: 'a', trackId: 'v' }, { mediaId: 'b', trackId: 'muted' }, { mediaId: 'c', trackId: 'v', disabled: true }, { mediaId: 'd', trackId: 'v2' }] as TimelineClip[];
  assert.deepEqual(usedMedia(clips, media, [{ id: 'v', type: 'video', isSolo: true }, { id: 'v2', type: 'video' }, { id: 'muted', type: 'audio', isMuted: true }] as TimelineTrack[]).map(({ id }) => id), ['a']);
  assert.deepEqual(mockNotes([]), []);
  assert.match(mockNotes(['a'])[0], /^1 file of this cut is mock media/);
});
