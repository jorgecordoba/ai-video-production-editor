/**
 * The way every project goes: open, edit, generate with a made-up provider, save, close and open again.
 *
 *   npm run build && node tests/e2e/smoke.mjs
 *
 * No key is real and nothing leaves the computer: the last check proves that an attempt fails the run.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject } from '../fixtures/make-projects.mjs';
import { ROOT, clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const LOGLINE = 'In a world where...';
const readProject = (folder) => JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'));
/** Every media file by its content. */
const mediaHashes = (folder) => readdirSync(join(folder, 'media'), { recursive: true })
  .map((name) => join(folder, 'media', name)).filter((file) => statSync(file).isFile())
  .map((file) => createHash('sha256').update(readFileSync(file)).digest('hex')).sort();
/** The fields of the first project that the second does not have, at any depth (#95). */
const lostFields = (before, after, at = 'project') => (before && typeof before === 'object'
  ? Object.keys(before).flatMap((key) => (after && typeof after === 'object' && key in after ? lostFields(before[key], after[key], `${at}.${key}`) : [`${at}.${key}`])) : []);
const automation = (page, id) => page.locator(`[data-automation-id="${id}"]`);

/** The key does nothing while the save before it is still ending: it is pressed again. */
const save = async (page, folder) => {
  const before = readProject(folder).savedAt;
  for (let tries = 0; readProject(folder).savedAt === before; tries += 1) {
    assert.ok(tries < 100, 'the project was not saved');
    if (tries % 10 === 0) await page.keyboard.press('Control+s');
    await page.waitForTimeout(100);
  }
};

const work = tempFolder('smoke');
const AUTOSAVE_OFF = { autosave_settings_v1: JSON.stringify({ enabled: false, minIntervalMs: 60000, debounceMs: 5000, recoverOnCrash: false }) };

mkdirSync(join(ROOT, 'test-results'), { recursive: true });

