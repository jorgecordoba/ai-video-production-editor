// The same project saved with its files played from the disk and from the local server (#111), over the real
// services: nothing is copied, downloaded or written twice, and project.json is the same.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
// @ts-expect-error a plain script, shared with the E2E tests
import { makeProject, png } from '../../tests/fixtures/make-projects.mjs';
import { channelOf } from '../../server/operations.ts';
import { fileAddress, isServedAddress, playbackAddress, projectFileUrl } from '../utils/fileUrl.ts';
import { getBase64FromUrl, extractFrameFromVideo } from '../utils/helpers.ts';
import { trimVoiceSample } from '../utils/audioTrim.ts';
import { isSendableReferenceImageUrl, isSendableVideoUrl } from '../utils/libraryImages.ts';
import { removeShotTakes } from '../utils/shotTakes.ts';
import { allowAssistantFiles, allowServedFiles } from './localAgentsService.ts';
import { parseOpenTimelineIOToTimeline } from '../utils/openTimelineIOImport.ts';
import { askToUse, copyOutsideFiles, filesLeftOutside, forgetOutsideFiles, isLeftOutside, keepOutsideFiles, loadProjectFromFolder, mayLeadOutside, savedFileUrl, saveProjectToFolder, writeMediaIntoProject, writeRunwayTaskJournal } from './projectService.ts';

const { startServices } = createRequire(import.meta.url)('../../tests/support/local-services.cjs');
const scope = globalThis as { window?: unknown };
const ROOT = 'http://127.0.0.1:4310/api/v1/projects';
const main = startServices(channelOf);
const root = realpathSync(mkdtempSync(join(tmpdir(), 'studio-served-')));
const realFetch = globalThis.fetch;
let asked: string[] = [];
let written: string[] = [];
let projects = 0;

/** `served`: as the local server answers, with the addresses it plays the files from. */
const use = (served: boolean) => {
  const project = {
    ...main.client.project,
    saveProject: (payload: { assets: Array<{ relativePath: string }> }) => { written.push(...payload.assets.map((asset) => asset.relativePath)); return main.client.project.saveProject(payload); },
    ...(served ? { loadProject: async (payload: unknown) => ({ ...await main.client.project.loadProject(payload), projectId: `p${++projects}` }) } : {}),
  };
  scope.window = { studioBackend: { ...main.client, project, ...(served ? { mediaRoot: ROOT } : {}) } };
};
beforeEach(() => {
  asked = [];
  written = [];
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (/^data:/.test(url)) return realFetch(url);
    asked.push(url);
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
});
afterEach(() => { forgetOutsideFiles(); globalThis.fetch = realFetch; delete scope.window; });
after(() => { main.close(); rmSync(root, { recursive: true, force: true }); });

const folderOf = (kind: string) => {
  const folder = join(mkdtempSync(join(root, 'p-')), 'My film ñ #1');
  makeProject(kind, folder);
  return folder;
};
const media = (folder: string) => Object.fromEntries(readdirSync(join(folder, 'media'), { recursive: true, encoding: 'utf8' })
  .filter((name) => statSync(join(folder, 'media', name)).isFile()).sort().map((name) => [name, `${statSync(join(folder, 'media', name)).mtimeMs} ${statSync(join(folder, 'media', name)).size}`]));
const jsonOf = (folder: string) => { const { savedAt, ...rest } = JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8')); return rest; };
const load = (folder: string) => loadProjectFromFolder(folder, { ask: true });
const snapshotOf = (opened: any) => opened as Parameters<typeof saveProjectToFolder>[1];
const textsOf = (value: unknown): string[] => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.entries(value).flatMap(([name, entry]) => [name, ...textsOf(entry)]) : []);

