/**
 * The way every project goes: open, edit, generate with a made-up provider, save, close and open again.
 *
 *   npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:e2e
 *
 * No key is real and nothing leaves the computer: the last check proves that an attempt fails the run.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { makeProject, png } from '../fixtures/make-projects.mjs';
import { ROOT, clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const GEMINI = 'generativelanguage.googleapis.com';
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

/** Answers Gemini with a picture; `asked` gets each request. */
const fakeGemini = (page, asked, picture) => page.route(`https://${GEMINI}/**`, async (route) => {
  asked.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
  if (!asked.at(-1).endsWith(':generateContent')) return route.abort();
  return route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    body: JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ inlineData: { mimeType: 'image/png', data: picture.toString('base64') } }] }, finishReason: 'STOP' }] }),
  });
});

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
    const picture = png(4242);
    const asked = [];

    const first = await startApp({ localStorage: { ...AUTOSAVE_OFF, gemini_api_key: 'made-up-key' }, fakes: [GEMINI] });
    try {
      await fakeGemini(first.page, asked, picture);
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
    } finally {
      await first.close();
    }
    assert.equal(asked.length, 1, `one image is one request, also after saving: ${asked.join(', ')}`);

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
    const added = createHash('sha256').update(picture).digest('hex');
    assert.deepEqual(mediaHashes(folder), [...before, added].sort(), 'one new file, and no other copied or changed');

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
    assert.deepEqual(mediaHashes(folder), [...before, added].sort(), 'saving again writes no media');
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

  'an address outside is refused and fails the run': async () => {
    const server = createServer((_, response) => response.end('ok'));
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    const { port } = server.address();
    const session = await startApp({ ports: [port], fakes: ['unanswered.example.com'] }).catch((error) => { server.close(); throw error; });
    let answered;
    try {
      const { page, app } = session;
      answered = await page.evaluate(async (own) => {
        const call = (url, init) => fetch(url, { mode: 'no-cors', ...init }).then(() => true, () => false);
        const cancelled = new AbortController();
        const late = call('https://cancelled.example.com/', { signal: cancelled.signal });
        cancelled.abort();
        const socket = new Promise((done) => { const ws = new WebSocket('wss://socket.example.com/'); ws.onopen = () => done(true); ws.onerror = () => done(false); });
        return Promise.all([call(`http://127.0.0.1:${own}/`), call('https://example.com/'), call('https://203.0.113.7/'), call('http://127.0.0.1:11434/'), call('http://192.168.200.200/'), late, socket, call('https://unanswered.example.com/')]);
      }, port);
      await app.evaluate(async ({ net }) => {
        const quiet = async (call) => { try { await call(); } catch { /* the log tells */ } };
        await quiet(() => fetch('https://203.0.113.8/'));
        await quiet(() => net.fetch('https://net.example.com/'));
        await quiet(() => process.getBuiltinModule('dns').promises.resolve4('dns.example.com'));
      });
    } finally {
      server.close();
      await assert.rejects(session.close(), ({ message }) => {
        // A request cancelled before it starts may never exist; if it does, it is in the list.
        assert.deepEqual(message.split('\n').slice(1).filter((line) => !line.includes('cancelled')).sort(), [
          'main 203.0.113.8:443', 'main dns dns.example.com', 'page GET http://127.0.0.1:11434/', 'page GET http://192.168.200.200/', 'page GET https://203.0.113.7/',
          'page GET https://example.com/', 'page GET https://net.example.com/', 'page GET https://unanswered.example.com/ (not answered by the test)', 'page GET wss://socket.example.com/',
        ]);
        return true;
      });
    }
    assert.deepEqual(answered, [true, false, false, false, false, false, false, false]);
  },

  'a browser opens the build straight into the studio': async () => {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
    const dist = join(ROOT, 'dist');
    const server = createServer((request, response) => {
      const file = join(dist, decodeURIComponent(new URL(request.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      try {
        const body = readFileSync(file);
        response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
      } catch { response.writeHead(404).end(); }
    });
    await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
    const { port } = server.address();
    const session = await startApp({ ports: [port] });
    try {
      const opened = session.app.waitForEvent('window');
      // Without the preload script a window has no more than a browser gives.
      await session.app.evaluate(({ BrowserWindow }, url) => { void new BrowserWindow({ width: 1600, height: 1000, webPreferences: { partition: 'plain-browser' } }).loadURL(url); }, `http://127.0.0.1:${port}/`);
      const page = await opened;
      await page.getByTestId('project-gate').or(page.getByTestId('onboarding')).or(page.locator('[data-studio-action^="workspace:"]')).first().waitFor();
      assert.equal(await page.evaluate(() => typeof window.electron), 'undefined');
      assert.equal(await page.getByText(/sign in|log in|subscribe|create account/i).count(), 0);
      await page.screenshot({ path: join(ROOT, 'test-results/smoke-browser.png') });
    } finally {
      server.close();
      await session.close();
    }
  },
};

let failed = 0;
try {
  // They do not share anything: each has its own app and folders.
  // The browser version reaches no provider yet (#119), and the last ones are about the desktop app.
  const inBrowser = ['moved folder and waiting tasks', 'a project of a newer app is only read, and a damaged one says so'];
  await Promise.all(Object.entries(checks).filter(([name]) => !process.env.E2E_BROWSER || inBrowser.includes(name)).map(async ([name, check]) => {
    try { await check(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
  }));
} finally {
  clean(work);
}
process.exitCode = failed ? 1 : 0;
