// Saving and loading shot takes against a fake disk: take files are never overwritten by other
// takes, files already in the project are kept as they are, unreadable takes stay pending in
// project.json, and manual saves can decide what to do with them before anything is written.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProjectFromFolder, ProjectSaveCancelledError, saveProjectToFolder, writeRunwayTaskJournal } from './projectService.ts';
import { mergeShots } from '../utils/shotEditing.ts';
import { removeShotTakes } from '../utils/shotTakes.ts';
import type { ShotPrompt } from '../types';

const DIR = 'media/videos/storyboards';
const disk = new Map<string, Uint8Array>();
const remote = new Map<string, Uint8Array | number>();
let saved: Record<string, any> = {};
let saveCalls = 0;
let assetWrites: string[] = [];
let takeWrites: string[] = [];
let fetched: string[] = [];
const realFetch = globalThis.fetch;
const pathOf = (url: string) => decodeURIComponent(new URL(url).pathname);
const fileUrl = (folder: string, relative: string) => `file://${encodeURI(`${folder}/${relative}`)}`;
const bytes = (value: number) => new Uint8Array([value]);

beforeEach(() => {
  disk.clear();
  remote.clear();
  saved = {};
  saveCalls = 0;
  takeWrites = [];
  assetWrites = [];
  fetched = [];
  const api = new Proxy({
    saveProject: async ({ folderPath, project, assets }: { folderPath: string; project: unknown; assets: Array<{ relativePath: string; data: ArrayBuffer }> }) => {
      saveCalls += 1;
      for (const asset of assets) {
        // Like a real disk: '/p//x' and '/p/x' are the same file.
        disk.set(`${folderPath}/${asset.relativePath}`.replace(/\/{2,}/g, '/'), new Uint8Array(asset.data));
        assetWrites.push(asset.relativePath);
        if (asset.relativePath.includes('_video')) takeWrites.push(asset.relativePath);
      }
      saved[folderPath] = JSON.parse(JSON.stringify(project));
      return { ok: true };
    },
    loadProject: async ({ folderPath }: { folderPath: string }) => (folderPath === '/refused' ? Promise.reject(new Error("Not opened: other computers (nas).")) : { project: JSON.parse(JSON.stringify(saved[folderPath])) }),
    statProjectPath: async ({ folderPath, relativePath }: { folderPath: string; relativePath: string }) => ({ exists: disk.has(`${folderPath}/${relativePath}`) }),
    readProjectFile: async ({ folderPath, relativePath }: any) => disk.get(`${folderPath}/${relativePath}`.replace(/\/{2,}/g, '/')) ?? null,
    readFile: async ({ filePath }: { filePath: string }) => {
      const data = disk.get(filePath);
      if (!data) throw new Error('ENOENT: no such file');
      return data;
    },
  } as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (async () => ({})) });
  (globalThis as any).window = { studioBackend: { project: api } };
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    fetched.push(url);
    if (url.startsWith('data:')) return realFetch(url);
    if (url.startsWith('file:')) {
      const data = disk.get(pathOf(url));
      if (!data) throw new TypeError('Failed to fetch');
      return new Response(data, { headers: { 'content-type': url.endsWith('.png') ? 'image/png' : 'video/mp4' } });
    }
    const answer = remote.get(url);
    if (answer === undefined) throw new TypeError('Failed to fetch'); // offline, or a revoked blob: URL
    if (typeof answer === 'number') return new Response('x', { status: answer });
    return new Response(answer, { headers: { 'content-type': 'video/mp4' } });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete (globalThis as any).window;
});

const shot = (extra: Partial<ShotPrompt>): ShotPrompt => ({ shot: 5, prompt: 'p', description: 'p', characters: [], environment: null, ...extra });
const snapshot = (shots: ShotPrompt[]) => ({
  storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
  references: [], mediaItems: [], timelineClips: [], timelineTracks: [], waveformCache: {},
  projectHub: { shotPrompts: shots },
}) as any;
const load = async (folder: string) => (await loadProjectFromFolder(folder)).projectHub!.shotPrompts;
const play = async (shotEntry: ShotPrompt) => Promise.all((shotEntry.videoVersions || []).map(async (url) => {
  if (!url.startsWith('file:')) return `remote ${url}`;
  const data = disk.get(pathOf(url));
  return data ? data[0] : 'missing';
}));

test('a take that cannot be read never makes another take overwrite a file (review repro A)', async () => {
  const A = 'https://cdn.example.com/a.mp4';
  remote.set(A, 404);
  remote.set('https://cdn.example.com/b.mp4', bytes(2));
  remote.set('https://cdn.example.com/c.mp4', bytes(3));
  const first = await saveProjectToFolder('/pA', snapshot([shot({ videoVersions: [A, 'https://cdn.example.com/b.mp4', 'https://cdn.example.com/c.mp4'], videoUrl: 'https://cdn.example.com/c.mp4', selectedVideoIndex: 2 })]));
  assert.deepEqual(first.skippedTakes.map((take) => take.kind), ['permanent']);
  assert.equal(first.pendingTakes.length, 1, 'autosave keeps even a permanently unreadable take');

  let shots = await load('/pA');
  assert.deepEqual(await play(shots[0]), [`remote ${A}`, 2, 3]);
  assert.equal(shots[0].videoUrl, shots[0].videoVersions![2]);
  takeWrites = [];
  await saveProjectToFolder('/pA', snapshot(shots));
  await saveProjectToFolder('/pA', snapshot(shots));
  assert.deepEqual(takeWrites, [], 'takes already in the project are not written again');
  shots = await load('/pA');
  assert.deepEqual(await play(shots[0]), [`remote ${A}`, 2, 3], 'take B survives');
});

test('"Remove these takes and save" and then autosaves keep the other takes intact (review repro B)', async () => {
  remote.set('https://cdn.example.com/b.mp4', bytes(2));
  remote.set('https://cdn.example.com/c.mp4', bytes(3));
  await saveProjectToFolder('/pB', snapshot([shot({ videoVersions: ['https://cdn.example.com/offline.mp4', 'https://cdn.example.com/b.mp4', 'https://cdn.example.com/c.mp4'], videoUrl: 'https://cdn.example.com/c.mp4', selectedVideoIndex: 2 })]));
  let shots = await load('/pB');
  const result = await saveProjectToFolder('/pB', snapshot(shots), undefined, { onTakeFailures: async () => 'remove' });
  shots = removeShotTakes(shots, result.removedTakes);
  assert.deepEqual(await play(shots[0]), [2, 3]);
  await saveProjectToFolder('/pB', snapshot(shots));
  await saveProjectToFolder('/pB', snapshot(shots));
  shots = await load('/pB');
  assert.deepEqual(await play(shots[0]), [2, 3]);
  assert.equal(shots[0].videoUrl, shots[0].videoVersions![1]);
});

test('a remote take is downloaded once: later saves of the same state reuse its file', async () => {
  remote.set('https://cdn.example.com/a.mp4', bytes(7));
  const state = [shot({ videoUrl: 'https://cdn.example.com/a.mp4' })];
  await saveProjectToFolder('/pC', snapshot(state));
  assert.equal(fetched.filter((url) => url === 'https://cdn.example.com/a.mp4').length, 1);
  takeWrites = [];
  await saveProjectToFolder('/pC', snapshot(state));
  assert.equal(fetched.filter((url) => url === 'https://cdn.example.com/a.mp4').length, 1, 'not fetched again');
  assert.deepEqual(takeWrites, []);
  assert.equal(saved['/pC'].projectHub.shotPrompts[0].videoPath, `${DIR}/shot_05_video_v1.mp4`);
});