for (const kind of ['legacy', 'large', 'pending']) {
  test(`${kind}: an unchanged project writes no media, from the disk or from the server`, async () => {
    const results: unknown[] = [];
    for (const served of [false, true]) {
      const folder = folderOf(kind);
      const before = media(folder);
      assert.ok(Object.keys(before).length > 0);
      use(served);
      for (let time = 0; time < 2; time++) {
        const opened = await load(folder);
        const texts = textsOf({ ...opened, keptFields: undefined });
        assert.equal(texts.some(isServedAddress), served, 'what the page plays');
        if (served) assert.deepEqual(texts.filter((text) => text.startsWith('file:') && text.includes('My%20film')), []);
        await saveProjectToFolder(folder, snapshotOf(opened));
        await saveProjectToFolder(folder, snapshotOf(opened)); // an autosave of the same state
      }
      assert.deepEqual(written.filter((path) => path.startsWith('media/')), []);
      assert.deepEqual(asked, []);
      assert.deepEqual(media(folder), before, 'not one file was made or touched');
      const saved = readFileSync(join(folder, 'project.json'), 'utf8');
      assert.doesNotMatch(saved, /127\.0\.0\.1/);
      results.push(JSON.parse(JSON.stringify(jsonOf(folder)).replaceAll(folder.replace(root, '').split('/')[1], 'p')));
      written = [];
    }
    assert.deepEqual(results[1], results[0], 'the same project.json');
  });
}

test('served: a new take is one new file, and the next load and saves keep it', async () => {
  const folder = folderOf('large');
  use(true);
  const opened = snapshotOf(await load(folder)) as any;
  const [shot, ...rest] = opened.projectHub.shotPrompts;
  const take = `data:video/mp4;base64,${Buffer.from('a new take').toString('base64')}`;
  const changed = { ...opened, projectHub: { ...opened.projectHub, shotPrompts: [{ ...shot, videoVersions: [...(shot.videoVersions || []), take], videoUrl: take }, ...rest] } };
  await saveProjectToFolder(folder, changed);
  await saveProjectToFolder(folder, changed);
  const made = written.filter((path) => path.startsWith('media/'));
  assert.equal(made.length, 1, made.join());
  written = [];
  const again = await load(folder);
  const [first] = again.projectHub!.shotPrompts;
  assert.equal(first.videoVersions!.length, (shot.videoVersions?.length || 0) + 1);
  assert.equal(readFileSync(new URL(fileAddress(first.videoUrl!)), 'utf8'), 'a new take');
  await saveProjectToFolder(folder, snapshotOf(again));
  assert.deepEqual(written.filter((path) => path.startsWith('media/')), []);
});

test('served: Save As copies the files from the disk, not over the network', async () => {
  const folder = folderOf('large');
  use(true);
  const opened = await load(folder);
  const copy = join(root, 'copy ñ');
  await main.client.project.initFolder({ folderPath: copy });
  const result = await saveProjectToFolder(copy, snapshotOf(opened));
  assert.deepEqual([result.skippedTakes, result.unreadableAssets, asked], [[], [], []]);
  const { videoPath } = jsonOf(copy).projectHub.shotPrompts.find((shot: { videoPath?: string }) => shot.videoPath) ?? {};
  const { imagePath } = jsonOf(copy).projectHub.shotPrompts[0];
  for (const path of [videoPath, imagePath].filter(Boolean)) assert.ok(statSync(join(copy, path)).size > 0, path);
  assert.doesNotMatch(readFileSync(join(copy, 'project.json'), 'utf8'), /127\.0\.0\.1/);
});

test('served: what a save reports has the addresses of the page', async () => {
  const folder = folderOf('large');
  use(true);
  const start = snapshotOf(await load(folder)) as any;
  const take = `data:video/mp4;base64,${Buffer.from('gone').toString('base64')}`;
  start.projectHub.shotPrompts = start.projectHub.shotPrompts.slice(0, 2).map((shot: object, index: number) => (index ? shot : { ...shot, videoVersions: [take], videoUrl: take }));
  await saveProjectToFolder(folder, start);
  const opened = snapshotOf(await load(folder)) as any;
  const played = opened.projectHub.shotPrompts[0].videoUrl as string;
  assert.ok(isServedAddress(played));
  unlinkSync(new URL(fileAddress(played)));
  const copy = join(root, 'copy without a take');
  await main.client.project.initFolder({ folderPath: copy });
  let told: string[] = [];
  const result = await saveProjectToFolder(copy, opened, undefined, { onTakeFailures: async (failures) => { told = failures.map((failure) => failure.url); return 'remove'; } });
  assert.deepEqual(told, [played]);
  assert.deepEqual(result.removedTakes.map((entry) => entry.url), [played]);
  assert.equal(removeShotTakes(opened.projectHub.shotPrompts, result.removedTakes as any)[0].videoUrl, undefined);
});

