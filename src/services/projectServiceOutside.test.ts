// A project from someone else: its outside files, addresses, slow servers and cloud copy (#78).
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmOutsideFile, copyOutsideFiles, filesLeftOutside, forgetOutsideFiles, keepOutsideFiles, loadProjectFromFolder, mayLeadOutside, saveProjectToFolder } from './projectService.ts';
import { KEPT_KEY } from '../backend/providerKeys.ts';
import { collectAssetPathsFromProjectJson, copyEach } from './projectAssetService.ts';

/** What the app does: reads the project, and then it is the open one. */
const openProject = async (folder: string) => {
  const project = await loadProjectFromFolder(folder, { ask: true });
  project.adoptOutsideFiles();
  return project;
};

const disk = new Map<string, Uint8Array>();
let saved: Record<string, any> = {};
let writes: string[] = [];
let read: string[] = [];
let folders: string[] = [];
let answer: (url: string, init?: RequestInit) => Promise<Response>;
const realFetch = globalThis.fetch;
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);

beforeEach(() => {
  disk.clear(); saved = {}; folders = []; writes = []; read = [];
  answer = async () => new Response(png, { headers: { 'content-type': 'image/png' } });
  const api = new Proxy({
    saveProject: async ({ folderPath, project, assets }: any) => {
      for (const asset of assets) {
        if (asset.relativePath.startsWith('scripts/')) continue;
        disk.set(`${folderPath}/${asset.relativePath}`, new Uint8Array(asset.data));
        writes.push(asset.relativePath);
      }
      saved[folderPath] = JSON.parse(JSON.stringify(project));
    },
    loadProject: async ({ folderPath }: any) => ({ project: JSON.parse(JSON.stringify(saved[folderPath])) }),
    statProjectPath: async ({ folderPath, relativePath }: any) => ({ exists: disk.has(`${folderPath}/${relativePath}`) }),
    readProjectFile: async ({ folderPath, relativePath }: any) => (folders.push(folderPath), disk.get(`${folderPath}/${relativePath}`.replace(/\/{2,}/g, '/')) ?? null),
    readFile: async ({ filePath }: any) => { read.push(filePath); throw new Error('ENOENT'); },
  } as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (async () => ({})) });
  (globalThis as any).window = { studioBackend: { project: api } };
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    read.push(String(input));
    return answer(String(input), init);
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; delete (globalThis as any).window; forgetOutsideFiles(); });