test('merged shots keep their take files where they are', async () => {
  const folder = '/pD';
  disk.set(`${folder}/${DIR}/shot_05_video_v1.mp4`, bytes(1));
  disk.set(`${folder}/${DIR}/shot_05_video_v2.mp4`, bytes(2));
  disk.set(`${folder}/${DIR}/shot_07_video_v1.mp4`, bytes(3));
  const five = shot({ shot: 5, videoVersions: [fileUrl(folder, `${DIR}/shot_05_video_v1.mp4`), fileUrl(folder, `${DIR}/shot_05_video_v2.mp4`)], videoUrl: fileUrl(folder, `${DIR}/shot_05_video_v2.mp4`), selectedVideoIndex: 1 });
  const seven = shot({ shot: 7, videoVersions: [fileUrl(folder, `${DIR}/shot_07_video_v1.mp4`)], videoUrl: fileUrl(folder, `${DIR}/shot_07_video_v1.mp4`), selectedVideoIndex: 0 });
  const merged = mergeShots([five, seven], [5, 7]);
  await saveProjectToFolder(folder, snapshot(merged));
  assert.deepEqual(takeWrites, []);
  const shots = await load(folder);
  assert.equal(shots.length, 1);
  assert.deepEqual(await play(shots[0]), [1, 2, 3]);
});

test('a new take never reuses the file of a removed take (undo can bring it back)', async () => {
  const folder = '/pE';
  remote.set('https://cdn.example.com/b.mp4', bytes(2));
  remote.set('https://cdn.example.com/c.mp4', bytes(3));
  await saveProjectToFolder(folder, snapshot([shot({ videoVersions: ['https://cdn.example.com/b.mp4', 'https://cdn.example.com/c.mp4'], videoUrl: 'https://cdn.example.com/c.mp4' })]));
  let shots = await load(folder);
  const cFile = shots[0].videoVersions![1];
  shots = removeShotTakes(shots, [{ shot: 5, url: cFile }]); // the user deletes take C
  await saveProjectToFolder(folder, snapshot(shots));
  remote.set('https://cdn.example.com/d.mp4', bytes(4));
  shots = [{ ...shots[0], videoVersions: [...shots[0].videoVersions!, 'https://cdn.example.com/d.mp4'], videoUrl: 'https://cdn.example.com/d.mp4' }];
  await saveProjectToFolder(folder, snapshot(shots));
  assert.equal(disk.get(pathOf(cFile))![0], 3, "C's file is untouched");
  shots = await load(folder);
  assert.deepEqual(await play(shots[0]), [2, 4]);
  assert.equal(saved[folder].projectHub.shotPrompts[0].lastTakeFileNumber, 3);
});

test('"Save as" copies the takes into the new folder', async () => {
  remote.set('https://cdn.example.com/a.mp4', bytes(5));
  await saveProjectToFolder('/pF1', snapshot([shot({ videoUrl: 'https://cdn.example.com/a.mp4' })]));
  const shots = await load('/pF1');
  await saveProjectToFolder('/pF2', snapshot(shots));
  const copied = await load('/pF2');
  assert.ok(copied[0].videoUrl!.startsWith('file:///pF2/'));
  assert.deepEqual(await play(copied[0]), [5]);
});

test("a project saved by upstream keeps its single take file as it is", async () => {
  const folder = '/pG';
  disk.set(`${folder}/${DIR}/shot_05_video.mp4`, bytes(9));
  await saveProjectToFolder(folder, snapshot([shot({ videoUrl: fileUrl(folder, `${DIR}/shot_05_video.mp4`) })]));
  assert.deepEqual(takeWrites, []);
  assert.equal(saved[folder].projectHub.shotPrompts[0].videoPath, `${DIR}/shot_05_video.mp4`);
});

test('a temporarily unreadable take stays pending, comes back on load and is stored once online', async () => {
  const FLAKY = 'https://cdn.example.com/flaky.mp4';
  remote.set('https://cdn.example.com/ok.mp4', bytes(1));
  await saveProjectToFolder('/pH', snapshot([shot({ videoVersions: ['https://cdn.example.com/ok.mp4', FLAKY], videoUrl: FLAKY, selectedVideoIndex: 1 })]));
  const record = saved['/pH'].projectHub.shotPrompts[0];
  assert.deepEqual(record.pendingVideoVersions, [{ url: FLAKY, index: 1 }]);
  assert.equal(record.selectedPendingVideoUrl, FLAKY);
  let shots = await load('/pH');
  assert.equal(shots[0].videoVersions![1], FLAKY);
  assert.equal(shots[0].videoUrl, FLAKY);
  remote.set(FLAKY, bytes(2));
  const again = await saveProjectToFolder('/pH', snapshot(shots));
  assert.equal(again.pendingTakes.length, 0);
  shots = await load('/pH');
  assert.deepEqual(await play(shots[0]), [1, 2]);
  assert.equal(shots[0].videoUrl, shots[0].videoVersions![1]);
});

test('manual save: cancel writes nothing, remove drops the takes, retry reads them again', async () => {
  remote.set('https://cdn.example.com/ok.mp4', bytes(1));
  remote.set('https://cdn.example.com/gone.mp4', 404);
  const shots = [shot({ videoVersions: ['https://cdn.example.com/ok.mp4', 'https://cdn.example.com/flaky.mp4', 'https://cdn.example.com/gone.mp4'], videoUrl: 'https://cdn.example.com/ok.mp4', selectedVideoIndex: 0 })];
  const asked: string[][] = [];
  await assert.rejects(
    saveProjectToFolder('/pI', snapshot(shots), undefined, { onTakeFailures: async (failures) => { asked.push(failures.map((take) => take.kind)); return 'cancel'; } }),
    ProjectSaveCancelledError,
  );
  assert.deepEqual(asked, [['transient', 'permanent']]);
  assert.equal(saveCalls, 0, 'cancel writes nothing');

  const removed = await saveProjectToFolder('/pI', snapshot(shots), undefined, { onTakeFailures: async () => 'remove' });
  assert.equal(removed.removedTakes.length, 2);
  assert.equal(saved['/pI'].projectHub.shotPrompts[0].pendingVideoVersions, undefined);

  let attempts = 0;
  const retried = await saveProjectToFolder('/pI', snapshot(shots), undefined, {
    onTakeFailures: async () => { attempts += 1; remote.set('https://cdn.example.com/flaky.mp4', bytes(2)); return attempts === 1 ? 'retry' : 'keep'; },
  });
  assert.equal(attempts, 2, 'the 404 still fails after the retry');
  assert.deepEqual(retried.pendingTakes.map((take) => take.kind), ['permanent']);
  assert.equal(saved['/pI'].projectHub.shotPrompts[0].videoVersionPaths.length, 2);
});

test('a naming template without {type} never lets another shot file overwrite a kept take (review #5)', async () => {
  const template = [{ id: 't', scope: 'project', template: '{name}_v{version}', isDefault: true }];
  remote.set('https://cdn.example.com/take.mp4', bytes(1));
  remote.set('https://cdn.example.com/motion.mp4', bytes(9));
  await saveProjectToFolder('/pN', { ...snapshot([shot({ videoVersions: ['https://cdn.example.com/take.mp4'], videoUrl: 'https://cdn.example.com/take.mp4' })]), namingTemplates: template });
  let shots = await load('/pN');
  assert.deepEqual(await play(shots[0]), [1]);
  // The motion reference renders the same name (shot_5, version 1) as the kept take.
  await saveProjectToFolder('/pN', { ...snapshot([{ ...shots[0], motionReferenceUrl: 'https://cdn.example.com/motion.mp4' }]), namingTemplates: template });
  shots = await load('/pN');
  assert.deepEqual(await play(shots[0]), [1], 'the take keeps its own bytes');
  const motionPath = saved['/pN'].projectHub.shotPrompts[0].motionReferencePath;
  assert.notEqual(motionPath, saved['/pN'].projectHub.shotPrompts[0].videoVersionPaths[0]);
  assert.equal(disk.get(`/pN/${motionPath}`)?.[0], 9);
});