test('an address of an earlier start is never downloaded into a project', async () => {
  const folder = folderOf('large');
  use(true);
  const opened = snapshotOf(await load(folder)) as any;
  const stale = `${ROOT}/of-an-earlier-start/files/media/videos/a.mp4`;
  const mediaItems = [...opened.mediaItems, { id: 'old', name: 'old', type: 'video', url: stale }];
  const { unreadableAssets } = await saveProjectToFolder(folder, { ...opened, mediaItems });
  assert.deepEqual(unreadableAssets.map((entry) => entry.url), [stale]);
  assert.deepEqual([asked, written.filter((path) => path.startsWith('media/'))], [[], []]);
});

test('served: a new file of the project, the task journal and the question about links', async () => {
  const folder = folderOf('large');
  use(true);
  await load(folder);
  const { url, relativePath } = await writeMediaIntoProject({ folderPath: folder, item: { id: 'n', name: 'new', type: 'image', url: 'blob:x', source: 'upload' } as any, bytes: png(3), mime: 'image/png' });
  assert.ok(isServedAddress(url));
  assert.deepEqual(readFileSync(new URL(fileAddress(url))), readFileSync(join(folder, relativePath)));
  assert.equal(mayLeadOutside(url), false);
  await writeRunwayTaskJournal(folder, { version: 1, shots: [], video: [], media: [{ id: 'n', name: 'new', type: 'image', url, source: 'upload' }] });
  assert.ok(readFileSync(join(folder, 'pending-tasks.json'), 'utf8').includes(fileAddress(url)));
});

// Another project, read for the Library, is served too: its files are still outside this one (#78).
const withOther = async () => {
  const [folder, other] = [folderOf('large'), folderOf('large')];
  const secret = projectFileUrl(other, readdirSync(join(other, 'media'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.png')).map((name) => `media/${name}`)[0]);
  use(true);
  await loadProjectFromFolder(other);
  assert.ok(isServedAddress(playbackAddress(secret)));
  return { folder, secret };
};
const madeFiles = () => written.filter((path) => path.startsWith('media/'));

test('two served projects: a timeline that names a file of the other one asks, and a save leaves it there', async () => {
  const { folder, secret } = await withOther();
  const opened = snapshotOf(await load(folder)) as any;
  const otio = (target: string) => JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: 't', tracks: { OTIO_SCHEMA: 'Stack.1', children: [{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: [{ OTIO_SCHEMA: 'Clip.2', name: 'c',
    source_range: { OTIO_SCHEMA: 'TimeRange.1', start_time: { OTIO_SCHEMA: 'RationalTime.1', rate: 24, value: 0 }, duration: { OTIO_SCHEMA: 'RationalTime.1', rate: 24, value: 24 } },
    media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: target } }, active_media_reference_key: 'DEFAULT_MEDIA' }] }] } });
  const { mediaItems } = parseOpenTimelineIOToTimeline(otio(secret));
  assert.equal(mediaItems.length, 1);
  assert.throws(() => parseOpenTimelineIOToTimeline(otio(playbackAddress(secret))), /not a file on a disk/);
  const all = [...opened.mediaItems, ...mediaItems];
  keepOutsideFiles(all, opened.mediaItems);
  assert.deepEqual(filesLeftOutside(), [secret]);
  const { outsideFiles } = await saveProjectToFolder(folder, { ...opened, mediaItems: all });
  assert.deepEqual(outsideFiles.map(fileAddress), [secret]);
  assert.deepEqual(madeFiles(), []);
  assert.ok(readFileSync(join(folder, 'project.json'), 'utf8').includes(secret));
  copyOutsideFiles(outsideFiles);
  await saveProjectToFolder(folder, { ...opened, mediaItems: all });
  assert.equal(madeFiles().length, 1, 'the user said yes');
});