const base = { storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' }, references: [], mediaItems: [], timelineClips: [], timelineTracks: [], waveformCache: {} };
const state = (project: any) => ({ ...base, ...project }) as any;
const media = (url: string, id = 'm1') => ({ id, name: `${id}.png`, type: 'image', url, source: 'upload' });
const addressesIn = (value: unknown) => [...JSON.stringify(value).matchAll(/"((?:file|http):[^"]+)"/g)].map((match) => match[1]);

/** A project.json with an outside address in every older field a save copies. */
const everyField = () => {
  let n = 0;
  const out = () => (n++ % 3 === 0 ? `http://127.0.0.1:8188/${n}.png` : `file:///home/me/${n}.png`);
  const project = {
    ...base,
    storyBible: { ...base.storyBible, posterUrl: out(), moodboard: [{ id: 'b', url: out() }], categorizedMoodboard: { categories: [], items: [{ id: 'c', categoryId: 'x', kind: 'image', url: out() }] } },
    mediaItems: [{ id: 'm1', name: 'a.png', type: 'image', source: 'upload', path: out() }],
    references: [{
      id: 'r', type: 'character', name: 'Bo', description: '', prompt: '', imagePath: out(), imageVersionPaths: [out(), out()], selectedVersionIndex: 0, multiAnglePaths: [out()], swimsuitBasePath: out(),
      outfits: [{ id: 'o', name: 'Coat', imagePath: out(), clothingReferencePaths: [out()], multiAnglePaths: [out()], garmentPieces: [{ id: 'g', name: 'Hat', imagePath: out(), referencePaths: [out()] }] }],
    }],
    projectHub: {
      shotPrompts: [
        { shot: 1, prompt: '', description: '', characters: [], environment: null, imageVersionPaths: [out(), out()], sketchPath: out(), startFramePath: out(), endFramePath: out(), voiceoverPath: out(), motionReferencePath: out(), openPoseSourcePath: out(), openPoseReferencePath: out(),
          contextReferences: [{ id: 'k', name: 'k', imagePath: out() }], filmingReferences: [{ id: 'f', label: 'f', url: out() }], pendingVideoVersions: [{ url: out(), index: 0 }, { url: out(), index: 1 }] },
        { shot: 2, prompt: '', description: '', characters: [], environment: null, videoVersions: ['/home/me/raw.mp4', ' file:///home/me/space.mp4', '../../home/me/up.mp4'] },
      ],
    },
    reviewData: { reviewSets: [], variants: [], comments: [], decisions: [], tasks: [], shotAnnotations: [{ id: 'n', shotNumber: 1, assetType: 'image', assetLabel: 'x', imagePath: out() }] },
  };
  return { project, count: n };
};

test('opening and saving a project never reads the outside files it names, in any field, and keeps them', async () => {
  const { project } = everyField();
  saved['/p'] = project;
  const opened = await openProject('/p');
  const result = await saveProjectToFolder('/p', state(opened));
  assert.deepEqual(read, []);
  assert.deepEqual(writes, []);
  assert.deepEqual([result.unreadableAssets, result.skippedTakes, result.pendingTakes], [[], [], []], 'nothing failed: they are left there on purpose');
  assert.equal(opened.pendingTakeCount, 0);
  const again = await openProject('/p');
  assert.deepEqual([...again.outsideFiles].sort(), [...opened.outsideFiles].sort());
  assert.equal(again.projectHub!.shotPrompts[1].videoVersions!.length, 3);
});

test('the user is told every outside file a save would copy, and only those', async () => {
  const { project, count } = everyField();
  (project as any).nodeGraph = { note: 'file:///home/me/not-copied.png' };
  saved['/p'] = project;
  const { outsideFiles } = await openProject('/p');
  assert.equal(outsideFiles.length, count + 3);
  assert.ok(!outsideFiles.some((url) => /not-copied/.test(url)));
  saved['/q'] = state({ mediaItems: [{ ...media(''), path: 'media/images/a.png' }, { ...media('', 'm2'), path: 'https://cdn.example.com/b.png' }] });
  assert.deepEqual((await openProject('/q')).outsideFiles, []);
});

test('the files the user wants in the project are copied by the next save', async () => {
  const { project, count } = everyField();
  project.projectHub.shotPrompts.pop();
  saved['/p'] = project;
  const opened = await openProject('/p');
  copyOutsideFiles(opened.outsideFiles);
  await saveProjectToFolder('/p', state(opened));
  assert.equal(writes.length, count);
  assert.deepEqual(addressesIn(saved['/p']), []);
});

test('removing failed takes keeps the ones left outside', async () => {
  saved['/p'] = state({ projectHub: { shotPrompts: [{ shot: 1, prompt: '', description: '', characters: [], environment: null, pendingVideoVersions: [{ url: 'file:///home/me/a.mp4', index: 0 }, { url: 'https://cdn.example.com/dead.mp4', index: 1 }] }] } });
  answer = async () => new Response('x', { status: 404 });
  const opened = await openProject('/p');
  assert.equal(opened.pendingTakeCount, 1);
  const { removedTakes } = await saveProjectToFolder('/p', state(opened), undefined, { onTakeFailures: async () => 'remove' });
  assert.deepEqual(removedTakes.map((take) => take.url), ['https://cdn.example.com/dead.mp4']);
  assert.deepEqual(saved['/p'].projectHub.shotPrompts[0].pendingVideoVersions.map((take: any) => take.url), ['file:///home/me/a.mp4']);
});

test('a public link that ends at a private address is not saved, in the older fields either', async () => {
  answer = async () => Object.defineProperty(new Response(png), 'url', { value: 'http://192.168.1.1/a.png' });
  const { unreadableAssets } = await saveProjectToFolder('/p', state({ mediaItems: [media('https://cdn.example.com/a.png')] }));
  assert.match(unreadableAssets[0].reason, /private address/);
  assert.deepEqual(writes, []);
});

/** Moves the fake clock while `work` waits for the network. */
const finish = async <T,>(clock: { tick: (ms: number) => void }, work: Promise<T>, step = 10_000) => {
  let done = false;
  const ended = work.finally(() => { done = true; });
  ended.catch(() => undefined);
  let elapsed = 0;
  while (!done) {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    if (done) break;
    assert.ok(elapsed < 2 * 3_600_000, 'the save never ended');
    clock.tick(step);
    elapsed += step;
  }
  return { result: await ended, elapsed };
};
const never = (init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));