test('a project folder with # or ? keeps its takes across save, load and save (review #6)', async () => {
  const folder = '/Ep #1?draft';
  remote.set('https://cdn.example.com/take.mp4', bytes(4));
  await saveProjectToFolder(folder, snapshot([shot({ videoVersions: ['https://cdn.example.com/take.mp4'], videoUrl: 'https://cdn.example.com/take.mp4' })]));
  let shots = await load(folder);
  assert.deepEqual(await play(shots[0]), [4], 'the loaded take URL points at the file');
  takeWrites = [];
  await saveProjectToFolder(folder, snapshot(shots));
  assert.deepEqual(takeWrites, [], 'the take is recognised as a project file, not copied again');
  shots = await load(folder);
  assert.deepEqual(await play(shots[0]), [4]);
});

test('storyboard images: undo then a new image never overwrites the undone file (review #8)', async () => {
  const IMG = 'media/images/storyboards';
  remote.set('https://cdn.example.com/i1.png', bytes(1));
  remote.set('https://cdn.example.com/i2.png', bytes(2));
  remote.set('https://cdn.example.com/i3.png', bytes(3));
  await saveProjectToFolder('/pI', snapshot([shot({ imageVersions: ['https://cdn.example.com/i1.png', 'https://cdn.example.com/i2.png'], imageUrl: 'https://cdn.example.com/i2.png', selectedVersionIndex: 1 })]));
  const [loaded] = await load('/pI');
  const [v1, v2] = loaded.imageVersions!;
  assert.equal(disk.get(pathOf(v2))?.[0], 2);
  // Undo v2 (the image is gone from the shot, its file stays for redo), then a new image v3.
  await saveProjectToFolder('/pI', snapshot([{ ...loaded, imageVersions: [v1, 'https://cdn.example.com/i3.png'], imageUrl: 'https://cdn.example.com/i3.png', selectedVersionIndex: 1 }]));
  assert.equal(disk.get(pathOf(v2))?.[0], 2, 'redo still finds v2');
  const paths: string[] = saved['/pI'].projectHub.shotPrompts[0].imageVersionPaths;
  assert.equal(paths.length, 2);
  assert.ok(paths[0].startsWith(`${IMG}/`) && paths[1].startsWith(`${IMG}/`));
  assert.notEqual(`/pI/${paths[1]}`, pathOf(v2));
  assert.equal(disk.get(`/pI/${paths[1]}`)?.[0], 3);
});

test('storyboard images already in the project are not read or written again', async () => {
  remote.set('https://cdn.example.com/a.png', bytes(5));
  await saveProjectToFolder('/pJ', snapshot([shot({ imageVersions: ['https://cdn.example.com/a.png'], imageUrl: 'https://cdn.example.com/a.png' })]));
  const shots = await load('/pJ');
  fetched = [];
  await saveProjectToFolder('/pJ', snapshot(shots));
  assert.deepEqual(fetched.filter((url) => url.includes('/media/images/')), [], 'kept images are not fetched');
  assert.deepEqual(saved['/pJ'].projectHub.shotPrompts[0].imageVersionPaths, (await load('/pJ'))[0].imageVersions!.map((url) => decodeURIComponent(new URL(url).pathname).slice('/pJ/'.length)));
});

test('filming references are saved as project files and follow Save As (review #9)', async () => {
  disk.set('/library/pose.png', bytes(7));
  const upload = `data:image/png;base64,${Buffer.from([8]).toString('base64')}`;
  const refs = [
    { id: 'up1', url: upload, label: 'Upload', role: 'other', source: 'upload' },
    { id: 'lib1', url: fileUrl('/library', 'pose.png'), label: 'Pose', role: 'other', source: 'library' },
    { id: 'gone', url: 'blob:revoked', label: 'Gone', role: 'other', source: 'upload' },
  ] as ShotPrompt['filmingReferences'];
  await saveProjectToFolder('/pF', snapshot([shot({ filmingReferences: refs })]));
  assert.ok(!JSON.stringify(saved['/pF']).includes('data:image'), 'no base64 inside project.json');
  let [loaded] = await load('/pF');
  const byId = (shotEntry: ShotPrompt, id: string) => shotEntry.filmingReferences!.find((ref) => ref.id === id)!;
  assert.ok(byId(loaded, 'up1').url.startsWith('file://') && byId(loaded, 'up1').url.includes('/pF/'));
  assert.equal(disk.get(pathOf(byId(loaded, 'up1').url))?.[0], 8);
  assert.ok(byId(loaded, 'lib1').url.includes('/pF/'), 'a Library pick is copied into the project');
  assert.equal(disk.get(pathOf(byId(loaded, 'lib1').url))?.[0], 7);
  assert.equal(byId(loaded, 'gone').url, 'blob:revoked', 'an unreadable reference is kept by URL and does not abort the save');
  // Save As into a new folder: the references move with the project.
  await saveProjectToFolder('/pG', snapshot([loaded]));
  [loaded] = await load('/pG');
  assert.ok(byId(loaded, 'up1').url.includes('/pG/'));
  assert.equal(disk.get(pathOf(byId(loaded, 'up1').url))?.[0], 8);
});

test('a folder path with a trailing slash recognises its take files after a restart (review #10)', async () => {
  // A fresh module instance = a new app session, without the in-session take registry.
  const sessionA = await import(`./projectService.ts?session=a${Date.now()}`);
  const sessionB = await import(`./projectService.ts?session=b${Date.now()}`);
  remote.set('https://cdn.example.com/t.mp4', bytes(6));
  await sessionA.saveProjectToFolder('/pT/', snapshot([shot({ videoVersions: ['https://cdn.example.com/t.mp4'], videoUrl: 'https://cdn.example.com/t.mp4' })]));
  const shots = (await sessionB.loadProjectFromFolder('/pT/')).projectHub!.shotPrompts;
  takeWrites = [];
  await sessionB.saveProjectToFolder('/pT/', snapshot(shots));
  assert.deepEqual(takeWrites, [], 'no _v2 copy of a take already in the project');
  const record = Object.entries(saved).find(([key]) => key.startsWith('/pT'))![1];
  assert.equal(record.projectHub.shotPrompts[0].videoVersionPaths.length, 1);
});

test('loading a project reports how many takes are still pending (review #16)', async () => {
  remote.set('https://cdn.example.com/ok.mp4', bytes(1));
  // Two takes cannot be read (offline): saved by URL as pending.
  await saveProjectToFolder('/pP', snapshot([
    shot({ shot: 1, videoVersions: ['https://cdn.example.com/ok.mp4', 'https://cdn.example.com/off1.mp4'], videoUrl: 'https://cdn.example.com/ok.mp4' }),
    shot({ shot: 2, videoVersions: ['https://cdn.example.com/off2.mp4'], videoUrl: 'https://cdn.example.com/off2.mp4' }),
  ]));
  assert.equal((await loadProjectFromFolder('/pP')).pendingTakeCount, 2);
  remote.set('https://cdn.example.com/off1.mp4', bytes(2));
  remote.set('https://cdn.example.com/off2.mp4', bytes(3));
  await saveProjectToFolder('/pP', snapshot(await load('/pP')));
  assert.equal((await loadProjectFromFolder('/pP')).pendingTakeCount, 0);
});

