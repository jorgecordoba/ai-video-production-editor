/**
 * What only the browser version has (#116): the start address, the folder picker, questions in the page, long takes given
 * by parts, two tabs, and a server that is started again. The other tests run in it with E2E_BROWSER=1.
 * Needs `npm run build` and a Chrome, or STUDIO_BROWSER; no display.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { makeProject } from '../fixtures/make-projects.mjs';
import { ROOT, clean, goToPhase, goToWorkspace, openProject, startBrowserApp, tempFolder } from './lib.mjs';

const run = promisify(execFile);
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const work = realpathSync(tempFolder('server'));
const AUTOSAVE_OFF = { autosave_settings_v1: JSON.stringify({ enabled: false }) };
const readProject = (folder) => JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'));
const until = async (what, isTrue) => { for (let tries = 0; !(await isTrue()); tries += 1) { assert.ok(tries < 150, `never happened: ${what}`); await new Promise((done) => { setTimeout(done, 100); }); } };
const save = async (page, folder) => {
  const before = readProject(folder).savedAt;
  let presses = 0;
  await until('the save', async () => { if (presses++ % 10 === 0) await page.keyboard.press('Control+s'); return readProject(folder).savedAt !== before; });
};
mkdirSync(join(ROOT, 'test-results'), { recursive: true });

const checks = {
  'a new project in a new folder, opened again after a reload': async () => {
    const root = join(work, 'new');
    mkdirSync(root);
    const studio = await startBrowserApp({ roots: [root], localStorage: AUTOSAVE_OFF });
    try {
      const { page } = studio;
      await page.getByTestId('project-gate.name').fill('Película ñ #1');
      await page.getByTestId('project-gate.pick-parent').click();
      const picker = page.getByTestId('backend-question');
      await picker.getByTestId('folder-picker.entry').filter({ hasText: root }).click();
      await picker.getByRole('button', { name: 'New folder' }).click();
      await picker.getByLabel('Name of the new folder').fill('My films');
      await picker.getByRole('button', { name: 'Create' }).click();
      await picker.getByTestId('folder-picker.path').getByText('My films').waitFor();
      await page.screenshot({ path: join(ROOT, 'test-results/server-picker.png') });
      await picker.getByTestId('backend-question.accept').click();
      await picker.waitFor({ state: 'detached' });
      await page.getByTestId('project-gate.create').click();
      await page.getByTestId('project-gate').waitFor({ state: 'detached' });
      const [name] = readdirSync(join(root, 'My films'));
      const folder = join(root, 'My films', name);
      await goToPhase(page, 'script');
      await page.getByPlaceholder('In a world where...').fill('Saved from a browser.');
      await save(page, folder);
      assert.equal(readProject(folder).storyBible.logline, 'Saved from a browser.');
      page.on('dialog', (dialog) => { void dialog.accept(); });
      await page.reload();
      await page.getByTestId('project-gate').waitFor({ state: 'detached' });
      await goToPhase(page, 'script'); // the last project opens by itself
      assert.equal(await page.getByPlaceholder('In a world where...').inputValue(), 'Saved from a browser.');
      assert.deepEqual(studio.errors, []);
    } finally { await studio.close(); }
  },

  'a long take plays to its end and is scrubbed by parts': async () => {
    const folder = makeProject('legacy', join(work, 'long'));
    // Noise, so that it is large: more than three parts of 4 MiB.
    await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=640x360:r=24,geq=random(1)*255:128:128', '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', join(folder, 'media/long.mp4')]);
    assert.ok(statSync(join(folder, 'media/long.mp4')).size > 13 * 1024 * 1024, 'the file is large enough');
    const studio = await startBrowserApp({ localStorage: AUTOSAVE_OFF });
    try {
      const { page } = studio;
      const parts = [];
      page.on('response', (response) => { if (response.url().endsWith('/long.mp4')) parts.push([response.status(), Number(response.headers()['content-length'])]); });
      const [address] = await Promise.all([
        page.waitForResponse(async (response) => (response.url().endsWith('/project/loadProject') || response.url().includes('/calls/')) // the first of these can be the answer to something else
          && Boolean((await response.json().catch(() => null))?.projectId)).then(async (response) => `${studio.origin}/api/v1/projects/${(await response.json()).projectId}/files/media/long.mp4`),
        openProject(studio, folder),
      ]);
      const played = await page.evaluate(async (src) => {
        const video = Object.assign(document.createElement('video'), { src, muted: true, playbackRate: 2 });
        document.body.append(video);
        const event = (name) => new Promise((done, fail) => { video.addEventListener(name, done, { once: true }); video.addEventListener('error', () => fail(new Error(video.error.message)), { once: true }); });
        const ended = event('ended');
        await video.play();
        await ended;
        const at = [];
        for (const time of [5.5, 0.5, 4, 2, 5.9, 0]) { const there = event('seeked'); video.currentTime = time; await there; at.push([time, video.readyState >= 2]); }
        const canvas = document.createElement('canvas');
        canvas.getContext('2d').drawImage(video, 0, 0);
        canvas.toDataURL(); // throws when the picture is another site's
        const { duration } = video;
        video.remove();
        return { duration, at };
      }, address);
      assert.ok(Math.abs(played.duration - 6) < 0.1);
      assert.ok(played.at.every(([, isThere]) => isThere), JSON.stringify(played.at));
      // Some are put together by the browser, from the parts it keeps.
      assert.ok(parts.every(([status]) => status === 206) && parts.filter(([, size]) => size <= 4 * 1024 * 1024).length >= 4, JSON.stringify(parts));
      assert.deepEqual(studio.errors, []);
    } finally { await studio.close(); }
  },

  'the storyboard PDF, and a folder that leads out of the project': async () => {
    const folder = makeProject('moved', join(work, 'boards'));
    const outside = join(work, 'elsewhere');
    mkdirSync(outside);
    const studio = await startBrowserApp({ roots: [work], localStorage: AUTOSAVE_OFF });
    try {
      const { page } = studio;
      await openProject(studio, folder);
      await goToPhase(page, 'storyboard');
      await page.getByRole('button', { name: 'Export PDF' }).click();
      const question = page.getByTestId('backend-question');
      await question.waitFor();
      const name = question.getByLabel('Name', { exact: true });
      await until('the folder of the project', async () => (await question.getByTestId('folder-picker.path').innerText()) !== 'Approved folders' || (await question.getByTestId('folder-picker.entry').count()) > 0);
      if (await question.getByTestId('folder-picker.path').innerText() === 'Approved folders') await question.getByTestId('folder-picker.entry').first().click();
      await name.fill('Boards ñ.pdf');
      const where = await question.getByTestId('folder-picker.path').innerText();
      const said = [];
      page.on('dialog', (dialog) => { said.push(dialog.message()); void dialog.dismiss().catch(() => undefined); });
      await question.getByTestId('backend-question.accept').click();
      await until('the PDF', () => { assert.deepEqual(said, []); return existsSync(join(where, 'Boards ñ.pdf')); });
      const pdf = readFileSync(join(where, 'Boards ñ.pdf'));
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
      assert.ok(pdf.includes('/Subtype /Image'), 'its pictures are in it');
      assert.deepEqual(studio.errors, []);

      // The exports of this project are kept elsewhere: the page asks, and a no is a no.
      if (existsSync(join(folder, 'exports'))) renameSync(join(folder, 'exports'), join(folder, 'old exports'));
      symlinkSync(outside, join(folder, 'exports'));
      await goToWorkspace(page, 'export');
      const start = page.locator('[data-automation-id="export.start"]');
      if (await start.isEnabled()) {
        await start.click();
        await question.getByTestId('backend-question.detail').getByText(outside).waitFor();
        await page.screenshot({ path: join(ROOT, 'test-results/server-question.png') });
        await question.getByTestId('backend-question.cancel').click();
        await question.waitFor({ state: 'detached' });
      }
      assert.deepEqual(readdirSync(outside), []);
    } finally { await studio.close(); }
  },

  'a provider says that it is not in the browser version, and nothing is left waiting (#116)': async () => {
    const studio = await startBrowserApp({ localStorage: { ...AUTOSAVE_OFF, gemini_api_key: 'fake-key' } });
    try {
      const { page } = studio;
      await openProject(studio, makeProject('pending', join(work, 'provider')));
      await goToWorkspace(page, 'image_gen');
      await page.locator('textarea').first().fill('A red boat');
      await page.getByRole('button', { name: /^Create Image/ }).first().click();
      await page.getByText(/does not work in the browser version yet/).first().waitFor({ timeout: 10_000 });
      assert.equal(await page.getByText('running', { exact: true }).count(), 0);
    } finally { await studio.close(); }
  },

  'two tabs, a second use of the address, and a server started again': async () => {
    const folder = makeProject('pending', join(work, 'tabs'));
    const studio = await startBrowserApp({ localStorage: AUTOSAVE_OFF });
    try {
      const { page } = studio;
      await openProject(studio, folder);
      const other = await studio.newPage();
      await other.getByTestId('project-gate').waitFor({ state: 'detached' }); // the last project opens by itself
      await goToWorkspace(other, 'cloud_sync');
      await other.getByText(/^Editing lock:/).waitFor();
      await goToPhase(page, 'script');
      await page.getByPlaceholder('In a world where...').fill('From the first tab.');
      await save(page, folder);

      // The other tab has the project as it was before: its save would erase this one, so it is refused.
      await goToWorkspace(other, 'project');
      await goToPhase(other, 'script');
      await other.getByPlaceholder('In a world where...').fill('From the second tab.');
      const refusal = other.waitForEvent('dialog');
      await other.keyboard.press('Control+s');
      const dialog = await refusal;
      assert.match(dialog.message(), /saved in another window/);
      await dialog.accept();
      await other.getByText('Not saved', { exact: true }).first().waitFor();
      assert.equal(readProject(folder).storyBible.logline, 'From the first tab.');
      await other.close();

      const again = await studio.context.newPage();
      const answer = await again.goto(studio.address);
      assert.equal(answer.status(), 403);
      await again.close();

      // Another session is another cookie: this page says that it lost its own, and keeps what it has.
      await studio.context.clearCookies();
      await page.getByPlaceholder('In a world where...').fill('Not saved yet.');
      await page.keyboard.press('Control+s');
      await page.getByRole('dialog', { name: 'The app lost its session' }).waitFor();
      await page.screenshot({ path: join(ROOT, 'test-results/server-lost-session.png') });
      await page.getByRole('dialog', { name: 'The app lost its session' }).getByRole('button', { name: 'Close' }).click();
      assert.equal(await page.getByPlaceholder('In a world where...').inputValue(), 'Not saved yet.');
      assert.equal(readProject(folder).storyBible.logline, 'From the first tab.');

      // A page without a session says what to do instead of staying empty.
      const stranger = await studio.context.newPage();
      await stranger.goto(studio.origin);
      await stranger.getByText('Open the address that the server printed when it started').waitFor();
      await stranger.screenshot({ path: join(ROOT, 'test-results/server-no-session.png') });
    } finally { await studio.close(); }
  },
};

let failed = 0;
try {
  const entries = Object.entries(checks);
  // Two at a time: each has its own server, browser and folders.
  await Promise.all([0, 1].map(async (half) => {
    for (const [index, [name, check]] of entries.entries()) if (index % 2 === half) {
      try { await check(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
    }
  }));
} finally {
  clean(work);
}
process.exitCode = failed ? 1 : 0;
