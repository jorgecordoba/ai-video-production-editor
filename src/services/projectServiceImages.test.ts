// Marketing, sheet, creature and age images are files of the project, not text inside project.json (#77).
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepOutsideFiles, loadProjectFromFolder, saveProjectToFolder } from './projectService.ts';
import { collectAssetPathsFromProjectJson } from './projectAssetService.ts';

/** What the app does: reads the project, and then it is the open one. */
const openProject = async (folder: string) => {
  const project = await loadProjectFromFolder(folder, { ask: true });
  project.adoptOutsideFiles();
  return project;
};

const disk = new Map<string, Uint8Array>();
const live = new Map<string, Uint8Array>();
let saved: Record<string, any> = {};
let writes: string[] = [];
let fetched: string[] = [];
const realFetch = globalThis.fetch;
const image = (value: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, value]);
const png = (value: number) => `data:image/png;base64,${Buffer.from(image(value)).toString('base64')}`;

beforeEach(() => {
  disk.clear(); live.clear(); saved = {}; writes = []; fetched = [];
  const api = new Proxy({
    saveProject: async ({ folderPath, project, assets }: any) => {
      for (const asset of assets) {
        assert.ok(!disk.has(`${folderPath}/${asset.relativePath}`), `${asset.relativePath} was written over`);
        disk.set(`${folderPath}/${asset.relativePath}`, new Uint8Array(asset.data));
        if (!asset.relativePath.startsWith('scripts/')) writes.push(asset.relativePath); else disk.delete(`${folderPath}/${asset.relativePath}`);
      }
      saved[folderPath] = JSON.parse(JSON.stringify(project));
      return { ok: true };
    },
    loadProject: async ({ folderPath }: any) => ({ project: JSON.parse(JSON.stringify(saved[folderPath])) }),
    statProjectPath: async ({ folderPath, relativePath }: any) => ({ exists: disk.has(`${folderPath}/${relativePath}`) }),
    readProjectFile: async ({ folderPath, relativePath }: any) => disk.get(`${folderPath}/${relativePath}`.replace(/\/{2,}/g, '/')) ?? null,
    readFile: async ({ filePath }: any) => { const data = disk.get(filePath); if (!data) throw new Error('ENOENT'); return data; },
  } as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (async () => ({})) });
  (globalThis as any).window = { studioBackend: { project: api } };
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    fetched.push(url);
    if (url.startsWith('data:')) return realFetch(url);
    const data = url.startsWith('file:') ? disk.get(decodeURIComponent(new URL(url).pathname)) : live.get(url);
    if (!data) throw new TypeError('Failed to fetch');
    return new Response(data, { headers: { 'content-type': 'image/png' } });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; delete (globalThis as any).window; });

const snapshot = (reference: object, storyBible: object = {}) => ({
  storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '', ...storyBible },
  references: [{ id: 'r1', type: 'character', name: 'Gorlak', description: '', prompt: '', imageUrl: null, ...reference }],
  mediaItems: [], timelineClips: [], timelineTracks: [], waveformCache: {},
}) as any;
const byteOf = (url?: string | null) => (url?.startsWith('file:') ? disk.get(decodeURIComponent(new URL(url).pathname))?.[4] : url);

const everyImage = () => {
  live.set('blob:x/1', image(20));
  live.set('https://cdn/1.png', image(21));
  return snapshot({
    characterSheetUrl: png(2), characterSheetVersions: [png(1), png(2)],
    scaleReferenceUrl: png(3), turnaroundUrls: { front: png(4), back: png(5) },
    expressionSet: [{ id: 'e1', label: 'Angry', url: png(6) }, { id: 'e2', label: 'Empty', url: '' }],
    materialSwatches: [{ id: 'm1', label: 'Fur', url: png(7) }],
    ageVariants: [{ id: 'a1', label: 'Old', age: 70, imageUrl: 'blob:x/1', imageVersions: ['blob:x/1'] }, { id: 'a2', label: 'Todo', age: 40 }],
    creature: { concept: 'bear', clayUrl: png(8), claySheetUrl: png(9), faceUrl: 'https://cdn/1.png', finalUrl: png(10), materials: [{ id: 'c1', part: 'horn', material: 'bone', url: png(11) }, { id: 'c2', part: 'x', material: 'y' }] },
  }, {
    extraAssets: { assets: [{ id: 'p1', category: 'poster', name: 'Poster', createdAt: '', imageUrl: png(12), imageVersions: [png(12), png(13)], selectedVersionIndex: 0 }] },
    styleReferences: [{ id: 's1', url: png(14), source: 'upload' }],
  });
};