test('a server that never answers holds the save a minute, not once per file', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  answer = async (url, init) => (url.includes('slow') ? never(init) : new Response(png));
  const items = [media('https://slow.example.com/1.png'), media('https://slow.example.com/2.png', 'm2'), media('https://cdn.example.com/3.png', 'm3')];
  const { result, elapsed } = await finish(t.mock.timers, saveProjectToFolder('/p', state({ mediaItems: items })));
  assert.ok(elapsed <= 70_000, `${elapsed}`);
  assert.deepEqual(result.unreadableAssets.map((asset) => asset.url), items.slice(0, 2).map((item) => item.url));
  assert.equal(saved['/p'].mediaItems[0].path, items[0].url, 'kept, for the next save');
  assert.equal(writes.length, 1);
});

test('a server that sends a few bytes now and then is stopped; a slow but steady one is not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const drip = (bytes: number, chunks: number, init?: RequestInit) => {
    let sent = 0;
    return new Response(new ReadableStream({
      start: (output) => { init?.signal?.addEventListener('abort', () => output.error(init.signal!.reason)); },
      pull: async (output) => {
        if (sent++ >= chunks) { output.close(); return; }
        await new Promise((resolve) => { setTimeout(resolve, 30_000); });
        if (!init?.signal?.aborted) output.enqueue(new Uint8Array(bytes));
      },
    }));
  };
  answer = async (url, init) => (url.includes('drip') ? drip(1, Infinity, init) : drip(100_000, 10, init));
  const { result } = await finish(t.mock.timers, saveProjectToFolder('/p', state({ mediaItems: [media('https://drip.example.com/1.png'), media('https://steady.example.com/2.png', 'm2')] })));
  assert.deepEqual(result.unreadableAssets.map((asset) => asset.url), ['https://drip.example.com/1.png']);
  assert.equal(disk.get(`/p/${writes[0]}`)?.length, 1_000_000);
});

test('a file over the size limit is refused before it is downloaded', async () => {
  answer = async () => new Response(png, { headers: { 'content-length': String(3 * 1024 ** 3) } });
  const { unreadableAssets } = await saveProjectToFolder('/p', state({ mediaItems: [media('https://cdn.example.com/a.png')] }));
  assert.match(unreadableAssets[0].reason, /1 GB/);
});