test('two served projects: a project.json that names a file of the other one asks too, by any of its addresses', async () => {
  for (const served of [false, true]) {
    const { folder, secret } = await withOther();
    const address = served ? playbackAddress(secret) : secret;
    const path = join(folder, 'project.json');
    const project = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...project, mediaItems: [{ id: 's', name: 's', type: 'image', path: address }] }));
    const opened = await load(folder);
    opened.adoptOutsideFiles();
    assert.deepEqual(opened.outsideFiles.map(fileAddress), [secret]);
    const [{ url }] = opened.mediaItems;
    assert.ok(isLeftOutside(url) && mayLeadOutside(url));
    await saveProjectToFolder(folder, snapshotOf(opened));
    assert.deepEqual(madeFiles(), [], address);
    copyOutsideFiles(opened.outsideFiles);
    assert.ok(!isLeftOutside(url));
    await saveProjectToFolder(folder, snapshotOf(opened));
    assert.equal(madeFiles().length, 1, address);
    written = [];
  }
});

test('two served projects: a file of the other one that the user left where it is is shown, but never read to be sent', async () => {
  for (const served of [false, true]) {
    const { folder, secret } = await withOther();
    const path = join(folder, 'project.json');
    const project = JSON.parse(readFileSync(path, 'utf8'));
    const named = served ? playbackAddress(secret) : secret;
    project.projectHub.shotPrompts[0].motionReferencePath = named;
    project.projectHub.shotPrompts[0].startFramePath = named;
    writeFileSync(path, JSON.stringify(project));
    const opened = await load(folder);
    opened.adoptOutsideFiles();
    const [shot, next] = opened.projectHub!.shotPrompts;
    const url = shot.motionReferenceUrl!;
    assert.deepEqual([isServedAddress(url), shot.startFrameUrl], [true, url], 'the page can show it');
    asked = [];
    // As it is written, trimmed by the app, or spelled another way: it is the same file.
    const other = secret.replace(/s/g, '%73');
    for (const address of [url, secret, `${url}?`, `${url}#t=1`, ` ${url} `, `${secret}?x`, other, secret.replace('file:///', 'file://localhost/')]) {
      const left = /was left where it is/;
      await assert.rejects(getBase64FromUrl(address), left);
      await assert.rejects(extractFrameFromVideo(address, 0), left);
      await assert.rejects(trimVoiceSample(address), left);
      assert.deepEqual([isSendableVideoUrl(address, folder), isSendableReferenceImageUrl(address, folder)], [false, false]);
    }
    assert.deepEqual(asked, [], 'nothing was read');
    // The project's own files are not touched by it, and one the user accepts is sent.
    const own = next.imageUrl ?? shot.imageUrl!;
    await assert.rejects(getBase64FromUrl(own), /Failed to fetch/); // it was asked for
    copyOutsideFiles([url]);
    await assert.rejects(getBase64FromUrl(url), /Failed to fetch/);
    assert.ok(isSendableVideoUrl(url, folder));
    assert.deepEqual(asked, [own, url]);
  }
});

