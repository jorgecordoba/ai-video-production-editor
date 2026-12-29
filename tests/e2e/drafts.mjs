/**
 * Texts of Project Hub keep what is typed to themselves until the typing pauses (#114). None may be lost: each case acts
 * at once after the last key, before any pause. Needs `npm run build`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject } from '../fixtures/make-projects.mjs';
import { clean, goToPhase, openProject, startApp, tempFolder } from './lib.mjs';

const folder = tempFolder('drafts');
let studio;
try {
  const project = makeProject('large', join(folder, 'film'));
  studio = await startApp({ localStorage: { autosave_settings_v1: JSON.stringify({ enabled: false, minIntervalMs: 60000, debounceMs: 5000, recoverOnCrash: false }) } });
  const { page } = studio;
  // A phase whose file cannot be read says so and opens when asked again; the app stays.
  await studio.missing('/ReviewPhase-');
  await page.reload();
  await page.getByTestId('project-gate').waitFor();
  await openProject(studio, project);
  await goToPhase(page, 'review');
  await page.getByTestId('phase-failed').waitFor();
  assert.ok(await page.locator('[data-studio-action="project-phase:script"]').first().isVisible());
  await studio.missing('');
  await page.getByTestId('phase-failed').getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('heading', { name: 'Continuity Check & Analysis' }).waitFor();
  assert.ok(studio.errors.length > 0);
  studio.errors.length = 0; // the ones asked for
  console.log('ok - a phase that cannot be read does not take the app with it');
  await goToPhase(page, 'script');
  const saved = () => { const file = JSON.parse(readFileSync(join(project, 'project.json'), 'utf8')); return { ...file, ...file.projectHub }; };
  /** The keys and what comes after them, in one go of the page: no pause in between. */
  const typeThen = (field, text, then) => field.evaluate((element, [added, next]) => {
    element.focus();
    const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value');
    for (const letter of added) { own.set.call(element, element.value + letter); element.dispatchEvent(new InputEvent('input', { bubbles: true, data: letter, inputType: 'insertText' })); }
    if (next.key) element.dispatchEvent(new KeyboardEvent('keydown', { ...next, bubbles: true, cancelable: true }));
    if (next.click) document.querySelector(next.click).click();
    if (next.blur) element.blur();
  }, [text, then]);
  const save = { key: 's', code: 'KeyS', ctrlKey: true };
  const until = async (done, what) => { for (let tries = 0; tries < 100; tries += 1) { if (done()) return; await page.waitForTimeout(50); } assert.fail(what); };

  const logline = page.getByPlaceholder('In a world where...');
  await typeThen(logline, ' SAVED', save);
  await until(() => saved().storyBible.logline.endsWith(' SAVED'), 'Ctrl+S right after a key left the text out of the file');
  console.log('ok - Ctrl+S right after a key saves the text');

  const script = page.getByPlaceholder('INT. SCENE - DAY...');
  await typeThen(script, '\nLEFT THE PHASE', { click: '[data-studio-action="project-phase:filming"]' });
  const motion = page.getByPlaceholder('Describe the motion').first();
  await motion.waitFor();
  const tiles = page.getByTestId('filming-shots-grid').locator('.shot-tile');
  await typeThen(motion, ' OF SHOT ONE', { click: '[data-testid="filming-shots-grid"] .shot-tile:nth-child(2)' });
  await page.waitForFunction(() => document.querySelector('[data-testid="filming-shots-grid"] .shot-tile:nth-child(2)').getAttribute('aria-pressed') === 'true');
  await page.waitForTimeout(500);
  assert.ok(!(await motion.inputValue()).includes('OF SHOT ONE'), 'the text went to the next shot');
  await tiles.first().click();
  await page.waitForFunction(() => document.querySelector('textarea[placeholder^="Describe the motion"]').value.endsWith(' OF SHOT ONE'));
  console.log('ok - another shot: the text stays in the one it was typed in');
  await typeThen(motion, ' BLUR', { blur: true });
  await goToPhase(page, 'script');
  await script.waitFor();
  assert.ok((await script.inputValue()).endsWith('LEFT THE PHASE'), 'leaving the phase lost the text');
  console.log('ok - another phase: the text is there on coming back');

  await page.keyboard.press('Control+s');
  await until(() => saved().storyBible.script.endsWith('LEFT THE PHASE') && saved().shotPrompts[0].motionPrompt.endsWith(' OF SHOT ONE BLUR'), 'a text is missing from the saved project');
  assert.ok(!saved().shotPrompts.slice(1).some((shot) => /SHOT ONE|BLUR/.test(shot.motionPrompt ?? '')));
  console.log('ok - all of them are in project.json');

  // Typing goes on where the cursor is, also after the pause has put the text in the project.
  await logline.click();
  await page.keyboard.press('Home');
  await page.keyboard.type('one ', { delay: 20 });
  await page.waitForTimeout(500);
  await page.keyboard.type('two ', { delay: 20 });
  assert.match(await logline.inputValue(), /one two /);
  console.log('ok - a pause does not move the cursor');

  // The header says it, and the page asks before it goes with what is not on disk, also a letter just typed.
  const status = page.locator('.toolbar-project__status-text');
  assert.equal(await status.innerText(), 'Changes not saved');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.querySelector('.toolbar-project__status-text').textContent === 'Saved');
  const asked = [];
  let isLeaving = false;
  page.on('dialog', (dialog) => { asked.push(dialog.type()); void (isLeaving ? dialog.accept() : dialog.dismiss()); });
  const reloads = { click: '#reload-of-the-test' };
  await page.evaluate(() => { const button = document.createElement('button'); button.id = 'reload-of-the-test'; button.onclick = () => window.location.reload(); document.body.append(button); });
  await typeThen(logline, ' NOT SAVED', reloads);
  await until(() => asked.length, 'the page went without asking');
  assert.ok((await logline.inputValue()).endsWith(' NOT SAVED'), 'staying keeps the text');
  isLeaving = true;
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => document.querySelector('#reload-of-the-test').click())]);
  assert.deepEqual(asked, ['beforeunload', 'beforeunload']);
  await page.getByTestId('project-gate').waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelector('.toolbar-project__status-text')?.textContent === 'Saved');
  await page.reload();
  assert.equal(asked.length, 2, 'asked with everything saved');
  console.log('ok - the page asks before it goes with changes that are not saved');
  assert.deepEqual(studio.errors, []);
} finally {
  await studio?.close();
  clean(folder);
}