test('the cloud copy takes only media files of the project, from every field', () => {
  const bad = ['project.json', 'pending-tasks.json', '../secret.png', 'media/../../secret.png', '/etc/passwd', 'C:\\x.png', 'media/a/.env', 'media/up/project.json', 'media\\..\\x.png', 'file:///x.png', 'media/x'];
  const project = {
    storyBible: { posterUrl: 'media/p.png', categorizedMoodboard: { items: [null, { url: 'media/c.png' }] } },
    mediaItems: [...bad, 'media/m.mp4'].map((path) => ({ path })),
    references: [{ imagePath: 'project.json', swimsuitBasePath: 'media/s.png', outfits: [{ imagePath: 'media/o.png', garmentPieces: [{ imagePath: 'media/g.png', referencePaths: ['media/gr.png'] }] }] }],
    projectHub: { shotPrompts: [{ videoPath: '../take.mp4', imageVersionPaths: 'x', filmingReferences: [{ path: 'media/f.png' }], filmingAudioReferences: [{ path: 'media/a.mp3' }] }] },
  };
  assert.deepEqual(collectAssetPathsFromProjectJson(JSON.stringify(project)).sort(), ['a.mp3', 'c.png', 'f.png', 'g.png', 'gr.png', 'm.mp4', 'o.png', 'p.png', 's.png'].map((name) => `media/${name}`));
  assert.deepEqual(collectAssetPathsFromProjectJson('null'), []);
});

test('one file that fails does not stop the cloud copy; a lost connection does', async () => {
  const done: string[] = [];
  const copy = async (path: string) => {
    if (path.startsWith('bad')) throw new Error("no");
    if (path.startsWith('gone')) return 'missing';
    done.push(path);
  };
  assert.deepEqual(await copyEach(['bad', 'a', 'gone', 'b'], copy, 2), { failed: [{ path: 'bad', reason: 'no' }, { path: 'gone', reason: 'missing' }], left: 0 });
  assert.deepEqual(done, ['a', 'b']);
  assert.equal((await copyEach(['bad1', 'bad2', 'c', 'd'], copy, 2)).left, 2);
  assert.equal((await copyEach(['gone1', 'gone2', 'gone3', 'e'], copy, 2)).left, 0, 'files missing here say nothing about the connection');
  assert.equal((await copyEach(['bad1', 'bad2', 'f'], copy)).left, 0);
});

test('an address a collaborator hides in another field first is still not read', async () => {
  saved['/p'] = state({});
  await openProject('/p');
  const secret = 'file:///home/me/tax.pdf';
  const tracks = [{ id: 't', type: 'video', name: secret }];
  keepOutsideFiles({ tracks }, {});
  const shots = [{ shot: 1, prompt: '', description: '', characters: [], environment: null, videoUrl: secret }];
  keepOutsideFiles({ tracks, shots }, { timelineTracks: tracks });
  const { outsideFiles } = await saveProjectToFolder('/p', state({ timelineTracks: tracks, projectHub: { shotPrompts: shots } }));
  assert.deepEqual([read, writes], [[], []]);
  assert.deepEqual(outsideFiles, [secret], 'the save says so, and the app asks');
});

test('a file picked later that the project names elsewhere is not left out in silence', async () => {
  saved['/p'] = state({ mediaItems: [{ ...media(''), path: 'media/images/a.png', sourceUrl: 'file:///footage/clip.mov' }] });
  const opened = await openProject('/p');
  assert.deepEqual(opened.outsideFiles, []);
  const next = state({ ...opened, mediaItems: [...opened.mediaItems, media('file:///footage/clip.mov', 'm2')] });
  assert.deepEqual((await saveProjectToFolder('/p', next)).outsideFiles, ['file:///footage/clip.mov']);
  copyOutsideFiles(['file:///footage/clip.mov']);
  assert.deepEqual((await saveProjectToFolder('/p', next)).outsideFiles, []);
  assert.equal(writes.length, 1);
});

test('Save as does not follow a link of the project that leaves its folder', async () => {
  saved['/p'] = state({ mediaItems: [{ ...media(''), path: 'media/images/hero.png' }] });
  const opened = await openProject('/p');
  (globalThis as any).window.studioBackend.project.readProjectFile = async () => { throw new Error('media/images/hero.png is a link to a file outside the project folder.'); };
  const { unreadableAssets } = await saveProjectToFolder('/copy', state(opened));
  assert.match(unreadableAssets[0].reason, /outside the project folder/);
  assert.deepEqual([read, writes], [[], []], 'nor by another way');
});

