/**
 * Review, run, take and recovery without keys, money or network (#124): the app is started with PROVIDER_MODE=mock and
 * answers the providers itself. Needs a display and `npm run build`.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject } from '../fixtures/make-projects.mjs';
import { ROOT, clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const { isMockFile } = createRequire(import.meta.url)('../../electron/mock/mock-media.js');
const work = tempFolder('mock');
const readProject = (folder) => JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'));
const mockFiles = async (folder) => {
  const files = readdirSync(join(folder, 'media'), { recursive: true }).map((name) => join(folder, 'media', name)).filter((file) => statSync(file).isFile());
  const isMock = await Promise.all(files.map(isMockFile));
  return files.filter((_, index) => isMock[index]).map((file) => file.slice(folder.length + 1).replaceAll('\\', '/'));
};
const until = async (page, what, isTrue) => {
  for (let tries = 0; !(await isTrue()); tries += 1) {
    assert.ok(tries < 200, `never happened: ${what}`);
    await page.waitForTimeout(100);
  }
};
const save = async (page, folder) => {
  const before = readProject(folder).savedAt;
  let presses = 0;
  await until(page, 'the save', async () => { if (presses++ % 10 === 0) await page.keyboard.press('Control+s'); return readProject(folder).savedAt !== before; });
};
/** What the pages say when a provider refuses is written to the console too. */
const start = (options = {}) => startApp({ ...options, answersItself: true, env: { PROVIDER_MODE: 'mock', ...options.env }, localStorage: { autosave_settings_v1: JSON.stringify({ enabled: false, minIntervalMs: 60000, debounceMs: 5000, recoverOnCrash: false }), ...options.localStorage } });
const chooseVideoModel = (folder, modelId) => ({ video_workspace_ui_prefs_v1: JSON.stringify({ [folder.toLowerCase()]: { modelId } }) });

const video = (page) => {
  const panel = page.getByTestId('video-gen.action-panel');
  return {
    panel,
    generate: async (prompt) => {
      await page.getByPlaceholder('Describe the action, subject, mood').fill(prompt);
      await panel.getByRole('button', { name: 'Generate Video' }).click();
    },
  };
};