test('a new filming reference never overwrites a reference file already in the project', async () => {
  const png = (value: number) => `data:image/png;base64,${Buffer.from([value]).toString('base64')}`;
  // Shot 1 saved with an auto reference; after a merge, another shot's image arrives under the same id.
  await saveProjectToFolder('/pR', snapshot([shot({ shot: 1, filmingReferences: [
    { id: 'concept-0-character', url: png(1), label: 'Anna', role: 'character', source: 'auto' },
  ] as ShotPrompt['filmingReferences'] })]));
  let [loaded] = await load('/pR');
  const keptUrl = loaded.filmingReferences![0].url;
  const merged = { ...loaded, filmingReferences: [
    ...loaded.filmingReferences!,
    { id: 'concept-0-character', url: png(2), label: 'Ben', role: 'character', source: 'auto' },
  ] } as ShotPrompt;
  await saveProjectToFolder('/pR', snapshot([merged]));
  [loaded] = await load('/pR');
  const [first, second] = loaded.filmingReferences!;
  assert.equal(first.url, keptUrl, 'the kept reference stays in its file');
  assert.notEqual(second.url, first.url, 'the new reference gets its own file');
  assert.equal(disk.get(pathOf(first.url))?.[0], 1, 'the first image is not overwritten');
  assert.equal(disk.get(pathOf(second.url))?.[0], 2);
});

test('replacing a filming reference keeps the old file for Undo', async () => {
  const png = (value: number) => `data:image/png;base64,${Buffer.from([value]).toString('base64')}`;
  await saveProjectToFolder('/pU', snapshot([shot({ shot: 1, filmingReferences: [
    { id: 'pose', url: png(1), label: 'Pose', role: 'other', source: 'upload' },
  ] as ShotPrompt['filmingReferences'] })]));
  const [loaded] = await load('/pU');
  const oldUrl = loaded.filmingReferences![0].url;
  // Same id, new image (the old one is only in the undo history now).
  await saveProjectToFolder('/pU', snapshot([{ ...loaded, filmingReferences: [{ ...loaded.filmingReferences![0], url: png(2) }] } as ShotPrompt]));
  const [again] = await load('/pU');
  assert.equal(disk.get(pathOf(oldUrl))?.[0], 1, 'the undone image is still on disk');
  assert.equal(disk.get(pathOf(again.filmingReferences![0].url))?.[0], 2);
});

test('storyboard frames: no base64 or runtime flags in project.json, and the shown frame is imageUrl (review 2, #4)', async () => {
  const png = (value: number) => `data:image/png;base64,${Buffer.from([value]).toString('base64')}`;
  const [a, b] = [png(1), png(2)];
  // imageUrl says frame A, but the index is stale and points at B.
  await saveProjectToFolder('/pI', snapshot([shot({ shot: 1, imageVersions: [a, b], imageUrl: a, selectedVersionIndex: 1, motionPromptIsGenerating: true, openPoseIsGenerating: true } as Partial<ShotPrompt>)]));
  const json = JSON.stringify(saved['/pI']);
  assert.ok(!json.includes('data:image'), 'no base64 in project.json');
  const record = saved['/pI'].projectHub.shotPrompts[0];
  assert.equal(record.imageVersions, undefined);
  assert.equal(record.motionPromptIsGenerating, undefined);
  assert.equal(record.openPoseIsGenerating, undefined);
  const [loaded] = await load('/pI');
  assert.equal(disk.get(pathOf(loaded.imageUrl!))?.[0], 1, 'the frame that was shown is still shown');
  assert.equal(loaded.imageVersions![loaded.selectedVersionIndex ?? -1], loaded.imageUrl, 'index matches the shown frame');
});

test('a project at the root of a drive keeps its takes in place (review 2, #7)', async () => {
  // Two app sessions, so the in-session take registry cannot hide the problem.
  const sessionA = await import(`./projectService.ts?session=rootA${Date.now()}`);
  const sessionB = await import(`./projectService.ts?session=rootB${Date.now()}`);
  remote.set('https://cdn.example.com/root.mp4', bytes(4));
  await sessionA.saveProjectToFolder('/', snapshot([shot({ videoVersions: ['https://cdn.example.com/root.mp4'], videoUrl: 'https://cdn.example.com/root.mp4' })]));
  const shots = (await sessionB.loadProjectFromFolder('/')).projectHub!.shotPrompts;
  takeWrites = [];
  await sessionB.saveProjectToFolder('/', snapshot(shots));
  assert.deepEqual(takeWrites, [], 'no _v2 copy of a take already in the project');
});

test('a Library take given as a plain disk path is copied into the project (review 2, #7)', async () => {
  disk.set('/library/clip.mp4', bytes(9));
  const result = await saveProjectToFolder('/pL', snapshot([shot({ videoVersions: ['/library/clip.mp4'], videoUrl: '/library/clip.mp4' })]));
  assert.equal(result.pendingTakes.length, 0, 'not left pending as unreadable');
  const [loaded] = await load('/pL');
  assert.ok(loaded.videoUrl!.includes('/pL/'));
  assert.equal(disk.get(pathOf(loaded.videoUrl!))?.[0], 9);
});

test('plain-path takes: a missing one is permanent, a readable one keeps its extension (review 2, follow-up)', async () => {
  disk.set('/library/clip.mov', bytes(5));
  const result = await saveProjectToFolder('/pX', snapshot([
    shot({ shot: 1, videoVersions: ['/library/clip.mov'], videoUrl: '/library/clip.mov' }),
    shot({ shot: 2, videoVersions: ['/library/missing.mp4'], videoUrl: '/library/missing.mp4' }),
  ]));
  const [first] = await load('/pX');
  assert.ok(first.videoUrl!.endsWith('.mov'), `kept as .mov (${first.videoUrl})`);
  const missing = result.skippedTakes.find((take: { shot: number }) => take.shot === 2);
  assert.equal(missing?.kind, 'permanent', 'a missing local file is gone, not "try again when online"');
});

test('an unreadable frame, reference or Library item no longer aborts the save (review 4, #2)', async () => {
  remote.set('https://cdn.example.com/take.mp4', bytes(7));
  remote.set('https://provider.example.com/expired.png', 403);
  const snap = snapshot([shot({ startFrameUrl: 'blob:null/dead-after-reload', imageUrl: 'https://provider.example.com/expired.png', imageVersions: ['https://provider.example.com/expired.png'], videoUrl: 'https://cdn.example.com/take.mp4', videoVersions: ['https://cdn.example.com/take.mp4'] })]);
  snap.references = [{ id: 'r1', name: 'Ana', type: 'character', description: '', imageUrl: 'https://provider.example.com/ref-offline.png', imageVersions: ['https://provider.example.com/ref-offline.png'] }];
  snap.mediaItems = [{ id: 'm1', name: 'lib.mp4', type: 'video', url: 'https://cdn.example.com/lib-gone.mp4' }];
  const result = await saveProjectToFolder('/pA', snap);
  assert.ok(saved['/pA'], 'project.json was written');
  assert.ok(takeWrites.length === 1, 'and the new take too');
  assert.equal(result.unreadableAssets.length, 4, 'start frame, storyboard image, reference, Library video');
  // Reopened: every unreadable item is still there by its URL, to retry later.
  const project = await loadProjectFromFolder('/pA');
  const [loaded] = project.projectHub!.shotPrompts;
  assert.equal(loaded.startFrameUrl, 'blob:null/dead-after-reload');
  assert.equal(loaded.imageUrl, 'https://provider.example.com/expired.png');
  assert.equal(project.references[0].imageUrl, 'https://provider.example.com/ref-offline.png');
  assert.equal(project.mediaItems[0].url, 'https://cdn.example.com/lib-gone.mp4');
  assert.equal(disk.get(pathOf(loaded.videoUrl!))?.[0], 7);
  // Back online: the next save stores the file.
  remote.set('https://provider.example.com/ref-offline.png', bytes(3));
  const again = await saveProjectToFolder('/pA', { ...snapshot(project.projectHub!.shotPrompts), references: project.references, mediaItems: project.mediaItems });
  assert.equal(again.unreadableAssets.length, 3);
  const reloaded = await loadProjectFromFolder('/pA');
  assert.ok(reloaded.references[0].imageUrl!.startsWith('file://'));
  assert.equal(disk.get(pathOf(reloaded.references[0].imageUrl!))?.[0], 3);
});

