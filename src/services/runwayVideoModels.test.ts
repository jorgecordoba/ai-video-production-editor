// keepRunwayVideo: a paid Runway result is never discarded because copying it failed.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { keepRunwayVideo } from './runwayVideoModels.ts';

const item = { id: 'runway-seedance25-task-1', name: 'runway_seedance25.mp4', type: 'video' as const, url: 'https://runway.example/out.mp4', source: 'generated' as const };
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
  delete (globalThis as { window?: unknown }).window;
});

test('a result that cannot be copied into the project keeps its Runway URL', async () => {
  globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
  (globalThis as { window?: unknown }).window = { studioBackend: { project: {} } };
  const statuses: string[] = [];
  const kept = await keepRunwayVideo(item, '/project', (status) => statuses.push(status));
  assert.equal(kept.url, item.url);
  assert.match(statuses[0], /Could not copy the Runway result into the project yet/);
});

test('without a project folder a failed download also keeps the Runway URL', async () => {
  globalThis.fetch = (async () => new Response('x', { status: 503 })) as typeof fetch;
  const kept = await keepRunwayVideo(item, null);
  assert.equal(kept.url, item.url);
});
