// Opening a damaged project, and two at the same time (#80).
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadProjectFromFolder } from '../services/projectService.ts';
import { mediaAddressesIn } from '../mcp/storedFiles.ts';
import { createOpenRequests, normalizeCostSettings, prepareOpenedProject, type OpenedProjectDefaults } from './openedProject.ts';
import { listOf } from './savedLists.ts';

const defaults = {
  storyBible: { logline: '', characters: [], plotBeats: '', script: '', productionGuidelines: '' },
  collaboration: { collaborators: [], chatThreads: [], meetingLinks: [], storageLinks: [] },
  sync: { rootPath: '', autoSync: true },
  tracks: [{ id: 'video-1', type: 'video', isTargeted: true }, { id: 'audio-1', type: 'audio', isTargeted: true }],
  usageLedger: { entries: [] },
  costSettings: { currency: 'USD', usdToEurRate: 0.9, visibility: { artist: true, director: true }, rates: [{ id: 'r', label: 'r', unitCost: 1 }], extraLineItems: [], invoiceNotes: '' },
} as unknown as OpenedProjectDefaults;

const open = async (project: unknown) => {
  (globalThis as any).window = { studioBackend: { project: { loadProject: async () => ({ project: structuredClone(project) }) } } };
  return prepareOpenedProject(await loadProjectFromFolder('/p', { ask: true }), defaults);
};
afterEach(() => { delete (globalThis as any).window; });

test('damaged or hostile cost settings are read as safe values (#75)', () => {
  const settings = normalizeCostSettings({
    currency: '<script>alert(1)</script>', usdToEurRate: 1e308, softwareLabel: {}, softwareFee: '1e500', invoiceNotes: {}, extraLineItems: [{ id: { toString: null }, label: {}, amount: { toString: null } }],
    rates: [{ id: 'x', provider: 'local', kind: 'other', model: 5, unitCost: 1 }, { id: 'ok', provider: 'fal', kind: 'image', model: 'm', unitCost: 1, label: {}, priceDate: { toString: null }, custom: 'yes' }, { id: 'neg', provider: 'fal', kind: 'image', unitCost: -1 }],
  } as never, defaults.costSettings);
  assert.equal(settings.currency, 'USD');
  assert.deepEqual([settings.rates[0].priceDate, settings.rates[0].custom], [undefined, undefined]);
  assert.equal(settings.usdToEurRate, 0.9);
  assert.equal(settings.invoiceNotes, '');
  assert.equal(settings.softwareFee, 0);
  assert.deepEqual(settings.extraLineItems, [{ id: 'item-0', label: '', amount: 0 }]);
  assert.deepEqual(settings.rates.map((rate) => [rate.id, rate.label]), [['ok', undefined], ['r', 'r']]);
  assert.equal(normalizeCostSettings({ currency: 'EUR' } as never, defaults.costSettings).currency, 'EUR');
});

test('the licence of 10 dollars that the app added by itself is not charged; a fee of the user is (#170)', () => {
  const read = (saved: object) => { const { includeSoftwareFee, softwareFee, softwareLabel } = normalizeCostSettings(saved as never, { ...defaults.costSettings, includeSoftwareFee: false, softwareFee: 0, softwareLabel: 'Software' }); return [includeSoftwareFee, softwareFee, softwareLabel]; };
  assert.deepEqual(read({ includeSoftwareFee: true, softwareFee: 10, softwareLabel: 'AI Video Studio License' }), [false, 0, 'Software']);
  assert.deepEqual(read({ includeSoftwareFee: true, softwareFee: 25, softwareLabel: 'AI Video Studio License' }), [true, 25, 'AI Video Studio License']);
  assert.deepEqual(read({ includeSoftwareFee: true, softwareFee: 10, softwareLabel: 'Resolve' }), [true, 10, 'Resolve']);
});