test('a save that starts over after another project was opened keeps its own limits', async () => {
  saved['/p'] = state({ projectHub: { shotPrompts: [{ shot: 1, prompt: '', description: '', characters: [], environment: null, sketchPath: 'file:///home/me/secret.png', pendingVideoVersions: [{ url: 'https://cdn.example.com/dead.mp4', index: 0 }] }] } });
  saved['/other'] = state({});
  answer = async () => new Response('x', { status: 404 });
  const opened = await openProject('/p');
  let asked = 0;
  await saveProjectToFolder('/p', state(opened), undefined, { onTakeFailures: async () => {
    if (asked++) return 'keep';
    await openProject('/other');
    return 'retry';
  } });
  assert.ok(!read.some((url) => /secret/.test(url)));
});

test('a Library item another project keeps outside its folder is confirmed with its address', async () => {
  const url = 'file:///home/me/private.mov';
  saved['/lib'] = state({ mediaItems: [{ ...media(''), path: url }] });
  await loadProjectFromFolder('/lib');
  const questions: string[] = [];
  let yes = false;
  (globalThis as any).window.confirm = (text: string) => { questions.push(text); return yes; };
  assert.equal(confirmOutsideFile('file:///home/me/mine.mov'), true);
  assert.equal(confirmOutsideFile(url), false);
  yes = true;
  assert.equal(confirmOutsideFile(url), true);
  assert.equal(confirmOutsideFile(url), true);
  assert.equal(questions.length, 2);
  assert.ok(questions[0].includes(url));
});

test('many slow servers do not hold the save one after another', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  answer = async (_url, init) => never(init);
  const items = Array.from({ length: 30 }, (_, i) => media(`https://a${i}.example.com/x.png`, `m${i}`));
  const { result, elapsed } = await finish(t.mock.timers, saveProjectToFolder('/p', state({ mediaItems: items })));
  assert.equal(result.unreadableAssets.length, 30);
  assert.ok(elapsed <= 200_000, `${elapsed}`);
});

test('downloads that are cut count for the limit of the save too', async () => {
  answer = async () => {
    let sent = 0;
    return new Response(new ReadableStream({ pull: (output) => { if (sent++ < 4) output.enqueue(new Uint8Array(100 * 1024 ** 2)); else output.error(new Error('cut')); } }, { highWaterMark: 0 }));
  };
  const items = Array.from({ length: 6 }, (_, i) => media(`https://cdn.example.com/${i}.png`, `m${i}`));
  const { unreadableAssets } = await saveProjectToFolder('/p', state({ mediaItems: items }));
  assert.equal(unreadableAssets.filter((asset) => asset.reason === 'cut').length, 2);
  assert.ok(unreadableAssets.slice(2).every((asset) => /1 GB/.test(asset.reason)), JSON.stringify(unreadableAssets));
});

test('an item picked from another project that is outside its folder is asked about, and stays accepted', async () => {
  const url = 'file:///home/me/tax.png';
  saved['/lib2'] = state({ mediaItems: [{ ...media(''), path: url }] });
  saved['/p'] = state({});
  await openProject('/p');
  await loadProjectFromFolder('/lib2');
  const next = state({ mediaItems: [media(url)] });
  assert.deepEqual((await saveProjectToFolder('/p', next)).outsideFiles, [url]);
  assert.deepEqual(read, []);
  copyOutsideFiles([url]);
  await loadProjectFromFolder('/lib2'); // the Library is read again
  assert.deepEqual((await saveProjectToFolder('/p', next)).outsideFiles, []);
  assert.equal(writes.length, 1);
});

test('files of a Library project are read through its folder, so its links are checked', async () => {
  disk.set('/lib3/media/images/hero.png', png);
  saved['/lib3'] = state({ mediaItems: [{ ...media(''), path: 'media/images/hero.png' }] });
  const { mediaItems } = await loadProjectFromFolder('/lib3');
  folders = [];
  await saveProjectToFolder('/p', state({ mediaItems }));
  assert.ok(folders.includes('/lib3'));
  assert.deepEqual(read, []);
  assert.equal(writes.length, 1);
});

