// A project saved by another version loses nothing when this one opens and saves it (#95).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { loadProjectFromFolder, saveProjectToFolder } from '../services/projectService.ts';
import { getAffectedShotNumbers } from '../services/reviewLogic.ts';
import { prepareOpenedProject, type OpenedProjectDefaults } from './openedProject.ts';
import { graphToShow, savedGraphEdge, savedGraphNode } from './savedNodeGraph.ts';
// @ts-expect-error a plain script, shared with the E2E tests
import { FIXTURES } from '../../tests/fixtures/make-projects.mjs';

type Json = Record<string, any>;
let saved: Record<string, Json> = {};
let disk = new Map<string, Uint8Array>();
let written: string[] = [];
const realFetch = globalThis.fetch;

const defaults = {
  storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
  collaboration: { collaborators: [], chatThreads: [], meetingLinks: [], storageLinks: [] },
  sync: { rootPath: '', autoSync: true }, tracks: [], usageLedger: { entries: [] },
  costSettings: { currency: 'USD', usdToEurRate: 0.9, visibility: { artist: true, director: true }, rates: [], extraLineItems: [], invoiceNotes: '' },
} as unknown as OpenedProjectDefaults;

beforeEach(() => {
  saved = {}; disk = new Map(); written = [];
  const api = new Proxy({
    saveProject: async ({ folderPath, project, assets }: any) => {
      for (const asset of assets) if (asset.relativePath !== 'scripts/script.txt') { written.push(asset.relativePath); disk.set(`${folderPath}/${asset.relativePath}`, new Uint8Array(asset.data)); }
      saved[folderPath] = JSON.parse(JSON.stringify(project));
      return { ok: true };
    },
    loadProject: async ({ folderPath }: any) => ({ project: JSON.parse(JSON.stringify(saved[folderPath])) }),
    statProjectPath: async ({ folderPath, relativePath }: any) => ({ exists: disk.has(`${folderPath}/${relativePath}`) }),
    readProjectFile: async ({ folderPath, relativePath }: any) => disk.get(`${folderPath}/${relativePath}`.replace(/\/{2,}/g, '/')) ?? null,
    readFile: async ({ filePath }: any) => { const data = disk.get(filePath); if (!data) throw new Error('ENOENT'); return data; },
  } as Json, { get: (target, key) => target[key as string] ?? (async () => ({})) });
  (globalThis as any).window = { electron: { project: api } };
  globalThis.fetch = (async (input: string | URL) => {
    const data = String(input).startsWith('file:') ? disk.get(decodeURIComponent(new URL(String(input)).pathname)) : undefined;
    if (!data) throw new TypeError('Failed to fetch');
    return new Response(data as BodyInit, { headers: { 'content-type': 'image/png' } });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; delete (globalThis as any).window; });

const put = (folder: string, make: (project: Json) => void = () => undefined) => {
  const { files, project } = FIXTURES.legacy();
  for (const [name, data] of Object.entries(files)) disk.set(`${folder}/${name}`, new Uint8Array(data as Uint8Array));
  make(project);
  saved[folder] = JSON.parse(JSON.stringify(project));
  return saved[folder];
};
/** What the app does with a project between opening and saving it, without an edit. */
const openAndSave = async (from: string, to = from) => {
  const project = await loadProjectFromFolder(from, { ask: true });
  const opened = prepareOpenedProject(project, defaults);
  project.adoptOutsideFiles();
  const { name, savedAt, shotPrompts, highestShotNumber, ...rest } = opened;
  await saveProjectToFolder(to, { ...rest, projectHub: { shotPrompts, lastShotNumber: highestShotNumber } } as any, name);
  return opened;
};

/** Puts a field nobody knows in every record, with its place as value. */
const mark = (value: unknown, at = 'project'): string[] => {
  if (Array.isArray(value)) return value.flatMap((entry, index) => mark(entry, `${at}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  const below = Object.entries(value).flatMap(([key, child]) => mark(child, `${at}.${key}`));
  (value as Json).fromAnotherVersion = at;
  return [at, ...below];
};
const marks = (value: unknown): string[] => (value && typeof value === 'object'
  ? Object.entries(value).flatMap(([key, child]) => (key === 'fromAnotherVersion' ? [String(child)] : marks(child))) : []);

/** Lists the fixture does not fill, one entry each. */
const everyList = (project: Json) => {
  const at = '2026-01-05T10:00:00.000Z';
  const image = 'media/images/still.png';
  const [shot] = project.projectHub.shotPrompts;
  const record = { at, model: 'm', modelLabel: 'M', durationSeconds: 5, prompt: 'p', basePrompt: 'p', pass: 1, images: [{ label: 'a', purpose: 'b', kind: 'start' }] };
  Object.assign(shot, {
    contextReferences: [{ id: 'x1', name: 'Lamp', imagePath: image }], filmingReferences: [{ id: 'f1', label: 'Lamp', role: 'prop', source: 'upload', path: image }],
    filmingAudioReferences: [{ id: 'au1', label: 'Tone', source: 'upload', durationSecs: 2, path: 'media/audio/room-tone.wav' }],
    runwayPendingTasks: [{ taskId: 't1', kind: 'video', label: 'Task', startedAt: at, duration: 5 }], scriptPassages: [{ text: 'She waits.' }],
    imageVersionPaths: [shot.imagePath], imageRecords: { [`project-file:${shot.imagePath}`]: record }, runwayDrafts: [{ videoUrl: 'https://a.example/v.mp4', taskId: 't2', duration: 5, createdAt: at }],
  });
  Object.assign(project.references[0], {
    outfits: [{ id: 'o1', name: 'Coat', imagePath: image, garmentPieces: [{ id: 'g1', name: 'Hat', imagePath: image }], multiAnglePaths: [image], multiAngleMeta: [{ id: 'a1', url: image }] }],
    expressionSet: [{ id: 'e1', label: 'Angry', url: image }], ageVariants: [{ id: 'v1', label: 'Old', age: 70, imageUrl: image }], creature: { concept: 'bear', materials: [{ id: 'c1', part: 'horn', material: 'bone', url: image }] },
    turnaroundUrls: { front: image }, materialSwatches: [{ id: 's1', label: 'Fur', url: image }],
  });
  Object.assign(project.storyBible, {
    scriptScenes: [{ id: 'sc1', number: 1, slugline: 'INT. HOUSE - DAY', text: 'INT. HOUSE - DAY' }], scriptRevisions: [{ id: 'r1', label: 'First', createdAt: at, script: 'Old' }],
    libraryFolders: [{ id: 'fo1', name: 'Stills' }], moodboard: [{ id: 'm1', url: image }], categorizedMoodboard: { categories: [{ id: 'k1', name: 'Light' }], items: [{ id: 'i1', url: image }] },
    extraAssets: { assets: [{ id: 'p1', category: 'poster', name: 'Poster', createdAt: at, imageUrl: image }] }, styleReferences: [{ id: 'st1', url: image, source: 'upload' }],
  });
  Object.assign(project.mediaItems[0], { folderId: 'fo1', tags: ['One'], archived: { at, reason: 'deleted', shot: 3, label: '1.3', slot: 'frame' } });
  Object.assign(project.collaboration, { chatThreads: [{ id: 'th1', messages: [{ id: 'me1', text: 'Hi' }] }], meetingLinks: [{ id: 'ml1' }], storageLinks: [{ id: 'sl1' }] });
  Object.assign(project, {
    sync: { rootPath: '', autoSync: true }, namingTemplates: [{ id: 'n1', name: 'Default', pattern: '{project}' }], videoRunwayPendingTasks: [{ taskId: 't3', kind: 'video', label: 'Task', startedAt: at, duration: 5 }],
    usageLedger: { entries: [{ id: 'u1', provider: 'fal', kind: 'image', unitLabel: 'image', units: 1, createdAt: at, usd: 1 }] },
    costSettings: { currency: 'USD', usdToEurRate: 0.9, visibility: { artist: true, director: true }, rates: [{ id: 'ra', provider: 'fal', kind: 'image', unitCost: 1 }], extraLineItems: [{ id: 'li', label: 'Desk', amount: 5 }], invoiceNotes: '' },
    sceneWall: { scenes: [{ id: 'w1', sceneNumber: 1, shotCards: [{ id: 'ca1' }] }], reels: [{ id: 're1' }] },
  });
  Object.assign(project.reviewData, { comments: [{ id: 'co1', body: 'x' }], shotAnnotations: [{ id: 'an1', shotNumber: 1, assetType: 'image', assetLabel: 'a', imagePath: image }], shotTasks: [{ id: 'ta1', requestId: 'cr1', shotNumber: 1, status: 'open', createdAt: at }] });
};

test('a field this version does not know survives in every record: open, save, save, Save As, open', async () => {
  const project = put('/old', everyList);
  // imageRecords is a list by file, not a record.
  const placed = mark(project).filter((place) => !place.endsWith('.imageRecords')).sort();
  assert.ok(placed.length > 100);
  for (const [from, to] of [['/old', '/old'], ['/old', '/old'], ['/old', '/copy'], ['/copy', '/copy']]) {
    await openAndSave(from, to);
    const kept = new Set(marks(saved[to]));
    assert.deepEqual(placed.filter((place) => !kept.has(place)), [], `${from} → ${to}`);
  }
});

test('the legacy project keeps every value it had, and no media is written again', async () => {
  const before = structuredClone(put('/old'));
  await openAndSave('/old');
  await openAndSave('/old');
  const lost: string[] = [];
  const compare = (old: any, now: any, at: string) => {
    if (old && typeof old === 'object' && now && typeof now === 'object') for (const key of Object.keys(old)) compare(old[key], now[key], `${at}.${key}`);
    else if (old !== now) lost.push(`${at}: ${JSON.stringify(old)} → ${JSON.stringify(now)}`);
  };
  assert.equal(saved['/old'].version, 3); // the format of this app (#96)
  compare({ ...before, version: 3, savedAt: '' }, { ...saved['/old'], savedAt: '' }, 'project');
  assert.deepEqual(lost, []);
  assert.deepEqual(written, []);
});

test('a new shot never takes a number that only a removed or unknown part of the project uses', async () => {
  put('/old');
  assert.equal((await openAndSave('/old')).highestShotNumber, 41); // a Set Design camera
  put('/next', (project) => { project.retiredArea = { cameras: [{ shotNumber: 57 }] }; project.storyBible.retiredPanel = { shotNumber: 62 }; project.projectHub.retiredList = [{ linkedShotNumbers: [3, 61] }]; });
  assert.equal((await openAndSave('/next')).highestShotNumber, 62);
  assert.equal(saved['/next'].projectHub.lastShotNumber, 62);
});

test('a hole in an unknown list, and a name the app uses for itself, stay as they are', async () => {
  put('/old', (project) => { project.retiredList = [null, 1, null]; project.storyBible.retiredList = [null, 'B']; project.keptFields = { project: { name: 'x' } }; project.recoveredFromBackup = 'theirs'; });
  await openAndSave('/old');
  assert.deepEqual(saved['/old'].storyBible.retiredList, [null, 'B']);
  assert.deepEqual([saved['/old'].retiredList, saved['/old'].keptFields, saved['/old'].recoveredFromBackup, saved['/old'].name], [[null, 1, null], { project: { name: 'x' } }, 'theirs', 'Legacy fixture']);
});

test('damaged change requests open as text and stay in the project (#90)', async () => {
  put('/old', (project) => { project.reviewData.changeRequests = [null, 'x', { id: 'a', type: 'environment', targetName: { a: 1 }, note: 5, kept: 1 }, { id: 'b', type: 7, targetName: 12, action: null }, { type: 'environment', targetName: ' The Lighthouse ', action: 'redo', note: '' }]; });
  saved['/old'].reviewData.shotTasks = [{ id: 't', shotNumber: { a: 1 }, status: {} }];
  const { reviewData, shotPrompts } = await openAndSave('/old');
  assert.deepEqual(reviewData.shotTasks, [{ id: 't', shotNumber: 0, status: '' }] as never);
  assert.deepEqual(reviewData.changeRequests, [
    { id: 'a', type: 'environment', targetName: '', note: '5', kept: 1, action: '' }, { id: 'b', type: '7', targetName: '12', action: '', note: '' }, { type: 'environment', targetName: ' The Lighthouse ', action: 'redo', note: '', id: 'request-2' },
  ] as never);
  for (const request of reviewData.changeRequests!) assert.ok(Array.isArray(getAffectedShotNumbers(request, shotPrompts)));
});

test('Save As reads a file once however its path is written, and a very deep field does not stop it', async () => {
  let deep: Json = { url: 'media/retired/deep.png' };
  for (let level = 0; level < 2000; level += 1) deep = { deep };
  put('/old', (project) => { project.retiredArea = { deep, pictures: ['media/./retired/a.png', 'media//retired/a.png', 'media/././retired/a.png'] }; });
  for (const name of ['a', 'deep']) disk.set(`/old/media/retired/${name}.png`, new Uint8Array([1, 2]));
  await openAndSave('/old', '/copy');
  assert.deepEqual(written.filter((name) => name.includes('retired')).sort(), ['media/retired/a.png', 'media/retired/deep.png']);
});

test('Save As also copies the files that only a removed part of the app names', async () => {
  put('/old', (project) => { project.retiredArea = { pictures: ['media/retired/a b.png', '../outside.png', 'media/x.json', 'media/images/still.png'] }; });
  disk.set('/old/media/retired/a b.png', new Uint8Array([1, 2]));
  await openAndSave('/old', '/copy');
  assert.equal(saved['/copy'].setDesign.assets[0].url, 'media/models/lamp.glb');
  assert.deepEqual(disk.get('/copy/media/models/lamp.glb'), disk.get('/old/media/models/lamp.glb'));
  assert.ok(disk.get('/copy/media/models/blockout.glb'), 'the blockout only a location names (#106)');
  assert.deepEqual(disk.get('/copy/media/retired/a b.png'), new Uint8Array([1, 2]));
  assert.deepEqual([...disk.keys()].filter((name) => /outside|x\.json/.test(name)), []);
  written = [];
  await openAndSave('/copy');
  assert.deepEqual(written, []);
});

test('Nodes writes back the unknown fields of a graph, without what is only on screen', () => {
  const node = {
    id: 'n1', type: 'prompt', position: { x: 0, y: 0 }, futureNode: 1, width: 200, selected: true, dragging: false,
    data: { label: 'Prompt', text: 'A lamp', onChange: () => {}, params: { seed: 4, previewUrl: 'blob:x', previewType: 'image' } },
  };
  assert.deepEqual(JSON.parse(JSON.stringify(savedGraphNode(node))), {
    futureNode: 1, id: 'n1', type: 'prompt', position: { x: 0, y: 0 }, data: { text: 'A lamp', label: 'Prompt', params: { seed: 4 } },
  });
  const edge = { id: 'e1', source: 'n1', target: 'n2', label: 'then', selected: true };
  assert.deepEqual(JSON.parse(JSON.stringify(savedGraphEdge(edge))), { label: 'then', id: 'e1', source: 'n1', target: 'n2' });
});

test('a graph without connections does not get those of the example', () => {
  const example = { nodes: [{ id: 'prompt-1' }], edges: [{ id: 'example' }] };
  assert.deepEqual(graphToShow({ nodes: [{ id: 'n1' }], edges: [] }, example), { nodes: [{ id: 'n1' }], edges: [] });
  assert.equal(graphToShow(null, example), example);
});