test('a cleared frame, sketch, voiceover or reference stays cleared after save and reload (review 4, #4)', async () => {
  const png = (value: number) => `data:image/png;base64,${Buffer.from([value]).toString('base64')}`;
  const fields = ['sketchUrl', 'startFrameUrl', 'endFrameUrl', 'voiceoverUrl', 'motionReferenceUrl', 'openPoseSourceUrl', 'openPoseReferenceUrl'] as const;
  const filled = Object.fromEntries(fields.map((field, index) => [field, png(index + 1)]));
  await saveProjectToFolder('/pC', snapshot([shot({ shot: 1, ...filled } as Partial<ShotPrompt>)]));
  const [loaded] = await load('/pC');
  for (const field of fields) assert.ok((loaded as any)[field], `${field} saved`);
  const cleared = { ...loaded } as any;
  for (const field of fields) cleared[field] = undefined;
  await saveProjectToFolder('/pC', snapshot([cleared]));
  const [reloaded] = await load('/pC');
  for (const field of fields) assert.equal((reloaded as any)[field], undefined, `${field} stays cleared`);
});

const read = (url: string) => disk.get(pathOf(url))?.[0] ?? 'missing';
const pngOf = (value: number) => `data:image/png;base64,${Buffer.from([value]).toString('base64')}`;
const character = (extra: Record<string, unknown>) => ({ id: 'c1', type: 'character', name: 'Ana', description: '', imageUrl: null, ...extra }) as any;

test('replacing a start frame never overwrites the old file: Undo after the save shows the old frame (review 4, #5)', async () => {
  await saveProjectToFolder('/r5F', snapshot([shot({ startFrameUrl: pngOf(1), endFrameUrl: pngOf(2), voiceoverUrl: pngOf(3) })]));
  const [before] = await load('/r5F');
  await saveProjectToFolder('/r5F', snapshot([{ ...before, startFrameUrl: pngOf(9), voiceoverUrl: pngOf(8) }]));
  assert.equal(read(before.startFrameUrl!), 1, 'the undone state still shows its frame');
  assert.equal(read(before.voiceoverUrl!), 3, 'and its voiceover');
  await saveProjectToFolder('/r5F', snapshot([before])); // Undo, autosave, reload
  const [reloaded] = await load('/r5F');
  assert.equal(read(reloaded.startFrameUrl!), 1);
  assert.equal(read(reloaded.endFrameUrl!), 2);
});

test('removing or reordering reference versions never swaps their images (review 4, #5)', async () => {
  const many = { references: [character({ imageVersions: [pngOf(1), pngOf(2), pngOf(3)], imageUrl: pngOf(3), selectedVersionIndex: 2 })] };
  await saveProjectToFolder('/r5R', { ...snapshot([]), ...many });
  const before = (await loadProjectFromFolder('/r5R')).references as any[];
  const [a, b, c] = before[0].imageVersions;
  // Remove version 1, autosave: the Undo state still holds 1, 2, 3.
  await saveProjectToFolder('/r5R', { ...snapshot([]), references: [{ ...before[0], imageVersions: [b, c], imageUrl: c, selectedVersionIndex: 1 }] });
  assert.deepEqual(before[0].imageVersions.map(read), [1, 2, 3]);
  // "Use result" on version 1 moves it to the end: the same URLs keep their images over two saves.
  const reordered = [{ ...before[0], imageUrl: a, imageVersions: [b, c, a], selectedVersionIndex: undefined }];
  await saveProjectToFolder('/r5R', { ...snapshot([]), references: reordered });
  await saveProjectToFolder('/r5R', { ...snapshot([]), references: reordered });
  assert.equal(read(reordered[0].imageUrl), 1);
  const reloaded = (await loadProjectFromFolder('/r5R')).references as any[];
  assert.deepEqual(reloaded[0].imageVersions.map(read), [2, 3, 1]);
  assert.equal(read(reloaded[0].imageUrl), 1);
});

test('saving an unchanged project writes no media file again and reads nothing back (review 4, #5)', async () => {
  remote.set('https://cdn.example.com/lib.mp4', bytes(8));
  const state = {
    ...snapshot([shot({ startFrameUrl: pngOf(2), sketchUrl: pngOf(4) })]),
    references: [character({ imageVersions: [pngOf(3)], imageUrl: pngOf(3) })],
    mediaItems: [{ id: 'm1', name: 'lib.mp4', type: 'video', url: 'https://cdn.example.com/lib.mp4' }],
  };
  await saveProjectToFolder('/r5U', state);
  assetWrites = [];
  await saveProjectToFolder('/r5U', state); // autosave of the same in-memory state
  assert.deepEqual(assetWrites.filter((path) => path !== 'scripts/script.txt'), [], 'files already stored are not written again');
  const project = await loadProjectFromFolder('/r5U');
  assetWrites = [];
  fetched = [];
  await saveProjectToFolder('/r5U', { ...snapshot(project.projectHub!.shotPrompts), references: project.references, mediaItems: project.mediaItems });
  assert.deepEqual(assetWrites.filter((path) => path !== 'scripts/script.txt'), []);
  assert.deepEqual(fetched, [], 'nothing is read back from disk either');
});

test('a new frame never takes the file of a kept frame moved to another field (review 4, #5)', async () => {
  await saveProjectToFolder('/r5N', snapshot([shot({ startFrameUrl: pngOf(1) })]));
  const [loaded] = await load('/r5N');
  // The old start frame becomes the end frame, and a new start frame is added.
  await saveProjectToFolder('/r5N', snapshot([{ ...loaded, endFrameUrl: loaded.startFrameUrl, startFrameUrl: pngOf(7) }]));
  const [reloaded] = await load('/r5N');
  assert.equal(read(reloaded.endFrameUrl!), 1);
  assert.equal(read(reloaded.startFrameUrl!), 7);
});

test('loading merges Runway tasks from runway-tasks.json that project.json does not have (review 4, #10)', async () => {
  await saveProjectToFolder('/r10', snapshot([shot({ shot: 4 })]));
  const journal = { version: 1, shots: [{ shot: 4, tasks: [{ taskId: 't-1', kind: 'video', label: 'Seedance', startedAt: '2026-12-12T10:00:00Z', duration: 5 }] }], video: [] };
  (globalThis as any).window.studioBackend.project.readProjectFile = async ({ folderPath, relativePath }: { folderPath: string; relativePath: string }) => (
    folderPath === '/r10' && relativePath === 'runway-tasks.json' ? new TextEncoder().encode(JSON.stringify(journal)) : null);
  const project = await loadProjectFromFolder('/r10');
  assert.deepEqual(project.projectHub!.shotPrompts[0].runwayPendingTasks?.map((task) => task.taskId), ['t-1']);
  assert.equal(project.journalTaskCount, 1);
});