test('a name ending in .json does not make a file the app refuses to write', async () => {
  await saveProjectToFolder('/p', state({ mediaItems: [{ ...media('https://cdn.example.com/a'), name: 'notes.json' }], projectHub: { shotPrompts: [{ shot: 1, prompt: '', description: '', characters: [], environment: null, videoUrl: 'https://cdn.example.com/t.json' }] } }));
  assert.equal(writes.length, 2);
  assert.ok(writes.every((path) => !/\.json$/.test(path)), writes.join());
});

test('dead links do not keep the takes after them from being saved', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  answer = async (url, init) => (/dead/.test(url) ? never(init) : new Response(png));
  const items = Array.from({ length: 5 }, (_, i) => media(`https://dead${i}.example.com/x.png`, `m${i}`));
  const project = state({ mediaItems: [...items, media('https://ok.example.com/z.png', 'z')], projectHub: { shotPrompts: [{ shot: 1, prompt: '', description: '', characters: [], environment: null, videoUrl: 'https://cdn.example.com/take.mp4' }] } });
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  assert.equal(writes.filter((path) => /video/.test(path)).length, 1, 'the take has its own time');
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  assert.equal(writes.length, 2, 'the next save skips the ones that were slow and reaches the last item');
});

test('a collaborator cannot use an address of my texts, or where a clip came from, to have the file read', async () => {
  const raw = 'file:///home/me/raw.mov';
  saved['/p'] = state({});
  await openProject('/p');
  const mine = 'file:///home/me/mine.mov';
  const shots = [raw, mine].map((videoUrl, i) => ({ shot: i + 1, prompt: '', description: '', characters: [], environment: null, videoUrl }));
  keepOutsideFiles({ shots }, { storyBible: { script: raw }, mediaItems: [{ ...media('file:///p/media/a.mp4'), sourceUrl: raw }], shotPrompts: [{ videoVersions: [mine] }] });
  await saveProjectToFolder('/p', state({ projectHub: { shotPrompts: shots } }));
  assert.ok(!read.some((url) => /raw/.test(url)));
  assert.equal(writes.length, 1);
});

test('Save as with a media folder linked to another disk never suggests removing takes, and copies them when accepted', async () => {
  const shots = [{ shot: 1, prompt: '', description: '', characters: [], environment: null, videoVersionPaths: ['media/videos/storyboards/a.mp4'], videoPath: 'media/videos/storyboards/a.mp4' }];
  saved['/linked'] = state({ projectHub: { shotPrompts: shots } });
  const opened = await openProject('/linked');
  (globalThis as any).window.studioBackend.project.readProjectFile = async ({ relativePath }: any) => { throw new Error(`${relativePath} is a link to a file outside the project folder.`); };
  let kinds: string[] = [];
  await saveProjectToFolder('/copy2', state(opened), undefined, { onTakeFailures: async (failures) => { kinds = failures.map((failure) => failure.kind); return 'keep'; } });
  assert.deepEqual(kinds, ['transient']);
  const copy = await openProject('/copy2');
  assert.deepEqual(copy.outsideFiles, ['file:///linked/media/videos/storyboards/a.mp4']);
  copyOutsideFiles(copy.outsideFiles);
  await saveProjectToFolder('/copy2', state(copy));
  assert.equal(writes.length, 1);
});

test('a project that is read but not opened leaves the open one as it was (#80)', async () => {
  const url = 'file:///home/me/mine.png';
  saved['/p'] = state({ mediaItems: [{ ...media(''), path: url }] });
  saved['/other'] = state({});
  const opened = await openProject('/p');
  const next = await loadProjectFromFolder('/other', { ask: true }); // damaged further on, or no longer wanted
  assert.deepEqual((await saveProjectToFolder('/p', state(opened))).outsideFiles, [url]);
  assert.deepEqual(read, []);
  next.adoptOutsideFiles();
  assert.deepEqual((await saveProjectToFolder('/other', state(opened))).outsideFiles, []);
});