const checks = {
  'open, edit, generate, save and open again': async () => {
    const folder = makeProject('legacy', join(work, 'legacy'));
    const original = readProject(folder);
    original.reviewData.changeRequests.push({ id: 'damaged', type: 'environment', targetName: 7, note: 5 });
    // Nothing shows these since #103; they are still the user's.
    original.collaboration.chatThreads = [{ id: 'c1', title: 'Notes', messages: [{ id: 'm1', author: 'Reviewer', text: 'Darker, please.' }] }];
    original.collaboration.meetingLinks = [{ id: 'l1', title: 'Weekly', url: 'https://example.com/meet' }];
    original.collaboration.storageLinks = [{ id: 's1', label: 'Rushes', url: 'https://example.com/rushes' }];
    original.moduleExtras.compositions = { version: 1, comps: [{ id: 'c1', name: 'Title', nodes: [{ id: 'n1', type: 'text3d', params: { text: 'Hi' } }] }] };
    original.moduleExtras.soundMix = { version: 1, tracks: { a1: { gainDb: -6 } }, master: { normalizeOnExport: true } };
    // What the Edit page did before #108: titles, transitions, keyframes, speed ramps, and more tracks than can be added now.
    original.mediaItems.push({ ...original.mediaItems.find(({ type }) => type === 'image'), id: 'text-overlay-1', name: 'Title', generatedBy: 'Edit Title Tool' });
    const old = (id, more) => ({ ...original.timelineClips[0], id, start: 6, end: 8, ...more });
    original.timelineClips.push(
      old('title', { trackId: 'v2', mediaId: 'text-overlay-1', textConfig: { content: 'The end' }, keyframes: { opacity: [{ time: 0, value: 0 }, { time: 1, value: 1 }] } }),
      old('ramp', { speedRamp: { points: [{ source: 0, speed: 1 }, { source: 2, speed: 3 }], ease: 'linear', audio: 'mute' }, transitionOut: { type: 'fade', duration: 0.5 } }),
    );
    writeFileSync(join(folder, 'project.json'), JSON.stringify(original));
    const oldClips = (project) => project.timelineClips.map(({ id, trackId, effect, effects, filters, fxStack, textConfig, keyframes, speedRamp, transitionOut }) => ({ id, trackId, effect, effects, filters, fxStack, textConfig, keyframes, speedRamp, transitionOut }));
    const keptBackup = () => readFileSync(join(folder, 'project.pre-v3.backup.json'), 'utf8');
    const before = mediaHashes(folder);
    const home = join(work, 'home');
    const requests = [];

    const first = await startApp({ home, localStorage: AUTOSAVE_OFF, env: { PROVIDER_MODE: 'mock' } });
    try {
      await openProject(first, folder);
      await goToPhase(first.page, 'script');
      await first.page.getByPlaceholder(LOGLINE).fill('The storm passes at dawn.');
      await goToWorkspace(first.page, 'image_gen');
      await automation(first.page, 'image-gen.prompt').fill('A lamp by a window');
      await automation(first.page, 'image-gen.generate').click();
      await automation(first.page, 'image-gen.status').getByText('added to your project').waitFor();
      await save(first.page, folder);
      assert.deepEqual(first.errors, []);
      await first.page.screenshot({ path: join(ROOT, 'test-results/smoke-saved.png') });
      requests.push(...readdirSync(join(first.dataFolder, 'paid-jobs')).filter((name) => name.endsWith('.json')));
    } finally {
      await first.close();
    }
    assert.equal(requests.length, 1, `one image is one paid request, also after saving: ${requests.join(', ')}`);

    const saved = readProject(folder);
    assert.equal(saved.storyBible.logline, 'The storm passes at dawn.');
    assert.deepEqual(lostFields(original, saved), []);
    assert.deepEqual(saved.moduleExtras.compositions, original.moduleExtras.compositions, 'compositions of the page removed in #105');
    assert.deepEqual(saved.moduleExtras.soundMix, original.moduleExtras.soundMix, 'mix of the Sound page removed in #107');
    assert.equal(saved.timelineClips.filter((clip) => clip.fxStack).length, 1, 'GPU effects removed in #104');
    for (const field of ['avatars', 'nodeGraph', 'designCanvas']) assert.deepEqual(saved[field], original[field], `${field} of the pages removed in #107`);
    for (const field of ['setDesign', 'sceneMap', 'previs', 'worldGen']) assert.deepEqual(saved[field], original[field], `${field} of the 3D pages removed in #106`);
    for (const [part, value] of Object.entries(original.collaboration)) assert.deepEqual(saved.collaboration[part], value, part);
    assert.equal(saved.projectHub.shotPrompts.length, 6);
    assert.deepEqual(oldClips(saved), oldClips(original), 'looks, titles, ramps and tracks removed in #108');
    assert.equal(saved.mediaItems.length, 4, 'the new image is in the Library');
    const after = mediaHashes(folder);
    assert.equal(after.length, before.length + 1, 'one new file');
    assert.deepEqual(before.filter((hash) => !after.includes(hash)), [], 'and no other copied or changed');

    const second = await startApp({ localStorage: AUTOSAVE_OFF });
    try {
      await openProject(second, folder);
      await goToPhase(second.page, 'script');
      assert.equal(await second.page.getByPlaceholder(LOGLINE).inputValue(), 'The storm passes at dawn.');
      // Looking at a workspace writes its part again: nothing of it may be lost (compared below).
      await goToWorkspace(second.page, 'edit');
      await second.page.locator('.nle-clip').first().waitFor();
      assert.ok(await second.page.getByTestId('removed-look').count(), 'the clips say their old effects no longer show');
      await second.page.getByTestId('removed-notice').getByText('1 title is left out').waitFor();
      await second.page.screenshot({ path: join(ROOT, 'test-results/smoke-old-timeline.png') });
      await second.page.waitForTimeout(500);
      const bar = second.page.locator('.post-pagebar__page');
      for (let index = 0, pages = await bar.count(); index < pages; index += 1) {
        await second.page.keyboard.press(`Control+Shift+Digit${index + 1}`);
        await second.page.locator(`.post-pagebar__page:nth-child(${index + 1})[aria-selected="true"]`).waitFor();
        assert.match(await bar.nth(index).getAttribute('title'), new RegExp(`Shift \\+ ${index + 1}\\)$`));
      }
      await goToWorkspace(second.page, 'export');
      const mixNotice = second.page.getByTestId('mix-notice');
      await mixNotice.waitFor();
      const effectsNotice = second.page.getByTestId('removed-notice');
      await effectsNotice.waitFor();
      for (const notice of [mixNotice, effectsNotice]) assert.ok(await notice.evaluate((note) => note.scrollWidth <= note.clientWidth && getComputedStyle(note).whiteSpace !== 'nowrap'), 'the notice shows all of its text');
      await save(second.page, folder);
      await save(second.page, folder);
      assert.deepEqual(second.errors, []);
    } finally {
      await second.close();
    }
    assert.deepEqual(mediaHashes(folder), after, 'saving again writes no media');
    assert.equal(readProject(folder).version, 3);
    assert.equal(keptBackup(), JSON.stringify(original), 'the project from before format 3, after three saves (#96)');
    assert.deepEqual(lostFields(original, readProject(folder)), []);
    assert.deepEqual(oldClips(readProject(folder)), oldClips(original), 'also after the Edit page was open');
  },

  'moved folder and waiting tasks': async () => {
    for (const [kind, shots] of [['moved', 4], ['pending', 2]]) {
      const folder = makeProject(kind, join(work, kind));
      const before = mediaHashes(folder);
      const media = readProject(folder).mediaItems;
      const session = await startApp({ localStorage: AUTOSAVE_OFF });
      try {
        await openProject(session, folder);
        await goToPhase(session.page, 'storyboard');
        await session.page.waitForFunction((count) => [...document.images].filter((image) => image.src.includes('/storyboards/') && image.naturalWidth > 0).length >= count, shots);
        await save(session.page, folder);
        assert.deepEqual(session.errors, [], kind);
      } finally {
        await session.close();
      }
      const saved = readProject(folder);
      assert.equal(saved.projectHub.shotPrompts.length, shots);
      assert.deepEqual(saved.mediaItems.map(({ id, path }) => ({ id, path })), media.map(({ id, path }) => ({ id, path })), kind);
      assert.deepEqual(mediaHashes(folder), before, `${kind}: no media written, copied or lost`);
      if (kind !== 'pending') continue;
      // They were paid: each stays in its place until its result is collected.
      const ids = (tasks) => (tasks ?? []).map(({ taskId }) => taskId);
      const shot = saved.projectHub.shotPrompts.find((entry) => entry.shot === 2);
      assert.deepEqual([ids(shot.runwayPendingTasks), ids(saved.videoRunwayPendingTasks)], [['00000000-0000-4000-8000-000000000001'], ['00000000-0000-4000-8000-000000000002']]);
    }
  },

  'a project of a newer app is only read, and a damaged one says so': async () => {
    const newer = makeProject('future', join(work, 'future'));
    const damaged = makeProject('moved', join(work, 'damaged'));
    const good = readFileSync(join(damaged, 'project.json'), 'utf8');
    writeFileSync(join(damaged, 'project.backup.json'), good);
    writeFileSync(join(damaged, 'project.json'), good.slice(0, 500));
    const files = () => readdirSync(newer, { recursive: true }).sort().filter((name) => statSync(join(newer, name)).isFile()).map((name) => [name, readFileSync(join(newer, name), 'base64')]);
    const before = files();
    const session = await startApp({ localStorage: { autosave_settings_v1: JSON.stringify({ enabled: true, minIntervalMs: 0, debounceMs: 100, recoverOnCrash: false }) } });
    const said = [];
    session.page.on('dialog', (dialog) => { said.push(dialog.message()); void dialog.accept(); });
    try {
      const { page } = session;
      const notice = page.getByRole('alert').filter({ hasText: 'project folder' });
      await openProject(session, newer);
      await notice.getByText('Read-only project').waitFor();
      await page.screenshot({ path: join(ROOT, 'test-results/smoke-read-only.png') });
      await goToPhase(page, 'script');
      await page.getByPlaceholder(LOGLINE).fill('Not to be saved.');
      await page.waitForTimeout(1000); // the autosave is due after 100 ms
      await page.keyboard.press('Control+s');
      await notice.getByRole('button', { name: 'Close' }).click();
      await notice.waitFor({ state: 'detached' });
      assert.ok(said.some((text) => text.includes('project format 4')), `Ctrl+S says why: ${said}`);
      assert.deepEqual(files(), before, 'not a byte changed');
    } finally {
      await session.close();
    }
    const second = await startApp({ localStorage: AUTOSAVE_OFF });
    try {
      await openProject(second, damaged);
      await second.page.getByRole('alert').getByText('The previous save was opened').waitFor();
      await second.page.getByRole('alert').getByText('project.unreadable.json').waitFor();
      await second.page.screenshot({ path: join(ROOT, 'test-results/smoke-recovered.png') });
      assert.deepEqual(second.errors, []);
    } finally {
      await second.close();
    }
    assert.equal(readFileSync(join(damaged, 'project.unreadable.json'), 'utf8'), good.slice(0, 500));
    assert.deepEqual(readProject(damaged), JSON.parse(good));
  },

  'before a project is chosen the keyboard stays in its window (#166)': async () => {
    const session = await startApp();
    try {
      const { page } = session;
      const isInside = () => page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="project-gate"]')));
      assert.ok(await isInside(), 'at the start');
      for (let press = 0; press < 25; press += 1) {
        await page.keyboard.press(press < 15 ? 'Tab' : 'Shift+Tab');
        assert.ok(await page.evaluate(() => document.activeElement === document.body) || await isInside(), `press ${press}`);
      }
      await page.evaluate(() => document.activeElement?.blur()); // the first goes to nobody, the others to the window
      for (const keys of ['Control+Shift+P', 'Control+Shift+I', 'Control+,']) await page.keyboard.press(keys);
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.pricing-screen').count(), 0, 'the shortcuts of the page neither');
      assert.equal(await page.getByRole('dialog').count(), 1);
      assert.deepEqual(session.errors, []);
    } finally { await session.close(); }
  },

  'an address outside is refused and fails the run': async () => {
    const session = await startApp();
    try {
      await session.page.evaluate(() => Promise.all([
        fetch('https://example.com/').catch(() => undefined), // the server sends it for the page
        new Promise((done) => { const image = new Image(); image.onerror = done; image.src = 'https://picture.example.com/a.png'; }),
      ]));
    } finally {
      await assert.rejects(session.close(), ({ message }) => { assert.deepEqual(message.split('\n').slice(1).sort(), ['main example.com:443', 'page GET https://picture.example.com/a.png']); return true; });
    }
  },
};

let failed = 0;
try {
  // They do not share anything: each has its own app and folders.
  await Promise.all(Object.entries(checks).map(async ([name, check]) => {
    try { await check(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
  }));
} finally {
  clean(work);
}
process.exitCode = failed ? 1 : 0;