test('a project whose lists have holes opens with the rest', async () => {
  const opened = await open({
    name: 'Film',
    storyBible: { ...defaults.storyBible, characters: [null, { id: 'c' }], moodboard: [null, { id: 'm', url: 'https://a.com/x.png' }] },
    references: [null, { id: 'r', type: 'character', name: 'Bo', description: '', prompt: '', outfits: [] }],
    mediaItems: [null, { id: 'm1', name: 'a', type: 'video', source: 'upload', path: 'media/a.mp4' }],
    timelineTracks: [null, { id: 't', type: 'video' }],
    timelineClips: [null, { id: 'k', mediaId: 'm1', start: 0, end: 4, effects: [null] }],
    waveformCache: { m1: [0, 1] },
    projectHub: { shotPrompts: [null, { shot: 3, prompt: 'p', description: '', characters: [], environment: null }] },
    reviewData: { comments: [null, { id: 'n' }], tasks: null, changeRequests: {}, decisions: 'x' },
    collaboration: { collaborators: [null], chatThreads: null },
    namingTemplates: [null], usageLedger: { entries: [null, { id: 'u' }] },
    costSettings: { rates: [null], extraLineItems: null },
    sceneWall: { scenes: [null, { sceneNumber: 2 }], reels: [null] },
  });
  assert.deepEqual([opened.references, opened.mediaItems, opened.timelineClips, opened.shotPrompts, opened.usageLedger.entries, opened.reviewData.comments, opened.storyBible.characters, opened.storyBible.moodboard!, opened.sceneWall!.scenes].map((list) => list.length), Array(9).fill(1));
  assert.deepEqual(opened.timelineTracks, [{ id: 't', type: 'video', isTargeted: true, isSolo: false }]);
  assert.deepEqual([opened.collaboration.collaborators, opened.collaboration.chatThreads, opened.namingTemplates, opened.costSettings.extraLineItems], [[], [], [], []]);
  assert.deepEqual([opened.reviewData.changeRequests, opened.reviewData.decisions], [[], []]);
  assert.equal(opened.costSettings.rates.length, 1);
  assert.equal(opened.timelineClips[0].sourceOut, 4);
  assert.equal(opened.highestShotNumber, 3);
});

test('a shot or a reference whose fields have the wrong type opens with the rest (#109)', async () => {
  const shotFields = ['imageVersionPaths', 'videoVersionPaths', 'videoVersions', 'characters', 'products', 'contextReferences', 'filmingReferences', 'filmingAudioReferences', 'runwayDrafts', 'pendingVideoVersions', 'takeRecords', 'imageRecords', 'imagePath', 'videoPath', 'sketchPath', 'voiceoverPath', 'burstFrame', 'prompt', 'motionPrompt', 'scriptPassages'];
  const referenceFields = ['imageVersionPaths', 'multiAnglePaths', 'multiAngleMeta', 'outfits', 'imagePath', 'expressionSet', 'characterSheetVersions', 'ageVariants', 'name'];
  for (const wrong of ['not-an-array', 7, {}, true, null, [null, 5]]) {
    for (const key of shotFields) {
      const { shotPrompts } = await open({ projectHub: { shotPrompts: [{ shot: 3, prompt: 'p', description: 'd', characters: [], environment: null, [key]: wrong }] } }).catch((error) => assert.fail(`shot.${key} = ${JSON.stringify(wrong)}: ${error.stack}`));
      assert.equal(shotPrompts.length, 1);
      assert.ok(Array.isArray(shotPrompts[0].characters) && typeof shotPrompts[0].prompt === 'string');
    }
    for (const key of referenceFields) {
      const { references } = await open({ references: [{ id: 'r', type: 'character', name: 'Bo', description: '', prompt: '', [key]: wrong }] }).catch((error) => assert.fail(`reference.${key} = ${JSON.stringify(wrong)}: ${error.stack}`));
      assert.equal(references.length, 1);
    }
    for (const key of ['garmentPieces', 'clothingReferencePaths', 'multiAnglePaths', 'imagePath']) {
      const opened = await open({ references: [{ id: 'r', type: 'character', name: 'Bo', outfits: [{ id: 'o', name: 'coat', [key]: wrong }] }] }).catch((error) => assert.fail(`outfit.${key} = ${JSON.stringify(wrong)}: ${error.stack}`));
      assert.equal(opened.references[0].outfits!.length, 1);
    }
  }
});