test('links that failed before do not use up the time of new files, and leave their turn to each other (#80)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const tries: string[] = [];
  let recovered = false;
  answer = async (url, init) => {
    tries.push(new URL(url).host.split('.')[0]);
    return /gone/.test(url) || (/back/.test(url) && !recovered) ? never(init) : new Response(png);
  };
  const gone = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => media(`https://gone${from + i}.example.com/x.png`, `g${from + i}`));
  const save = async (items: any[]) => {
    tries.length = 0;
    const { result } = await finish(t.mock.timers, saveProjectToFolder('/p', state({ mediaItems: items })));
    return result.unreadableAssets.map((asset) => asset.url);
  };
  const back = media('https://back.example.com/x.png', 'back');
  await save(gone(0, 3));
  t.mock.timers.tick(11 * 60_000); // the first ones may be tried again
  const failed = await save([...gone(0, 3), back, media('https://new.example.com/n.png', 'n')]);
  assert.ok(tries.includes('new'), 'after three dead links and one more');
  assert.ok(!failed.includes('https://new.example.com/n.png'));
  recovered = true;
  t.mock.timers.tick(11 * 60_000);
  assert.ok(!(await save([...gone(0, 3), back])).includes(back.url), 'one that works again gets its turn');
});

test('an image has a smaller limit than a video (#80)', async () => {
  const size = String(300 * 1024 ** 2);
  answer = async (url) => new Response(png, { headers: { 'content-type': /mp4/.test(url) ? 'video/mp4' : 'image/png', 'content-length': size } });
  const { unreadableAssets } = await saveProjectToFolder('/p', state({ mediaItems: [media('https://cdn.example.com/big.png'), { ...media('https://cdn.example.com/big.mp4', 'v'), type: 'video' }] }));
  assert.deepEqual(unreadableAssets.map((asset) => [asset.url, asset.reason]), [['https://cdn.example.com/big.png', 'This image is larger than 200 MB.']]);
});

test('a dead link does not keep the other files of its server from being saved (#80)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  answer = async (url, init) => (/dead/.test(url) ? never(init) : new Response(png));
  const project = state({ mediaItems: [media('https://one.example.com/dead.png'), media('https://one.example.com/good.png', 'm2')] });
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  assert.equal(writes.length, 0, 'it waits: the server may be the one that is down');
  t.mock.timers.tick(11 * 60_000);
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  t.mock.timers.tick(11 * 60_000);
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  assert.equal(writes.length, 1);
});

test('an image is recognised also when its server does not say what it sends (#80)', async () => {
  answer = async () => new Response(new ReadableStream({ start: (output) => { output.enqueue(png.slice(0, 2)); output.enqueue(png.slice(2)); for (let i = 0; i < 3; i += 1) output.enqueue(new Uint8Array(100 * 1024 ** 2)); output.close(); } }));
  const { unreadableAssets } = await saveProjectToFolder('/p', state({ mediaItems: [media('https://cdn.example.com/signed')] }));
  assert.match(unreadableAssets[0].reason, /larger than 200 MB/);
});

test('a link that keeps failing does not stop its server for the rest, however far apart the saves are (#80)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  answer = async (url, init) => (/dead/.test(url) ? never(init) : new Response(png));
  const project = state({ mediaItems: [media('https://two.example.com/dead.png'), media('https://two.example.com/good.png', 'm2')] });
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  t.mock.timers.tick(24 * 3_600_000);
  await finish(t.mock.timers, saveProjectToFolder('/p', project));
  assert.equal(writes.length, 1);
});