const checks = {
  'an image and a video at $0, marked in the picture, in the file and at the export': async () => {
    const folder = makeProject('legacy', join(work, 'takes'));
    const first = await start({ localStorage: chooseVideoModel(folder, 'wan-v27-t2v-fal') });
    try {
      const { page } = first;
      await openProject(first, folder);
      await page.getByTestId('provider-mode').getByText('Mock mode').waitFor();
      await goToWorkspace(page, 'image_gen');
      await page.locator('[data-automation-id="image-gen.prompt"]').fill('A lamp by a window');
      await page.locator('[data-automation-id="image-gen.generate"]').click();
      await page.locator('[data-automation-id="image-gen.status"]').getByText('added to your project').waitFor();
      await goToWorkspace(page, 'video_gen');
      await video(page).generate('A lamp flickers');
      const take = page.locator('video[src]').first();
      await take.waitFor();
      await until(page, 'the take plays', () => take.evaluate((element) => element.readyState >= 1 && element.videoWidth > 0));
      await save(page, folder);
      await page.screenshot({ path: join(ROOT, 'test-results/mock-takes.png') });
      assert.deepEqual(first.errors, []);
      assert.equal(await page.evaluate(() => Object.entries({ ...localStorage }).some(([, value]) => value === 'mock-key')), false, 'the made-up key is stored nowhere');
    } finally { await first.close(); }

    const made = await mockFiles(folder);
    assert.deepEqual(made.map((name) => name.split('.').pop()).sort(), ['mp4', 'png']);
    const project = readProject(folder);
    const take = project.mediaItems.find(({ path }) => path?.endsWith('.mp4') && made.includes(path));
    assert.ok(take, 'the take is in the Library');
    project.timelineClips[0].mediaId = take.id;
    writeFileSync(join(folder, 'project.json'), JSON.stringify(project));

    // The real mode tells it too: that is where it would matter.
    const second = await startApp();
    try {
      await openProject(second, folder);
      assert.equal(await second.page.getByTestId('provider-mode').count(), 0);
      await goToWorkspace(second.page, 'export');
      await second.page.getByTestId('mock-notice').getByText('1 file of this cut is mock media').first().waitFor();
      await second.page.screenshot({ path: join(ROOT, 'test-results/mock-export.png') });
    } finally { await second.close(); }
  },

  'a window of paid work never covers another page, and nothing is paid by a key meant for something else': async () => {
    const folder = makeProject('legacy', join(work, 'windows'));
    // A take that cannot be read any more: a save asks what to do with it.
    const project = readProject(folder);
    project.projectHub.shotPrompts[0].pendingVideoVersions = [{ url: 'https://gone.example.com/take.mp4' }];
    writeFileSync(join(folder, 'project.json'), JSON.stringify(project));
    const session = await start();
    const { page } = session;
    const review = page.getByTestId('filming-review.cancel');
    const regenerate = page.getByRole('button', { name: /Regenerate/ }).first();
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    const toStoryboard = async () => {
      await goToWorkspace(page, 'project');
      await goToPhase(page, 'storyboard');
      await page.getByText('1.1', { exact: true }).first().click();
      await regenerate.waitFor();
    };
    try {
      await openProject(session, folder);
      await toStoryboard();
      await regenerate.click();
      await review.waitFor();
      await page.keyboard.press('Control+Shift+2');
      await review.waitFor({ state: 'detached' });

      // The page is left while the step is being prepared: it is asked there, and Enter is a no.
      await toStoryboard();
      await regenerate.evaluate((button) => {
        button.click();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '@', code: 'Digit2', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      await review.waitFor();
      assert.equal(await regenerate.count(), 0, 'the Storyboard was left');
      assert.equal(await focused(), 'filming-review.cancel');
      await review.click();
      await review.waitFor({ state: 'detached' });

      // Space goes down before the window opens and comes up over its pay button.
      await toStoryboard();
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.down('Space');
      await regenerate.evaluate((button) => button.click());
      await review.waitFor();
      assert.equal(await focused(), 'filming-review.film');
      await page.keyboard.up('Space');
      await review.click();
      assert.deepEqual(await mockFiles(folder), []);

      await page.keyboard.press('Control+s');
      const question = page.getByRole('button', { name: 'Save and keep them pending' });
      await question.waitFor();
      await question.click();
      await until(page, 'the save', async () => readProject(folder).savedAt !== project.savedAt);
      assert.equal(readProject(folder).projectHub.shotPrompts[0].pendingVideoVersions.length, 1, 'the take stays');
      await page.screenshot({ path: join(ROOT, 'test-results/mock-windows.png') });
    } finally { await session.close(); }
  },

  'a refusal and a lost connection leave no take': async () => {
    const folder = makeProject('legacy', join(work, 'failures'));
    const session = await start({ localStorage: chooseVideoModel(folder, 'wan-v27-t2v-fal') });
    try {
      const { page } = session;
      await openProject(session, folder);
      await goToWorkspace(page, 'video_gen');
      const { panel, generate } = video(page);
      await generate('A cat [[mock:fail=moderation]]');
      await panel.getByText(/refused by moderation/i).first().waitFor();
      await generate('A cat [[mock:ambiguous]]');
      await panel.getByText(/refused by moderation/i).first().waitFor({ state: 'detached' });
      await panel.getByRole('button', { name: 'Generate Video' }).waitFor();
      await page.screenshot({ path: join(ROOT, 'test-results/mock-lost.png') });
      await save(page, folder);
    } finally { await session.close(); }
    assert.deepEqual(await mockFiles(folder), []);
  },

  'a request that is really sent fails the run': async () => {
    const session = await start();
    await session.app.evaluate(({ session: { defaultSession } }) => defaultSession.fetch('https://sent.example.com/', { bypassCustomProtocolHandlers: true }).catch(() => undefined));
    const answered = await session.page.evaluate(async () => (await fetch('https://not-sent.example.com/')).status);
    await assert.rejects(session.close(), ({ message }) => { assert.deepEqual(message.split('\n').slice(1), ['page GET https://sent.example.com/ (really sent)']); return true; });
    assert.equal(answered, 501);
  },

  'a task that was running when the app closed is collected afterwards': async () => {
    const folder = makeProject('legacy', join(work, 'restart'));
    const options = { localStorage: chooseVideoModel(folder, 'runway-seedance25') };
    const first = await start(options);
    try {
      await openProject(first, folder);
      await goToWorkspace(first.page, 'video_gen');
      await video(first.page).generate('A train leaves [[mock:slow=20]]');
      await until(first.page, 'the task is written down', async () => { try { return readFileSync(join(folder, 'pending-tasks.json'), 'utf8').includes('mock-v-'); } catch { return false; } });
    } finally { await first.close(); }
    // Another data folder: the task is in the project.
    const second = await start(options);
    try {
      await openProject(second, folder);
      await goToWorkspace(second.page, 'video_gen');
      const { panel } = video(second.page);
      await second.page.locator('video[src]').first().or(panel.getByRole('button', { name: /collect|check/i }).first()).waitFor();
      await second.page.screenshot({ path: join(ROOT, 'test-results/mock-restart.png') });
      for (let tries = 0; !(await second.page.locator('video[src]').count()); tries += 1) {
        assert.ok(tries < 40, 'the task was not collected');
        const button = panel.getByRole('button', { name: /collect|check/i }).first();
        if (await button.isEnabled({ timeout: 500 }).catch(() => false)) await button.click();
        await second.page.waitForTimeout(2000);
      }
      await save(second.page, folder);
    } finally { await second.close(); }
    assert.equal((await mockFiles(folder)).length, 1);
  },
};

mkdirSync(join(ROOT, 'test-results'), { recursive: true });
let failed = 0;
try {
  await Promise.all(Object.entries(checks).map(async ([name, check]) => {
    try { await check(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
  }));
} finally {
  clean(work);
}
process.exitCode = failed ? 1 : 0;
