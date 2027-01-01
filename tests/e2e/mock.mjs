/**
 * Review, run, take and recovery without keys, money or network (#124): the app is started with PROVIDER_MODE=mock and
 * answers the providers itself. Needs `npm run build`.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject } from '../fixtures/make-projects.mjs';
import { ROOT, clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const { isMockFile } = createRequire(import.meta.url)('../../server/services/mock/mock-media.js');
const work = tempFolder('mock');
const readProject = (folder) => JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'));
const mockFiles = async (folder) => {
  const files = readdirSync(join(folder, 'media'), { recursive: true }).filter((name) => !name.endsWith('.part')) // being written: it can be gone a moment later
    .map((name) => join(folder, 'media', name)).filter((file) => statSync(file).isFile());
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
const start = (options = {}) => startApp({ ...options, env: { PROVIDER_MODE: 'mock', ...options.env }, localStorage: { autosave_settings_v1: JSON.stringify({ enabled: false, minIntervalMs: 60000, debounceMs: 5000, recoverOnCrash: false }), ...options.localStorage } });
const chooseVideoModel = (folder, modelId) => ({ video_workspace_ui_prefs_v1: JSON.stringify({ [folder.toLowerCase()]: { modelId } }) });

const video = (page) => {
  const panel = page.getByTestId('video-gen.action-panel');
  return {
    panel,
    generate: async (prompt) => {
      await page.getByPlaceholder('Describe the action, subject, mood').fill(prompt);
      await panel.getByRole('button', { name: 'Create Video' }).click();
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
    project.projectHub.shotPrompts[0].contextReferences = [{ id: 'old', name: 'Pier', purpose: 'Wet wood. Multimodal similarity 80%.', tag: 'other' }];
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
      // Its take is on a site, which opening the project would contact (#269).
      let asked = '';
      page.once('dialog', (dialog) => { asked = dialog.message(); void dialog.accept(); });
      await openProject(session, folder);
      assert.match(asked, /loads pictures, videos or sounds from the internet:\s+gone\.example\.com\s/);
      await toStoryboard();
      await regenerate.click();
      await review.waitFor();
      // What context memory picks is there, and its score is in no text, a saved one included (#193).
      const dialog = page.getByRole('dialog', { name: /Review before generating/ });
      assert.match(await dialog.innerText(), /suggested by Smart reference matching/);
      assert.match(await page.getByTestId('filming-review.prompt').inputValue(), /Pier - Wet wood\./);
      assert.doesNotMatch(`${await dialog.innerText()} ${await page.getByTestId('filming-review.prompt').inputValue()}`, /similarity/i);
      // No window opens behind the one that asks for money, which keeps the focus (#198).
      const before = await focused();
      await page.keyboard.press('Control+,');
      assert.equal(await page.getByRole('dialog', { name: 'Settings' }).count(), 0);
      assert.equal(await focused(), before);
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

      // Space goes down before the window opens and comes up over it: it neither answers nor pays (#235).
      await toStoryboard();
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.down('Space');
      await regenerate.evaluate((button) => button.click());
      await review.waitFor();
      assert.equal(await focused(), 'filming-review.cancel', 'the first Enter could pay');
      await page.keyboard.up('Space');
      assert.equal(await review.count(), 1, 'a key from before answered');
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
      await panel.getByRole('button', { name: 'Create Video' }).waitFor();
      const lost = page.getByTestId('lost-paid-requests');
      await lost.getByText('We do not know if this was charged; check with fal').waitFor();
      await page.screenshot({ path: join(ROOT, 'test-results/mock-lost.png') });
      await lost.getByRole('button', { name: /^Mark as checked/ }).click();
      await lost.waitFor({ state: 'detached' });
      await save(page, folder);
    } finally { await session.close(); }
    assert.deepEqual(await mockFiles(folder), []);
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

  'a shot whose take was running when the page was reloaded is not paid again, and gets that take (#174)': async () => {
    const folder = makeProject('legacy', join(work, 'reloaded'));
    const project = readProject(folder);
    Object.assign(project.projectHub.shotPrompts[0], { motionPrompt: 'The lamp swings [[mock:slow=25]]' });
    writeFileSync(join(folder, 'project.json'), JSON.stringify(project));
    const session = await start();
    const { page } = session;
    const questions = [];
    page.on('dialog', (dialog) => { questions.push(dialog.message()); void (dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss()); });
    const film = page.getByRole('button', { name: 'Film Shot', exact: true }).first();
    const tasks = () => { try { return JSON.parse(readFileSync(join(folder, 'pending-tasks.json'), 'utf8')); } catch { return { shots: [], video: [] }; } };
    const records = () => readdirSync(join(session.dataFolder, 'paid-jobs')).length;
    try {
      await openProject(session, folder);
      await goToPhase(page, 'filming');
      await film.click();
      await page.getByTestId('filming-review.film').click();
      await until(page, 'the task is on its shot', () => tasks().shots[0]?.tasks.length === 1);
      assert.deepEqual(tasks().video, []);
      await save(page, folder);
      await page.reload();
      await goToPhase(page, 'filming');
      const notice = page.getByTestId('runway-pending-tasks');
      await notice.getByText('fal task not collected:').waitFor();
      await page.screenshot({ path: join(ROOT, 'test-results/mock-reloaded-take.png') });
      const before = records();
      await film.click();
      await until(page, 'it asks', () => questions.some((text) => /already has a fal take that is paid for but not collected yet/.test(text)));
      assert.equal(await page.getByTestId('filming-review.film').count(), 0);
      assert.equal(records(), before, 'nothing was sent');
      const collect = notice.getByRole('button', { name: 'Collect' });
      // The file is there a moment before the shot has it, and the save after.
      for (let tries = 0; !readProject(folder).projectHub.shotPrompts[0].videoPath; tries += 1) {
        assert.ok(tries < 40, 'the shot did not get its take');
        if (await collect.isEnabled({ timeout: 500 }).catch(() => false)) await collect.click();
        else if (!(await collect.count())) await save(page, folder);
        await page.waitForTimeout(1000);
      }
      assert.deepEqual([(await mockFiles(folder)).length, tasks().shots, records()], [1, [], before]);
    } finally { await session.close(); }
  },

  'an image that Google answers after its project was left is in that project, and only there (#118)': async () => {
    const [folder, other] = ['answered', 'answered-other'].map((name) => realpathSync(makeProject('legacy', join(work, name))));
    const chosen = { image_workspace_ui_prefs_v1: JSON.stringify(Object.fromEntries([folder, other].map((path) => [path.toLowerCase(), { modelId: 'gemini-pro' }]))) };
    const session = await start({ localStorage: chosen });
    const { page } = session;
    const questions = [];
    page.on('dialog', (dialog) => { questions.push(dialog.message()); void dialog.accept(); });
    const change = async (to) => {
      await page.getByRole('button', { name: /Project menu/ }).first().click();
      await page.getByTestId('project-menu.open').click();
      await session.pickInPage(to);
      await until(page, 'the other project is open', () => page.evaluate((path) => JSON.parse(localStorage.getItem('recent_projects_v1') ?? '[]')[0]?.path === path, to));
    };
    const ask = async () => {
      await goToWorkspace(page, 'image_gen');
      await page.locator('[data-automation-id="image-gen.prompt"]').fill('A lamp by a window [[mock:slow=8]]');
      await page.locator('[data-automation-id="image-gen.generate"]').click();
      await page.locator('[data-automation-id="image-gen.status"]').getByText('Generating image').waitFor();
      await page.waitForTimeout(1500); // it has been sent
    };
    try {
      await openProject(session, folder);
      await ask();
      await change(other);
      assert.match(questions.at(-1), /1 paid generation is still running.*added to this project's Library/);
      await until(page, 'the image is in the folder of its project', async () => (await mockFiles(folder)).length === 1);
      await change(folder);
      await save(page, folder);
      const items = readProject(folder).mediaItems.filter(({ id }) => id.startsWith('gemini-pro-'));
      assert.deepEqual(items.map(({ path }) => path), await mockFiles(folder), 'and in its Library, once');

      // There and back before it ends.
      await ask();
      await change(other);
      await change(folder);
      await until(page, 'the second one is there', async () => { await save(page, folder); return readProject(folder).mediaItems.filter(({ id }) => id.startsWith('gemini-pro-')).length === 2; });
      await page.screenshot({ path: join(ROOT, 'test-results/mock-left.png') });
      assert.deepEqual(session.errors, []);
    } finally { await session.close(); }
    assert.equal((await mockFiles(folder)).length, 2);
    assert.deepEqual(await mockFiles(other), []);
  },

  'the app is killed while an image and a video are made: both are collected, and what got no answer is said (#118)': async () => {
    const folder = realpathSync(makeProject('legacy', join(work, 'killed')));
    const home = join(work, 'killed-home');
    const options = { home, localStorage: { ...chooseVideoModel(folder, 'wan-v27-t2v-fal'), image_workspace_ui_prefs_v1: JSON.stringify({ [folder.toLowerCase()]: { modelId: 'seedream-v5-lite-fal' } }) } };
    const records = join(home, 'server-data', 'paid-jobs');
    const running = () => { try { return readdirSync(records).filter((name) => name.endsWith('.json')).filter((name) => /"state":"running"/.test(readFileSync(join(records, name), 'utf8'))).length; } catch { return 0; } };
    const first = await start(options);
    const { page } = first;
    await openProject(first, folder);
    await goToWorkspace(page, 'image_gen');
    await page.locator('[data-automation-id="image-gen.prompt"]').fill('A lamp by a window [[mock:slow=15]]');
    await page.locator('[data-automation-id="image-gen.generate"]').click();
    await until(page, 'the image is written down', () => running() === 1);
    await goToWorkspace(page, 'video_gen');
    await video(page).generate('A train leaves [[mock:slow=15]]');
    await until(page, 'the video is written down', () => running() === 2);
    const gone = new Promise((done) => { first.server.once('exit', done); });
    first.server.kill('SIGKILL');
    await gone;
    await first.context.browser().close();
    // As if it had died before the project's own list was written, and while it was sending one more.
    rmSync(join(folder, 'pending-tasks.json'), { force: true });
    writeFileSync(join(records, 'lost-job-1.json'), JSON.stringify({ jobId: 'lost-job-1', state: 'sending', run: 'before', pid: first.server.pid, createdAt: Date.now(), provider: 'fal', label: 'fal · Lost one', kind: 'video', folderPath: folder }));

    const second = await start(options);
    try {
      const again = second.page;
      await openProject(second, folder);
      await again.getByTestId('lost-paid-requests').getByText('fal · Lost one').waitFor();
      await again.screenshot({ path: join(ROOT, 'test-results/mock-killed.png') });
      const collect = async (what) => {
        const button = again.getByTestId('runway-pending-tasks').getByRole('button', { name: 'Collect' });
        for (let tries = 0; (await mockFiles(folder)).length < what; tries += 1) {
          assert.ok(tries < 40, `result ${what} was not collected`);
          if (await button.isEnabled({ timeout: 500 }).catch(() => false)) await button.click();
          else if (!(await button.count())) await save(again, folder);
          await again.waitForTimeout(1000);
        }
      };
      await goToWorkspace(again, 'image_gen');
      await collect(1);
      await goToWorkspace(again, 'video_gen');
      await collect(2);
    } finally { await second.close(); }
    assert.deepEqual((await mockFiles(folder)).map((name) => name.split('.').pop()).sort(), ['mp4', 'png']);
    assert.equal(readdirSync(records).length, 3, 'one record each, and nothing sent again');
    assert.equal(running(), 0, 'what was collected is not offered again');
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
