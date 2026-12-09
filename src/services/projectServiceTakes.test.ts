// Saving and loading shot takes when some can't be read: transient failures stay pending in
// project.json and come back on load; permanent ones are left out; manual saves can decide.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProjectFromFolder, ProjectSaveCancelledError, saveProjectToFolder } from './projectService.ts';
import type { ShotPrompt } from '../types';

const OK = 'https://cdn.example.com/ok.mp4';
const FLAKY = 'https://cdn.example.com/flaky.mp4';
const GONE = 'https://cdn.example.com/expired.mp4';
const DEAD_BLOB = 'blob:http://localhost/dead';

let saved: any = null;
let saveCalls = 0;
let flakyWorks = false;
const realFetch = globalThis.fetch;

beforeEach(() => {
  saved = null;
  saveCalls = 0;
  flakyWorks = false;
  const api = new Proxy({
    saveProject: async ({ project }: { project: unknown }) => { saveCalls += 1; saved = JSON.parse(JSON.stringify(project)); return { ok: true }; },
    loadProject: async () => ({ project: JSON.parse(JSON.stringify(saved)) }),
    readFile: async () => { throw new Error('ENOENT: no such file'); },
  } as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (async () => ({})) });
  (globalThis as any).window = { electron: { project: api } };
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url === OK || (url === FLAKY && flakyWorks)) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'video/mp4' } });
    if (url === GONE) return new Response('expired', { status: 404 });
    // Offline, or a revoked blob: URL: fetch rejects without an HTTP answer.
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete (globalThis as any).window;
});

const shot = (extra: Partial<ShotPrompt>): ShotPrompt => ({ shot: 1, prompt: 'p', description: 'p', characters: [], environment: null, ...extra });
const snapshot = (shots: ShotPrompt[]) => ({
  storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
  references: [],
  avatars: [],
  mediaItems: [],
  timelineClips: [],
  timelineTracks: [],
  waveformCache: {},
  projectHub: { shotPrompts: shots },
}) as any;

test('autosave keeps a temporarily unreadable take pending, drops a dead one, and both come back right on load', async () => {
  const takes = shot({ videoVersions: [OK, FLAKY, DEAD_BLOB], videoUrl: FLAKY, selectedVideoIndex: 1 });
  const result = await saveProjectToFolder('/p', snapshot([takes]));
  assert.deepEqual(result.skippedTakes.map((take) => [take.take, take.kind]), [[2, 'transient'], [3, 'permanent']]);
  assert.equal(result.pendingTakes.length, 1);

  const record = saved.projectHub.shotPrompts[0];
  assert.equal(record.videoVersionPaths.length, 1);
  assert.deepEqual(record.pendingVideoVersions, [{ url: FLAKY, index: 1 }]);
  assert.equal(record.selectedPendingVideoUrl, FLAKY);

  const loaded = await loadProjectFromFolder('/p');
  const shotBack = loaded.projectHub!.shotPrompts[0] as ShotPrompt & Record<string, unknown>;
  assert.equal(shotBack.videoVersions?.length, 2);
  assert.equal(shotBack.videoVersions?.[1], FLAKY, 'the pending take is back at its place');
  assert.equal(shotBack.videoUrl, FLAKY, 'and it is still the shown take');
  assert.equal(shotBack.selectedVideoIndex, 1);
  assert.equal(shotBack.pendingVideoVersions, undefined);

  // Back online: the next save stores it as a file and nothing is pending any more.
  flakyWorks = true;
  const again = await saveProjectToFolder('/p', snapshot([shotBack]));
  assert.equal(again.pendingTakes.length, 0);
  const recordAgain = saved.projectHub.shotPrompts[0];
  assert.equal(recordAgain.videoVersionPaths.length, 2);
  assert.equal(recordAgain.pendingVideoVersions, undefined);
  assert.equal(recordAgain.videoPath, recordAgain.videoVersionPaths[1]);
});

test('a shot with a single unreadable take keeps it pending too', async () => {
  await saveProjectToFolder('/p', snapshot([shot({ videoUrl: FLAKY })]));
  const record = saved.projectHub.shotPrompts[0];
  assert.deepEqual(record.pendingVideoVersions, [{ url: FLAKY, index: 0 }]);
  const loaded = await loadProjectFromFolder('/p');
  assert.equal(loaded.projectHub!.shotPrompts[0].videoUrl, FLAKY);
});

test('HTTP 404 is permanent; a manual save asks before writing anything', async () => {
  const shots = [shot({ videoVersions: [OK, FLAKY, GONE], videoUrl: OK, selectedVideoIndex: 0 })];
  const asked: string[][] = [];

  await assert.rejects(
    saveProjectToFolder('/p', snapshot(shots), undefined, {
      onTakeFailures: async (failures) => { asked.push(failures.map((take) => take.kind)); return 'cancel'; },
    }),
    ProjectSaveCancelledError,
  );
  assert.deepEqual(asked, [['transient', 'permanent']]);
  assert.equal(saveCalls, 0, 'cancel writes nothing');

  const removed = await saveProjectToFolder('/p', snapshot(shots), undefined, { onTakeFailures: async () => 'remove' });
  assert.equal(removed.removedTakes.length, 2);
  assert.equal(removed.pendingTakes.length, 0);
  assert.equal(saved.projectHub.shotPrompts[0].pendingVideoVersions, undefined);

  let attempts = 0;
  const retried = await saveProjectToFolder('/p', snapshot(shots), undefined, {
    onTakeFailures: async () => { attempts += 1; flakyWorks = true; return attempts === 1 ? 'retry' : 'keep'; },
  });
  assert.equal(attempts, 2, 'retry reads the takes again; the 404 still fails');
  assert.deepEqual(retried.skippedTakes.map((take) => take.kind), ['permanent']);
  assert.equal(saved.projectHub.shotPrompts[0].videoVersionPaths.length, 2);
});