test('two served projects: a space after the query, which the app trims, does not make it another file', async () => {
  const { folder, secret } = await withOther();
  const path = join(folder, 'project.json');
  const project = JSON.parse(readFileSync(path, 'utf8'));
  project.projectHub.shotPrompts[0].startFramePath = `${secret}?x `;
  writeFileSync(path, JSON.stringify(project));
  const opened = await load(folder);
  opened.adoptOutsideFiles();
  const url = opened.projectHub!.shotPrompts[0].startFrameUrl!;
  assert.ok(isServedAddress(url));
  await assert.rejects(getBase64FromUrl(url.trim()), /was left where it is/);
  // Nor does a save copy it, when the app has put the trimmed address somewhere.
  const state = snapshotOf(opened) as any;
  const trimmed = { ...state, mediaItems: [...state.mediaItems, { id: 't', name: 't', type: 'image', url: url.trim(), source: 'upload' }] };
  await saveProjectToFolder(folder, trimmed);
  assert.deepEqual(madeFiles(), []);
  copyOutsideFiles([url.trim()]); // accepted by either of its addresses
  await saveProjectToFolder(folder, trimmed);
  assert.ok(madeFiles().length > 0);
});

test('two served projects: what a project in the Library names outside its folder is not read either, and the files of the open one are', async () => {
  const { folder, secret } = await withOther();
  const opened = await load(folder);
  opened.adoptOutsideFiles();
  const mine = opened.projectHub!.shotPrompts.find((shot) => shot.imageUrl)!.imageUrl!;
  const third = folderOf('large');
  const path = join(third, 'project.json');
  const project = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, JSON.stringify({ ...project, mediaItems: [{ id: 'a', name: 'a', type: 'image', path: secret }, { id: 'b', name: 'b', type: 'image', path: fileAddress(mine) }] }));
  await loadProjectFromFolder(third); // for the Library
  await assert.rejects(getBase64FromUrl(playbackAddress(secret)), /was left where it is/);
  await assert.rejects(getBase64FromUrl(mine), /Failed to fetch/); // it was asked for
  await saveProjectToFolder(folder, snapshotOf(opened));
  assert.ok(!readFileSync(join(folder, 'project.json'), 'utf8').includes(fileAddress(mine)), 'its own file is still saved as its own');
  scope.window = { ...scope.window as object, confirm: () => false };
  assert.deepEqual([askToUse(mine), askToUse(playbackAddress(secret))], [true, false]);
  scope.window = { ...scope.window as object, confirm: () => true };
  assert.ok(askToUse(playbackAddress(secret)));
  await assert.rejects(getBase64FromUrl(playbackAddress(secret)), /Failed to fetch/);
});

test('served: an export after Save As uses the copy', async () => {
  const folder = folderOf('large');
  use(true);
  const opened = await load(folder);
  const url = opened.projectHub!.shotPrompts.find((shot) => shot.imageUrl)!.imageUrl!;
  const copy = join(root, 'copy to export');
  await main.client.project.initFolder({ folderPath: copy });
  await saveProjectToFolder(copy, snapshotOf(opened));
  assert.ok(savedFileUrl(copy, url)?.startsWith(projectFileUrl(copy, 'media')));
});

test('served: an agent that names a file by the address of the page is asked about the file', async () => {
  const { secret } = await withOther();
  const told: unknown[] = [];
  const { studioBackend } = scope.window as any;
  scope.window = { studioBackend: { ...studioBackend, studioTools: { ...studioBackend.studioTools, allowFiles: async (args: unknown) => { told.push(args); return []; } } } };
  await allowServedFiles({ shot: 1, note: 'hello', url: 'https://example.com/a.png' });
  assert.deepEqual(told, [], 'the local server has seen these');
  await allowServedFiles({ list: [` ${playbackAddress(secret)} `] });
  await allowAssistantFiles({ url: playbackAddress(secret) });
  await allowServedFiles({ item: JSON.stringify({ url: playbackAddress(secret) }) });
  assert.deepEqual(told, [{ files: [secret] }, { url: secret }, { files: [secret] }]);
  await assert.rejects(allowServedFiles({ item: '{"url":"\\/api\\/v1\\/projects\\/other\\/files\\/a.png"}' }), /cannot be used/, 'bars written in another way');
  for (const url of [playbackAddress(secret).replace('127.0.0.1', 'localhost'), playbackAddress(secret).replace('/files/', '/./files/'), playbackAddress(secret).replace('http', 'HTTP')]) await assert.rejects(allowServedFiles({ sourceUrls: [url] }), /cannot be used/, url);
});