test('before an agent works in a project, what it keeps outside is known without naming any file (#80)', async () => {
  saved['/p'] = { name: 'P', version: 1, ...base, mediaItems: [{ id: 'm', name: 'a', type: 'image', source: 'upload', path: 'file:///home/me/tax.png' }, { id: 'n', name: 'b', type: 'image', source: 'upload', path: 'https://example.com/b.png' }], projectHub: { shotPrompts: [{ id: 's', shot: 1, prompt: 'A man / a dog', imageVersionPaths: ['file:///home/me/id.png'], videoVersions: ['../../home/me/a.mp4', '\x01file:///home/me/b.mp4', '%2e%2E/%2e./me/c.mp4'] }] } };
  await openProject('/p');
  assert.deepEqual(filesLeftOutside().sort(), ['\x01file:///home/me/b.mp4', '%2e%2E/%2e./me/c.mp4', '../../home/me/a.mp4', 'file:///home/me/id.png', 'file:///home/me/tax.png']);
  await loadProjectFromFolder('/p'); // as the Library reads another project
  saved['/q'] = { name: 'Q', version: 1, ...base, mediaItems: [{ id: 'o', name: 'c', type: 'image', source: 'upload', path: 'file:///home/me/other.png' }] };
  await loadProjectFromFolder('/q');
  assert.equal(filesLeftOutside().includes('file:///home/me/other.png'), false);
  assert.equal(filesLeftOutside({ withLibrary: true }).includes('file:///home/me/other.png'), true);
  saved['/p'].mediaItems[1].path = 'file:///home/me/new.png';
  await loadProjectFromFolder('/p'); // as the check for changes reads the open one
  assert.equal(filesLeftOutside({ withLibrary: true }).includes('file:///home/me/new.png'), false, 'it is not one of the Library (#87)');
  copyOutsideFiles(['file:///home/me/tax.png']);
  assert.equal(filesLeftOutside().includes('file:///home/me/tax.png'), false);
});

test('files of a folder with links that lead outside are asked about before an agent, and saved as always (#82)', async () => {
  const api = (globalThis as any).window.studioBackend.project;
  saved['/work/film'] = { ...base, mediaItems: [{ ...media('x'), url: undefined, path: 'media/cover.png' }] };
  disk.set('/work/film/media/cover.png', png);
  const url = 'file:///work/film/media/cover.png';
  await openProject('/work/film');
  assert.deepEqual(filesLeftOutside(), [], 'without links nothing is asked');
  (globalThis as any).window.studioBackend.project = new Proxy(api, { get: (target, key) => (key === 'loadProject' ? async (payload: any) => ({ ...(await target.loadProject(payload)), hasLinksOutside: true }) : target[key]) });
  const project = await openProject('/work/film');
  assert.deepEqual(filesLeftOutside(), [url]);
  assert.equal(mayLeadOutside(url), true);
  assert.deepEqual(project.outsideFiles, [], 'a media folder on another disk is still part of the project');
  keepOutsideFiles({ mediaItems: [media('file:///work/film/media/sent.png')] }, {});
  assert.equal(mayLeadOutside('file:///work/film/media/sent.png'), true, 'also one from a collaborator');
  forgetOutsideFiles();
  assert.deepEqual(filesLeftOutside(), []);
});

test('a picture whose address asks for a key of the user is not loaded, however it is written (#269)', async () => {
  const host = 'https://generativelanguage.googleapis.com/v1beta/files/a:download';
  const encoded = encodeURIComponent(KEPT_KEY);
  const addresses = [`${host}?key=${KEPT_KEY}`, `${host}?key=${encoded}`, `${host}?x=%ZZ&key=${encoded}`, `${host}?key=studio-\tserver:keeps-\nthis-key`, `${host}?key=studio-server%3\tAkeeps-this-key`];
  await saveProjectToFolder('/p', state({ mediaItems: [...addresses, `${host}?x=%ZZ`].map((url, index) => media(url, `m${index}`)) })).catch(() => undefined);
  assert.deepEqual(read.filter((url) => url.startsWith('https:')), [`${host}?x=%ZZ`]);
});