test('every kind of image is saved as one file and comes back', async () => {
  const state = everyImage();
  const result = await saveProjectToFolder('/i1', state);
  assert.deepEqual(result.unreadableAssets, []);
  assert.doesNotMatch(JSON.stringify(saved['/i1']), /data:image|blob:|https:/);
  assert.equal(writes.length, 16);

  const project = await loadProjectFromFolder('/i1');
  const ref = project.references[0] as any;
  assert.deepEqual(ref.characterSheetVersions.map(byteOf), [1, 2]);
  assert.equal(ref.characterSheetUrl, ref.characterSheetVersions[1]);
  assert.deepEqual([ref.scaleReferenceUrl, ref.turnaroundUrls.front, ref.turnaroundUrls.back, ref.expressionSet[0].url, ref.materialSwatches[0].url].map(byteOf), [3, 4, 5, 6, 7]);
  assert.equal(ref.expressionSet[1].url, '');
  assert.deepEqual([ref.ageVariants[0].imageUrl, ref.ageVariants[0].imageVersions[0]].map(byteOf), [20, 20]);
  assert.equal(ref.ageVariants[1].age, 40);
  const { creature } = ref;
  assert.deepEqual([creature.clayUrl, creature.claySheetUrl, creature.faceUrl, creature.finalUrl, creature.materials[0].url].map(byteOf), [8, 9, 21, 10, 11]);
  assert.equal(creature.concept, 'bear');
  assert.equal(creature.materials.length, 2);
  const [asset] = project.storyBible.extraAssets!.assets;
  assert.deepEqual(asset.imageVersions!.map(byteOf), [12, 13]);
  assert.equal(asset.imageUrl, asset.imageVersions![0]);
  assert.equal(asset.selectedVersionIndex, 0);
  assert.equal(byteOf(project.storyBible.styleReferences![0].url), 14);

  // The cloud copy takes the same files.
  assert.deepEqual(collectAssetPathsFromProjectJson(JSON.stringify(saved['/i1'])).sort(), [...writes].sort());
});

test('saving again writes and downloads nothing, before and after opening it again', async () => {
  const state = everyImage();
  await saveProjectToFolder('/i2', state);
  writes = []; fetched = [];
  await saveProjectToFolder('/i2', state);
  const project = await loadProjectFromFolder('/i2');
  await saveProjectToFolder('/i2', { ...state, ...project, references: project.references, storyBible: project.storyBible } as any);
  assert.deepEqual(writes, []);
  assert.deepEqual(fetched, []);
});