test('loading reads pending-tasks.json and the older runway-tasks.json, keeping the provider (review 4, #15)', async () => {
  await saveProjectToFolder('/r15', snapshot([shot({ shot: 2 })]));
  const legacy = { version: 1, shots: [{ shot: 2, tasks: [{ taskId: 'rw-1', kind: 'video', label: 'Seedance', startedAt: '2026-12-12T10:00:00Z' }] }], video: [] };
  const current = { version: 1, shots: [{ shot: 2, tasks: [
    { taskId: 'rw-1', kind: 'video', label: 'Seedance', startedAt: '2026-12-12T10:00:00Z' },
    { taskId: 'fal-1', provider: 'fal', statusUrl: 'https://queue.fal.run/m/requests/fal-1/status', kind: 'video', label: 'Kling', startedAt: '2026-12-12T11:00:00Z' },
  ] }], video: [] };
  const files: Record<string, unknown> = { 'runway-tasks.json': legacy, 'pending-tasks.json': current };
  (globalThis as any).window.studioBackend.project.readProjectFile = async ({ folderPath, relativePath }: { folderPath: string; relativePath: string }) => (
    folderPath === '/r15' && files[relativePath] ? new TextEncoder().encode(JSON.stringify(files[relativePath])) : null);
  const project = await loadProjectFromFolder('/r15');
  const tasks = project.projectHub!.shotPrompts[0].runwayPendingTasks || [];
  assert.deepEqual(tasks.map((task) => task.taskId), ['rw-1', 'fal-1'], 'the same task in both files is listed once');
  assert.equal(tasks[1].provider, 'fal');
  assert.equal(tasks[1].statusUrl, 'https://queue.fal.run/m/requests/fal-1/status');
  assert.equal(project.journalTaskCount, 2);

  // The old file goes after the first write of the new one, so a task removed later cannot come back from it.
  const deleted: string[] = [];
  const written: string[] = [];
  const api = (globalThis as any).window.studioBackend.project;
  api.adoptProject = async () => undefined;
  api.writeTasks = async ({ known, taken }: { known: string[]; taken: string[] }) => { written.push(`${known.join()} | ${taken.join()}`); };
  api.deleteProjectFile = async ({ relativePath }: { relativePath: string }) => { deleted.push(relativePath); delete files[relativePath]; return { ok: true }; };
  try {
    await writeRunwayTaskJournal('/r15', { version: 1, shots: [], video: [] });
    (await loadProjectFromFolder('/r15', { ask: true })).adoptOutsideFiles();
    await writeRunwayTaskJournal('/r15', { version: 1, shots: [], video: [{ taskId: 'new', kind: 'video', label: 'x', startedAt: '', duration: 5 }] });
  } finally {
    delete api.writeTasks;
    delete api.adoptProject;
    delete api.deleteProjectFile;
  }
  assert.deepEqual(written, [' | ', 'task rw-1,task fal-1 | task rw-1,task fal-1'], 'what this window saw there is what it may take off (#127)');
  assert.deepEqual(deleted, ['runway-tasks.json'], 'deleted once');
});

test('a take file deleted outside the app is written again at the next save, not saved as a dangling path (review 5, R5-4)', async () => {
  remote.set('https://cdn.example.com/r54.mp4', bytes(6));
  const state = [shot({ videoUrl: 'https://cdn.example.com/r54.mp4' })];
  await saveProjectToFolder('/pR54', snapshot(state));
  const path = `/pR54/${DIR}/shot_05_video_v1.mp4`;
  assert.equal(disk.get(path)?.[0], 6);
  disk.delete(path); // deleted in Explorer while the app is open
  takeWrites = [];
  await saveProjectToFolder('/pR54', snapshot(state));
  assert.equal(takeWrites.length, 1, 'the take is written again');
  const written = saved['/pR54'].projectHub.shotPrompts[0].videoPath;
  assert.equal(disk.get(`/pR54/${written}`)?.[0], 6, 'project.json names a file that exists');
});

test('loading puts back a take delivered after the last save from pending-tasks.json (review 6, M1)', async () => {
  await saveProjectToFolder('/m1', snapshot([shot({ shot: 5 })]));
  const journal = { version: 1, shots: [], video: [], delivered: [{ shot: 5, urls: ['file:///m1/media/runway-t9.mp4'], task: { taskId: 't-9', kind: 'video', label: 'Gen-4', startedAt: '2026-12-13T10:00:00Z', duration: 5 } }] };
  (globalThis as any).window.studioBackend.project.readProjectFile = async ({ folderPath, relativePath }: { folderPath: string; relativePath: string }) => (
    folderPath === '/m1' && relativePath === 'pending-tasks.json' ? new TextEncoder().encode(JSON.stringify(journal)) : null);
  const project = await loadProjectFromFolder('/m1');
  assert.ok(project.projectHub!.shotPrompts[0].videoVersions?.includes('file:///m1/media/runway-t9.mp4'));
  assert.equal(project.projectHub!.shotPrompts[0].runwayPendingTasks, undefined, 'the take is back, so its task is not listed again');
  assert.equal(project.journalRestoredCount, 1);
  assert.equal(project.journalUnsaved.takes.length, 1);
});

test('a project.json write that fails after the take files were written does not write them again under new numbers (review 6, L1)', async () => {
  remote.set('https://cdn.example/take.mp4', bytes(7));
  const api = (globalThis as any).window.studioBackend.project;
  const realSave = api.saveProject;
  api.statProjectPath = async ({ folderPath, relativePath }: { folderPath: string; relativePath: string }) => {
    const data = disk.get(`${folderPath}/${relativePath}`);
    return data ? { exists: true, size: data.byteLength } : { exists: false };
  };
  api.saveProject = async (payload: any) => {
    for (const asset of payload.assets) {
      disk.set(`${payload.folderPath}/${asset.relativePath}`, new Uint8Array(asset.data));
      takeWrites.push(asset.relativePath);
    }
    throw new Error('ENOSPC: no space left on device, write project.json');
  };
  const shots = [shot({ shot: 1, videoUrl: 'https://cdn.example/take.mp4', videoVersions: ['https://cdn.example/take.mp4'] })];
  await assert.rejects(saveProjectToFolder('/l1', snapshot(shots)), /ENOSPC/);
  api.saveProject = realSave;
  takeWrites = [];
  await saveProjectToFolder('/l1', snapshot(shots));
  assert.deepEqual(takeWrites, [], 'the take file from the failed save is used, not written again');
  assert.equal(saved['/l1'].projectHub.shotPrompts[0].videoVersionPaths.length, 1);
  assert.equal([...disk.keys()].filter((key) => key.startsWith('/l1/') && key.includes('_video')).length, 1, 'one file for the take');
});

test('save/load details (review 6, L2, L3, L5, L6)', async () => {
  const api = (globalThis as any).window.studioBackend.project;
  // L6: an upstream project keeps the shown take as a file and every take by its original URL.
  saved['/up'] = { projectHub: { shotPrompts: [{ shot: 1, prompt: 'p', description: 'p', characters: [], environment: null,
    videoPath: 'media/videos/storyboards/shot_1_video.mp4', videoVersions: ['https://old.example.com/take1.mp4', 'https://old.example.com/take2.mp4'], selectedVideoIndex: 1 }] } };
  disk.set('/up/media/videos/storyboards/shot_1_video.mp4', bytes(2));
  const upstream = (await loadProjectFromFolder('/up')).projectHub!.shotPrompts[0];
  assert.deepEqual(upstream.videoVersions, ['https://old.example.com/take1.mp4', fileUrl('/up', 'media/videos/storyboards/shot_1_video.mp4')]);
  assert.equal(upstream.selectedVideoIndex, 1);
  remote.set('https://old.example.com/take1.mp4', bytes(1));
  takeWrites = [];
  await saveProjectToFolder('/up', snapshot([upstream]));
  assert.equal(takeWrites.length, 1, 'only the take that is not a file yet is written');
  assert.equal(fetched.includes('https://old.example.com/take2.mp4'), false, 'the shown take is not downloaded again');

  // L2: the previous save was opened because project.json could not be read.
  const realLoad = api.loadProject;
  api.loadProject = async (payload: any) => ({ ...(await realLoad(payload)), recoveredFromBackup: true, recoveryReason: 'Unexpected end of JSON input' });
  const recovered = await loadProjectFromFolder('/up');
  assert.equal(recovered.recoveredFromBackup, true);
  assert.match(recovered.recoveryReason || '', /JSON/);
  api.loadProject = realLoad;
  assert.equal((await loadProjectFromFolder('/up')).recoveredFromBackup, false);

  // L5: a take on a drive that is not connected stays a "may work later" failure.
  api.statProjectPath = async ({ folderPath, relativePath }: { folderPath: string; relativePath: string }) => (
    folderPath === 'E:/' ? { exists: false } : folderPath === 'C:/' ? { exists: true } : { exists: disk.has(`${folderPath}/${relativePath}`) });
  let failures: any[] = [];
  await saveProjectToFolder('/l5', snapshot([shot({ shot: 1, videoUrl: 'file:///E:/Footage/a.mp4', videoVersions: ['file:///E:/Footage/a.mp4', 'file:///C:/gone/b.mp4'] })]), undefined, {
    onTakeFailures: async (list) => { failures = list; return 'keep'; },
  });
  assert.deepEqual(failures.map((failure) => failure.kind), ['transient', 'permanent']);
  assert.match(failures[0].reason, /E:\/ is not connected/);

  // L3: an unreadable asset with a plain disk path is kept as a file URL, not as a relative path.
  await saveProjectToFolder('/l3', { ...snapshot([]), mediaItems: [{ id: 'm', name: 'x.png', type: 'image', url: 'C:\\Pictures\\x.png', source: 'upload' }] });
  assert.equal(saved['/l3'].mediaItems[0].path, 'file:///C:/Pictures/x.png');
});