test('a project with only empty or wrong values opens like a new one', async () => {
  for (const wrong of [null, 'x', 7, [], [null]]) {
    const keys = ['projectHub', 'reviewData', 'storyBible', 'references', 'avatars', 'mediaItems', 'timelineTracks', 'timelineClips', 'collaboration', 'sync', 'usageLedger', 'costSettings', 'nodeGraph', 'sceneWall', 'designCanvas', 'waveformCache', 'moduleExtras', 'sequenceMarkers', 'namingTemplates', 'name', 'savedAt'];
    for (const key of keys) {
      const opened = await open({ [key]: wrong }).catch((error) => assert.fail(`${key} = ${JSON.stringify(wrong)}: ${error.stack}`));
      assert.equal(opened.timelineTracks.length, 2);
      assert.equal(opened.storyBible.script, '');
      assert.equal(typeof opened.name, 'string');
    }
  }
});

test('the local server hands over project.json as it is, also a damaged one', () => {
  const main = readFileSync(new URL('../../server/services/studio-services.js', import.meta.url), 'utf8');
  const load = main.slice(main.indexOf("ipc.handle('project:load'"), main.indexOf("ipc.handle('project:stat'"));
  assert.doesNotMatch(load, /project\.(mediaItems|references|storyBible)/);
});

test('of two projects asked for, the last one stays, whichever finishes first', async () => {
  const requests = createOpenRequests();
  const steps: Array<() => void> = [];
  const pause = () => new Promise<void>((resolve) => steps.push(resolve));
  const opened: string[] = [];
  const open = (name: string) => requests.during(async (request) => {
    await pause(); // the open project is saved
    if (!requests.take(request)) return false;
    await pause(); // this one is read
    if (!requests.isNewest(request)) return false;
    opened.push(name);
    return true;
  });
  const next = async (step: number) => { steps[step](); await new Promise((resolve) => setImmediate(resolve)); };
  const [a, b] = [open('A'), open('B')];
  await next(0); // A is ready while B still waits for the save
  assert.equal(await a, false);
  await next(1); await next(2);
  assert.ok(await b);
  const [c, d] = [open('C'), open('D')];
  await next(4); await next(3); await next(5);
  assert.deepEqual([await c, await d], [false, true]);
  assert.deepEqual(opened, ['B', 'D']);
  // One that was cancelled does not stop the next, nor one asked for before it.
  const e = open('E');
  await requests.during(async () => { throw new Error('cancelled'); }).catch(() => undefined);
  await next(6); await next(7);
  assert.ok(await e);
});

test('the stored address of a media item is found by its id, or by the id of its clip', () => {
  const state = { mediaItems: [{ id: 'm', url: 'file:///home/me/tax.png' }, { id: 'n', url: 'x', sourceUrl: 'y' }], timelineClips: [{ id: 'k', mediaId: 'm' }] } as any;
  assert.deepEqual(mediaAddressesIn({ clipId: 'k' }, state), ['file:///home/me/tax.png']);
  assert.deepEqual(mediaAddressesIn({ ids: ['project:n'] }, state), ['x', 'y']);
  assert.deepEqual(mediaAddressesIn({ prompt: 'm n k' }, state), []);
});

test('a pull that has replaced the project on disk is read again also when another one waits, not when one has opened', async () => {
  const requests = createOpenRequests();
  await requests.during(async (pull) => {
    await requests.during(async (other) => {
      assert.equal(requests.isNewest(pull), false);
      assert.equal(requests.take(pull), false);
      assert.equal(requests.take(pull, true), true);
      assert.equal(requests.take(other), true);
      assert.equal(requests.take(pull, true), false);
    });
  });
});

test('the server never looks at the screen by itself: the page asks first and draws it', () => {
  const server = readFileSync(new URL('../../server/services/studio-mcp-server.js', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /executeJavaScript|capturePage/);
  // What the page asks: src/app/headlessApp.test.ts.
});

test('fields of another type do not reach the pages', () => {
  assert.deepEqual(listOf([null, 'x', 7, [], { a: 1 }] as unknown[]), [{ a: 1 }]);
  assert.deepEqual(normalizeCostSettings({ visibility: 'abc' } as any, { visibility: { a: true }, rates: [] } as any).visibility, { a: true });
});