test('a file that is not an image is not copied into the project', async () => {
  disk.set('/home/me/tax.pdf', new TextEncoder().encode('%PDF-1.7'));
  live.set('https://cdn/login', new TextEncoder().encode('<!DOCTYPE html><html><svg></svg></html>'));
  live.set('https://cdn/logo', new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="x"></svg>'));
  const result = await saveProjectToFolder('/i8', snapshot({ characterSheetUrl: 'file:///home/me/tax.pdf', creature: { clayUrl: 'https://cdn/login', faceUrl: 'https://cdn/logo' } }));
  assert.deepEqual(result.unreadableAssets.map((asset) => asset.url), ['file:///home/me/tax.pdf', 'https://cdn/login']);
  assert.equal(writes.length, 1);
  assert.equal(saved['/i8'].references[0].characterSheetUrl, 'file:///home/me/tax.pdf');
});

test('an opened project cannot make a save copy outside files or contact private addresses', async () => {
  disk.set('/home/me/photo.png', image(1));
  disk.set('/outside.png', image(2));
  live.set('http://127.0.0.1:8188/view.png', image(3));
  live.set('https://cdn.example.com/ok.png', image(4));
  await saveProjectToFolder('/i10', snapshot({}));
  const outside = ['file:///home/me/photo.png', 'file:///i10/media/../../outside.png', 'http://127.0.0.1:8188/view.png'];
  saved['/i10'].references[0].characterSheetVersions = [...outside, 'https://cdn.example.com/ok.png'];
  const project = await openProject('/i10');
  fetched = [];
  const result = await saveProjectToFolder('/i10', { ...snapshot({}), references: project.references } as any);
  const sheets = saved['/i10'].references[0].characterSheetVersions;
  assert.deepEqual(sheets.slice(0, 3), outside, 'still shown from where they are');
  assert.match(sheets[3], /^media\/images\//);
  assert.deepEqual(fetched, ['https://cdn.example.com/ok.png']);
  assert.deepEqual(result.unreadableAssets, []);
  // The user's own pick in this session is copied.
  disk.set('/home/me/picked.png', image(5));
  await saveProjectToFolder('/i10', snapshot({ scaleReferenceUrl: 'file:///home/me/picked.png' }));
  assert.match(saved['/i10'].references[0].scaleReferenceUrl, /^media\//);
});

test('what one project keeps outside does not limit the next one', async () => {
  disk.set('/library/portrait.png', image(1));
  await saveProjectToFolder('/i13', snapshot({}));
  saved['/i13'].references[0].scaleReferenceUrl = 'file:///library/portrait.png';
  await saveProjectToFolder('/i14', snapshot({ characterSheetUrl: png(2) }));
  saved['/i13'].references[0].characterSheetUrl = `file:///i14/${saved['/i14'].references[0].characterSheetUrl}`;
  await openProject('/i13');
  await loadProjectFromFolder('/i14'); // read for the Library: the open project keeps its limits
  await saveProjectToFolder('/i13', snapshot({ scaleReferenceUrl: 'file:///library/portrait.png' }));
  assert.equal(saved['/i13'].references[0].scaleReferenceUrl, 'file:///library/portrait.png');
  const project = await openProject('/i14');
  await saveProjectToFolder('/i15', { ...snapshot({}), references: [{ ...project.references[0], scaleReferenceUrl: 'file:///library/portrait.png' }] } as any);
  assert.match(saved['/i15'].references[0].scaleReferenceUrl, /^media/);
  assert.match(saved['/i15'].references[0].characterSheetUrl, /^media/);
});

test('a failed open, or one during a save, keeps the limits of the open project', async () => {
  disk.set('/private.png', image(1));
  await saveProjectToFolder('/i17', snapshot({}));
  saved['/i17'].references[0].scaleReferenceUrl = 'file:///private.png';
  saved['/good'] = { ...saved['/i17'], references: [] };
  const project = await openProject('/i17');
  await assert.rejects(openProject('/missing'));
  const state = { ...snapshot({}), references: project.references } as any;
  await saveProjectToFolder('/i17', state);
  assert.equal(saved['/i17'].references[0].scaleReferenceUrl, 'file:///private.png');
  const saving = saveProjectToFolder('/i17', state);
  await openProject('/good');
  await saving;
  assert.equal(saved['/i17'].references[0].scaleReferenceUrl, 'file:///private.png');
  assert.deepEqual(writes, []);
});

test('images named by an incoming update are not read from this computer; my own still are', async () => {
  disk.set('/private.png', image(1)); disk.set('/mine.png', image(2));
  const burst = (...urls: string[]) => [{ shot: 1, prompt: '', description: '', characters: [], environment: null, burstFrame: { prompt: 'x', references: urls.map((imageUrl, i) => ({ id: `${i}`, name: 'r', source: 'upload', imageUrl })) } }] as any;
  const incoming = burst('file:///private.png', 'http://127.0.0.1:8188/a.png', 'file:///mine.png', png(3));
  await openProject((await saveProjectToFolder('/i18', snapshot({})), '/i18'));
  keepOutsideFiles(incoming, burst('file:///mine.png'));
  fetched = [];
  await saveProjectToFolder('/i18', { ...snapshot({}), projectHub: { shotPrompts: incoming } } as any);
  assert.equal(writes.length, 2);
  assert.ok(!fetched.some((url) => /private|127/.test(url)), fetched.join());
});

test('a public link that leads to a private address is refused', async () => {
  const plain = globalThis.fetch;
  globalThis.fetch = (async () => Object.defineProperty(new Response(image(1)), 'url', { value: 'http://127.0.0.1:8188/a.png' })) as typeof fetch;
  const result = await saveProjectToFolder('/i19', snapshot({ scaleReferenceUrl: 'https://cdn.example.com/a.png' }));
  globalThis.fetch = plain;
  assert.equal(result.unreadableAssets.length, 1);
  assert.equal(writes.length, 0);
});

test('an angle inside project.json is never swapped, nor an outside one let in by its place', async () => {
  disk.set('/outside.png', image(9));
  await saveProjectToFolder('/i16', snapshot({ multiAngleUrls: [png(1), png(2)] }));
  const ref = saved['/i16'].references[0];
  ref.multiAngleMeta = [{ id: 'b', label: 'Back', url: png(2) }, { id: 'f', label: 'Front', url: png(1) }];
  assert.deepEqual(((await loadProjectFromFolder('/i16')).references[0] as any).multiAngleMeta.map((meta: any) => meta.url), [png(2), png(1)]);
  ref.multiAngleMeta = [{ id: 'x', url: 'blob:dead' }];
  ref.multiAnglePaths = ['file:///outside.png'];
  const project = await openProject('/i16');
  await saveProjectToFolder('/i16', { ...snapshot({}), references: [{ ...project.references[0], multiAngleUrls: undefined }] } as any);
  assert.equal(saved['/i16'].references[0].multiAngleMeta[0].url, 'file:///outside.png');
});

test('the cloud copy takes only media files and survives damaged entries', () => {
  const raw = { storyBible: { extraAssets: 'x' }, references: [null, { creature: 'bad', turnaroundUrls: 'bad', characterSheetVersions: ['project.json', 'media/../project.json', 'media/./a.png', 'media\\a.png', 'media/a.png:s', '.', 'media/images/a.png'] }] };
  assert.deepEqual(collectAssetPathsFromProjectJson(JSON.stringify(raw)), ['media/images/a.png']);
});

test('angle views and burst references share the files of the project; older ones get theirs back', async () => {
  const angles = { multiAngleUrls: ['blob:x/a', 'blob:x/b'], multiAngleMeta: [{ id: 'a', label: 'Left', yaw: -90, url: 'blob:x/a' }, { id: 'b', label: 'Right', yaw: 90, url: 'blob:x/b' }] };
  live.set('blob:x/a', image(1)); live.set('blob:x/b', image(2));
  const state = snapshot({ ...angles, outfits: [{ id: 'o1', name: 'Coat', prompt: '', ...angles }] });
  state.projectHub = { shotPrompts: [{ shot: 5, prompt: '', description: '', characters: [], environment: null, burstFrame: { prompt: 'x', references: [{ id: 'q', name: 'Left', source: 'concept', imageUrl: 'blob:x/a' }, { id: 'u', name: 'Up', source: 'upload', imageUrl: png(3) }] } }] };
  await saveProjectToFolder('/i11', state);
  assert.equal(writes.length, 3, 'one file per image');
  assert.doesNotMatch(JSON.stringify(saved['/i11']), /blob:|data:image/);
  assert.deepEqual(collectAssetPathsFromProjectJson(JSON.stringify(saved['/i11'])).sort(), [...writes].sort());
  const check = async () => {
    const project = await loadProjectFromFolder('/i11');
    for (const item of [project.references[0], project.references[0].outfits![0]] as any[]) {
      assert.deepEqual(item.multiAngleMeta.map((meta: any) => [meta.label, meta.url]), [['Left', item.multiAngleUrls[0]], ['Right', item.multiAngleUrls[1]]]);
      assert.deepEqual(item.multiAngleUrls.map(byteOf), [1, 2]);
    }
    return project;
  };
  const project = await check();
  assert.deepEqual(project.projectHub!.shotPrompts[0].burstFrame!.references!.map((ref) => byteOf(ref.imageUrl)), [1, 3]);
  // As saved before #77: the second address is dead.
  for (const item of [saved['/i11'].references[0], saved['/i11'].references[0].outfits[0]]) item.multiAngleMeta.forEach((meta: any, i: number) => { meta.url = i ? 'https://cdn/expired.png' : 'blob:file:///dead'; });
  await check();
});

test('files are named after what they really are', async () => {
  const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
  const kinds: Record<string, string | null> = {
    '\xFF\xD8\xFF\xE0': 'jpg', 'RIFF\x01\x02\x03\x04WEBP': 'webp', '\0\0\0\x20ftypavif': 'avif', 'GIF89a': 'gif', '\xEF\xBB\xBF<svg xmlns="x"/>': 'svg',
    [`<!-- ${'x'.repeat(3000)} --><svg/>`]: 'svg',
    'BM;name;price': null, '<!-- status --><html><svg></svg></html>': null, '<?xml version="1.0"?><html><svg/></html>': null, '': null,
  };
  for (const [index, [content, ext]] of Object.entries(kinds).entries()) {
    writes = [];
    live.set(`https://cdn/${index}`, bytes(content)); // always served as image/png
    await saveProjectToFolder(`/k${index}`, snapshot({ scaleReferenceUrl: `https://cdn/${index}` }));
    assert.equal(writes[0]?.split('.').pop() ?? null, ext, content);
  }
});

test('the marked version is the one shown when its image is gone', async () => {
  await saveProjectToFolder('/i12', snapshot({}));
  saved['/i12'].storyBible.extraAssets = { assets: [{ id: 'p', name: 'P', category: 'poster', createdAt: '', imageUrl: 'blob:file:///dead', imageVersions: [png(1), png(2)], selectedVersionIndex: 0 }] };
  const [asset] = (await loadProjectFromFolder('/i12')).storyBible.extraAssets!.assets;
  assert.deepEqual([asset.imageUrl, asset.selectedVersionIndex], [png(2), 1]);
});

test('entries without a usable name or id do not stop the save', async () => {
  await saveProjectToFolder('/i9', snapshot({ name: 7, ageVariants: [{ id: 3, age: 9, imageUrl: png(1) }], creature: { clayUrl: png(2), materials: [{ url: png(3) }] } }, {
    extraAssets: { assets: [{ name: 12, imageUrl: png(4) }] }, styleReferences: [{ url: png(5), label: {} }],
  }));
  assert.equal(writes.length, 5);
});

test('an image two characters share is one file', async () => {
  live.set('https://cdn/scale.png', image(5));
  const state = snapshot({ scaleReferenceUrl: 'https://cdn/scale.png' });
  state.references.push({ ...state.references[0], id: 'r2', name: 'Other' });
  await saveProjectToFolder('/i6', state);
  assert.equal(writes.length, 1);
  assert.equal(fetched.filter((url) => url.startsWith('https:')).length, 1);
  assert.equal(saved['/i6'].references[0].scaleReferenceUrl, saved['/i6'].references[1].scaleReferenceUrl);
});

test('a dead sheet in use gives way to the last one left; a sheet turned off stays off', async () => {
  await saveProjectToFolder('/i7', snapshot({ characterSheetVersions: [png(1), png(2)] }));
  assert.equal(((await loadProjectFromFolder('/i7')).references[0] as any).characterSheetUrl, undefined);
  Object.assign(saved['/i7'].references[0], { characterSheetUrl: 'blob:file:///dead', characterSheetVersions: [png(1), 'blob:file:///dead'] });
  assert.equal(((await loadProjectFromFolder('/i7')).references[0] as any).characterSheetUrl, png(1));
});

test('saved to another folder, the copy has its own files', async () => {
  await saveProjectToFolder('/i3', everyImage());
  const project = await loadProjectFromFolder('/i3');
  await saveProjectToFolder('/copy', { ...everyImage(), references: project.references, storyBible: project.storyBible } as any);
  const copy = await loadProjectFromFolder('/copy');
  assert.match((copy.references[0] as any).creature.finalUrl, /^file:\/\/\/copy\//);
  assert.equal(byteOf((copy.references[0] as any).creature.finalUrl), 10);
});

test('an expired link does not stop the save and keeps its place', async () => {
  const result = await saveProjectToFolder('/i4', snapshot({ creature: { clayUrl: 'https://cdn/gone.png', finalUrl: png(1) } }));
  assert.deepEqual(result.unreadableAssets.map((asset) => asset.url), ['https://cdn/gone.png']);
  assert.equal(saved['/i4'].references[0].creature.clayUrl, 'https://cdn/gone.png');
  const ref = (await loadProjectFromFolder('/i4')).references[0] as any;
  assert.equal(ref.creature.clayUrl, 'https://cdn/gone.png');
  assert.equal(byteOf(ref.creature.finalUrl), 1);
});

test('an older project opens: images inside project.json stay, dead and unsafe addresses go', async () => {
  await saveProjectToFolder('/i5', snapshot({}));
  Object.assign(saved['/i5'].references[0], {
    characterSheetUrl: 'blob:file:///dead', characterSheetVersions: ['blob:file:///dead'],
    creature: { clayUrl: png(1), faceUrl: '../../etc/passwd', materials: [null, { id: 'c1', part: 'a', material: 'b', url: 'blob:file:///dead' }] },
    ageVariants: 'damaged',
  });
  saved['/i5'].storyBible.extraAssets = { assets: [null, { id: 'p1', name: 'Poster', category: 'poster', createdAt: '', imageUrl: 'blob:file:///dead', imageVersions: [png(1), png(2), 'blob:file:///dead'], selectedVersionIndex: 2 }] };
  const project = await loadProjectFromFolder('/i5');
  const ref = project.references[0] as any;
  assert.equal(ref.characterSheetUrl, undefined);
  assert.deepEqual(ref.characterSheetVersions, []);
  assert.equal(ref.creature.clayUrl, png(1));
  assert.equal(ref.creature.faceUrl, undefined);
  assert.deepEqual(ref.creature.materials, [{ id: 'c1', part: 'a', material: 'b' }].map((item) => ({ ...item, url: undefined })));
  assert.deepEqual(ref.ageVariants, []);
  const [asset] = project.storyBible.extraAssets!.assets;
  assert.deepEqual(asset.imageVersions, [png(1), png(2)]);
  assert.equal(asset.imageUrl, png(2), 'the last image left is shown');
  assert.equal(asset.selectedVersionIndex, 1);
  // The next save moves them out of project.json.
  await saveProjectToFolder('/i5', { ...snapshot({}), references: project.references, storyBible: project.storyBible } as any);
  assert.doesNotMatch(JSON.stringify(saved['/i5']), /data:image|blob:/);
});

test('a save too large for one request sends the files first, and project.json with none of them (#158)', async () => {
  const api = (globalThis as any).window.studioBackend.project;
  const sent: Array<[string, number]> = [];
  const large = (size: number) => { const blob = new Blob([image(1)], { type: 'image/png' }); Object.defineProperty(blob, 'size', { value: size }); return blob; };
  (globalThis as any).window.studioBackend = { project: new Proxy(api, { get: (target, key) => (key === 'saveFiles' ? async ({ assets }: any) => { sent.push(['files', assets.length]); return { ok: true }; } : key === 'saveProject' ? async ({ folderPath, project, assets }: any) => { sent.push(['project', assets.filter(({ data }: any) => data instanceof Blob).length]); saved[folderPath] = project; return { ok: true }; } : target[key]) }) };
  const sizes = new Map([['blob:a', 200], ['blob:b', 200], ['blob:c', 200], ['blob:huge', 3000]].map(([url, mb]) => [url as string, (mb as number) * 1024 * 1024]));
  globalThis.fetch = (async (url: string) => ({ ok: true, blob: async () => large(sizes.get(String(url))!) })) as any;
  const result = await saveProjectToFolder('/big', snapshot({ characterSheetVersions: [...sizes.keys()] }));
  assert.deepEqual(sent.map(([kind]) => kind).at(-1), 'project');
  assert.equal(sent.filter(([kind]) => kind === 'files').length, 2, 'never more than 256 MB in one');
  assert.deepEqual(result.unreadableAssets.map(({ url, reason }) => [url, /2\.0 GB at most/.test(reason)]), [['blob:huge', true]]);
});