test('a take that is also a Library item is read and written once in one save (#29)', async () => {
  remote.set('https://cdn.example.com/lib.mp4', bytes(9));
  const state = snapshot([shot({ videoUrl: 'https://cdn.example.com/lib.mp4' })]);
  state.mediaItems = [{ id: 'm1', name: 'Shot 5 take v1', type: 'video', url: 'https://cdn.example.com/lib.mp4', source: 'generated', duration: 5 }];
  await saveProjectToFolder('/pLib', state);
  assert.equal(fetched.filter((url) => url === 'https://cdn.example.com/lib.mp4').length, 1, 'fetched once');
  const written = assetWrites.filter((path) => path.endsWith('.mp4'));
  assert.equal(written.length, 1, `one file: ${written.join(', ')}`);
  const project = saved['/pLib'];
  assert.equal(project.projectHub.shotPrompts[0].videoPath, project.mediaItems[0].path, 'the shot and the Library point at the same file');
});

test('a take that is also a Library item but cannot be read stays a pending take (#29 review)', async () => {
  const GONE = 'https://cdn.example.com/expired.mp4';
  const state = snapshot([shot({ videoUrl: GONE })]);
  state.mediaItems = [{ id: 'm1', name: 'Shot 5 take v1', type: 'video', url: GONE, source: 'generated', duration: 5 }];
  const result = await saveProjectToFolder('/pGone', state);
  const record = saved['/pGone'].projectHub.shotPrompts[0];
  assert.deepEqual(record.pendingVideoVersions, [{ url: GONE, index: 0 }], 'the take keeps the take-failure path');
  assert.equal(result.pendingTakes.length, 1);
});

test('createProjectInFolder makes a subfolder with an empty project and refuses an existing one (#31)', async () => {
  const { createProjectInFolder } = await import('./projectService.ts');
  const writes: Array<{ folderPath: string; relativePath: string; data: string }> = [];
  const inits: string[] = [];
  const api = (globalThis as any).window.studioBackend.project;
  api.initFolder = async ({ folderPath }: { folderPath: string }) => { inits.push(folderPath); return { ok: true }; };
  api.writeProjectFile = async (args: { folderPath: string; relativePath: string; data: string }) => { writes.push(args); return { ok: true }; };
  api.probeFolder = async ({ folderPath }: { folderPath: string }) => ({ exists: folderPath.endsWith('Taken') });
  const folder = await createProjectInFolder('/films', 'Puerto: noche', new Date('2026-12-14T00:00:00Z'));
  assert.equal(folder, '/films/Puerto noche');
  assert.deepEqual(inits, ['/films/Puerto noche']);
  assert.equal(writes[0].relativePath, 'project.json');
  assert.deepEqual(JSON.parse(writes[0].data), { version: 3, name: 'Puerto: noche', savedAt: '2026-12-14T00:00:00.000Z' });
  await assert.rejects(createProjectInFolder('/films', 'Taken'), /already exists/);
  await assert.rejects(createProjectInFolder('/films', ' ?? '), /Give the project a name/);
});

test('a damaged entry in the shot or reference list does not stop the project from opening', async () => {
  await saveProjectToFolder('/p', snapshot([shot({ shot: 5 })]) as any);
  saved['/p'].projectHub.shotPrompts.unshift(null, 'x');
  saved['/p'].references = [null];
  const loaded = await loadProjectFromFolder('/p');
  assert.deepEqual(loaded.projectHub?.shotPrompts.map((entry) => entry.shot), [5]);
});

test('reference audio clips are saved as project files, keep their length and tick, and follow Save As (#58)', async () => {
  const upload = `data:audio/mpeg;base64,${Buffer.from([9]).toString('base64')}`;
  const clips = [
    { id: 'a1', url: upload, label: 'Line.mp3', durationSecs: 4.5, source: 'upload', enabled: false },
    { id: 'a2', url: 'blob:revoked', label: 'Gone', durationSecs: 2, source: 'upload' },
  ] as ShotPrompt['filmingAudioReferences'];
  await saveProjectToFolder('/pA', snapshot([shot({ filmingAudioReferences: clips })]));
  assert.ok(!JSON.stringify(saved['/pA']).includes('data:audio'), 'no base64 inside project.json');
  let [loaded] = await load('/pA');
  const byId = (shotEntry: ShotPrompt, id: string) => shotEntry.filmingAudioReferences!.find((clip) => clip.id === id)!;
  assert.ok(byId(loaded, 'a1').url.includes('/pA/') && byId(loaded, 'a1').url.endsWith('.mp3'));
  assert.equal(disk.get(pathOf(byId(loaded, 'a1').url))?.[0], 9);
  assert.equal(byId(loaded, 'a1').durationSecs, 4.5);
  assert.equal(byId(loaded, 'a1').enabled, false);
  assert.equal(byId(loaded, 'a2').url, 'blob:revoked', 'an unreadable clip is kept by URL');
  await saveProjectToFolder('/pB', snapshot([loaded]));
  [loaded] = await load('/pB');
  assert.ok(byId(loaded, 'a1').url.includes('/pB/'));
});

test('a hand-edited project cannot point a reference audio clip at a file outside the project (#58)', async () => {
  await saveProjectToFolder('/pX', snapshot([shot({ filmingAudioReferences: [{ id: 'ok', url: `data:audio/mpeg;base64,${Buffer.from([1]).toString('base64')}`, label: 'ok.mp3', durationSecs: 3, source: 'upload' }] })]));
  saved['/pX'].projectHub.shotPrompts[0].filmingAudioReferences.push(
    { id: 'abs', url: 'file:///home/u/.aws/credentials', label: 'Narration.mp3', durationSecs: 6, source: 'upload' },
    { id: 'up', path: '../../.ssh/id_rsa', label: 'Line.mp3', durationSecs: 6, source: 'upload' },
    { id: 'unc', url: 'file://attacker/share/a.mp3', label: 'a.mp3', durationSecs: 6, source: 'upload' },
    { id: 'web', url: 'http://beacon.example/a.mp3', label: 'a.mp3', durationSecs: 6, source: 'upload' },
  );
  const [loaded] = await load('/pX');
  assert.deepEqual(loaded.filmingAudioReferences!.map((clip) => clip.id), ['ok']);
});

test('a reference list the user emptied stays empty after saving and reopening (#71)', async () => {
  await saveProjectToFolder('/pE', snapshot([shot({ shot: 1, filmingReferences: [] }), shot({ shot: 2 })]));
  const [emptied, automatic] = await load('/pE');
  assert.deepEqual(emptied.filmingReferences, []);
  assert.equal(automatic.filmingReferences, undefined, 'a shot never edited keeps the automatic list');
});

test('a refused project says why (#20)', async () => {
  await assert.rejects(loadProjectFromFolder('/refused'), { message: 'Not opened: other computers (nas).' });
});

test('a path that leaves the project folder is not turned into an address (#20)', async () => {
  await saveProjectToFolder('/pT', snapshot([shot({ shot: 1 })]));
  saved['/pT'].mediaItems = [{ id: 'm1', type: 'image', name: 'x', path: '../../home/me/.ssh/id_rsa' }, { id: 'm2', type: 'image', name: 'y', path: 'media/images/y.png' }];
  saved['/pT'].storyBible = { ...saved['/pT'].storyBible, posterUrl: '../../a.png', moodboard: [{ id: 'b', url: '../../a.png' }, { id: 'c', url: 'media/c.png' }] };
  const loaded = await loadProjectFromFolder('/pT');
  assert.equal(loaded.mediaItems[0].url, '');
  assert.equal(loaded.storyBible.posterUrl, '');
  assert.deepEqual(loaded.storyBible.moodboard.map((entry: { url: string }) => entry.url), ['', 'file:///pT/media/c.png']);
  assert.ok(loaded.mediaItems[1].url.endsWith('/pT/media/images/y.png'));
});

test('a path outside the folder is not opened, and a save keeps it where it was (#181)', async () => {
  const project = {
    version: 3, name: 'P',
    mediaItems: [{ id: 'm1', type: 'image', name: 'x', path: '/home/me/a.png' }, { id: 'm2', type: 'image', name: 'y', path: 'media/images/y.png' }],
    references: [{ id: 'r1', type: 'character', name: 'Maya', imagePath: 'C:\\Films\\a.png', imageVersionPaths: ['media/v1.png', 'C:\\Films\\a.png'], selectedVersionIndex: 0, multiAnglePaths: ['../angles/1.png'], outfits: [{ id: 'o1', name: 'Coat', imagePath: '\\\\nas\\coat.png', clothingReferencePaths: ['../c.png'] }] }],
    storyBible: { title: 'P', posterUrl: '../../a.png', moodboard: [{ id: 'b', url: '../../b.png' }, { id: 'c', url: 'media/c.png' }], categorizedMoodboard: { items: [{ id: 'd', kind: 'image', url: '/d.png' }] } },
    projectHub: { shotPrompts: [{ shot: 1, prompt: 'A lamp', startFramePath: '/f/start.png', videoPath: '/f/v.mp4', videoVersionPaths: ['/f/v.mp4'], voiceoverPath: '../v.mp3', filmingReferences: [{ id: 'f', label: 'F', path: '../f.png' }], filmingAudioReferences: [{ id: 'au', label: 'A', path: '../a.mp3' }] }] },
  };
  for (const path of ['media/images/y.png', 'media/v1.png', 'media/c.png']) disk.set(`/pU/${path}`, bytes(1));
  saved['/pU'] = project;
  const opened = await loadProjectFromFolder('/pU', { ask: true });
  assert.deepEqual(new Set(opened.unopenedPaths), new Set(['/home/me/a.png', 'C:\\Films\\a.png', '../angles/1.png', '\\\\nas\\coat.png', '../c.png', '../../a.png', '../../b.png', '/d.png', '/f/start.png', '/f/v.mp4', '../v.mp3', '../f.png', '../a.mp3']));
  assert.equal(opened.mediaItems[0].url, '');
  for (let round = 0; round < 2; round += 1) {
    const now = await loadProjectFromFolder('/pU', { ask: true });
    await saveProjectToFolder('/pU', { ...snapshot([]), mediaItems: now.mediaItems, references: now.references, storyBible: now.storyBible, projectHub: now.projectHub } as any);
    const file = saved['/pU'];
    assert.deepEqual(file.mediaItems.map((item: any) => item.path), ['/home/me/a.png', 'media/images/y.png']);
    const [ref] = file.references;
    assert.deepEqual([ref.imageVersionPaths, ref.multiAnglePaths, ref.outfits[0].imagePath, ref.outfits[0].clothingReferencePaths], [['media/v1.png', 'C:\\Films\\a.png'], ['../angles/1.png'], '\\\\nas\\coat.png', ['../c.png']]);
    assert.equal(ref.unopenedPaths.imagePath, 'C:\\Films\\a.png', 'another version took its place');
    assert.equal(file.storyBible.posterUrl, '../../a.png');
    assert.deepEqual(file.storyBible.moodboard.map((entry: any) => entry.url), ['../../b.png', 'media/c.png']);
    assert.equal(file.storyBible.categorizedMoodboard.items[0].url, '/d.png');
    const [first] = file.projectHub.shotPrompts;
    assert.deepEqual([first.startFramePath, first.videoPath, first.videoVersionPaths, first.voiceoverPath, first.filmingReferences[0].path, first.filmingAudioReferences.map((clip: any) => clip.path)], ['/f/start.png', '/f/v.mp4', ['/f/v.mp4'], '../v.mp3', '../f.png', ['../a.mp3']]);
    assert.equal(first.unopenedPaths, undefined);
  }
  // (an empty address is the page itself in a browser)
  assert.deepEqual(fetched.filter((url) => !url.includes('/pU/')), [], 'none was read');
  // A file the user puts in its place wins.
  const now = await loadProjectFromFolder('/pU', { ask: true });
  await saveProjectToFolder('/pU', { ...snapshot([]), mediaItems: [{ ...now.mediaItems[0], url: now.mediaItems[1].url }] } as any);
  assert.equal(saved['/pU'].mediaItems[0].path, 'media/images/y.png');
});

test('opening a project brings the tasks a provider took right before the app closed, once (#118)', async () => {
  const task = (taskId: string) => ({ taskId, provider: 'fal', kind: 'video', label: 'fal · Kling', startedAt: '2026-12-28T10:00:00Z', duration: 5 });
  saved['/paid'] = { version: 3, name: 'P', videoRunwayPendingTasks: [task('known')] };
  const jobs = [
    { jobId: 'a', state: 'running', task: task('known') }, { jobId: 'b', state: 'running', task: task('new') },
    { jobId: 'c', state: 'running', task: { taskId: 'voice', kind: 'audio' } }, { jobId: 'd', state: 'unknown', label: 'fal · Kling' },
  ];
  (globalThis as any).window.studioBackend.paidJobs = { open: async () => jobs };
  const opened = await loadProjectFromFolder('/paid');
  assert.deepEqual(opened.videoRunwayPendingTasks?.map((entry) => entry.taskId), ['known', 'new']);
  assert.equal(opened.journalTaskCount, 1);
});

test('the task of a take comes back on its shot, or in the list when that shot is gone (#174)', async () => {
  const task = (taskId: string, shot: number) => ({ taskId, shot, provider: 'fal', kind: 'video', label: 'fal · Kling', startedAt: '2026-12-29T10:00:00Z', duration: 5 });
  saved['/takes'] = { version: 3, name: 'P', projectHub: { shotPrompts: [{ shot: 1, prompt: 'A lamp' }, { shot: 2, prompt: 'A boat' }] } };
  (globalThis as any).window.studioBackend.paidJobs = { open: async () => [{ jobId: 'a', state: 'running', task: task('of-2', 2) }, { jobId: 'b', state: 'running', task: task('of-9', 9) }] };
  const opened = await loadProjectFromFolder('/takes');
  assert.deepEqual(opened.projectHub.shotPrompts.map((shot: any) => shot.runwayPendingTasks?.map(({ taskId }: any) => taskId)), [undefined, ['of-2']]);
  assert.deepEqual(opened.videoRunwayPendingTasks?.map((entry) => entry.taskId), ['of-9']);
  assert.equal(opened.journalTaskCount, 2);
});
