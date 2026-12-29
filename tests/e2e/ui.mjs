/**
 * What the full review of the interface found (#194-#213): things that are cut, keys that do nothing, states that are not seen.
 *
 *   npm run build && node tests/e2e/ui.mjs [--shots FOLDER]
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject } from '../fixtures/make-projects.mjs';
import { clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = tempFolder('ui');
const BIG = { width: 1900, height: 1080 };
const TABLET = { width: 820, height: 1180 };

const boxOf = (locator) => locator.evaluate((element) => { const { left, right, top, bottom } = element.getBoundingClientRect(); return { left, right, top, bottom, width: innerWidth, height: innerHeight }; });
const isInside = async (locator, name) => {
  const box = await boxOf(locator);
  assert.ok(box.left >= -1 && box.top >= -1 && box.right <= box.width + 1 && box.bottom <= box.height + 1, `${name} is not whole on the screen: ${JSON.stringify(box)}`);
};
const styleOf = (locator, name) => locator.evaluate((element, property) => getComputedStyle(element)[property], name);

/** A phone is told that the app needs a bigger screen, and can go on (#214). */
const phone = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme }, size: { width: 390, height: 844 }, open: false });
  const { page } = studio;
  try {
    await page.goto(studio.address);
    const notice = page.getByRole('dialog', { name: 'Made for bigger screens' });
    await notice.waitFor();
    const go = notice.getByRole('button', { name: 'Continue anyway' });
    await isInside(go, 'Continue anyway');
    await page.keyboard.press('x'); // the start animation is over it
    await page.waitForFunction(() => ![...document.querySelectorAll('body > [aria-hidden="true"]')].some((element) => element.style.zIndex === '2147483000'));
    if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: join(shots, `${theme}-phone.png`) }); }
    await page.keyboard.press('Enter'); // the start window behind does not hold the keyboard
    await notice.waitFor({ state: 'detached' });
    await page.getByTestId('project-gate.open').waitFor();
    // Rotated, or loaded on a tablet: nothing to say. A computer's window made narrow keeps its work in view.
    await page.setViewportSize(TABLET);
    await page.reload();
    await page.getByTestId('project-gate.open').waitFor();
    assert.equal(await notice.count(), 0);
    await page.setViewportSize({ width: 600, height: 844 });
    await page.waitForTimeout(100);
    assert.equal(await notice.count(), 0, 'a narrowed window is covered');
  } finally { await studio.close(); }
};

const checks = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme }, size: BIG });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-${name}.png`) }); } };
  try {
    // The start screen: Cancel is a no (#202), and a field is seen (#199).
    await page.waitForTimeout(400); // the colours of the theme come in with a transition
    if (theme === 'light') assert.notEqual(await styleOf(page.getByPlaceholder('e.g. Harbour short'), 'borderTopColor'), 'rgba(0, 0, 0, 0)');
    await page.getByTestId('project-gate.open').click();
    await page.getByTestId('backend-question.cancel').click();
    await page.waitForTimeout(600);
    assert.equal(await page.getByTestId('backend-question').count(), 0, 'Cancel opened another window');

    const folder = makeProject('legacy', join(work, theme));
    await openProject(studio, folder);
    await goToWorkspace(page, 'project');
    assert.equal(await page.getByText('References in place').count(), await page.locator('details').getByText('References in place').count(), 'the references of Concept are asked for again (#201)');

    // The bar of the last pages is whole at every size (#194).
    for (const size of [{ width: 1180, height: 800 }, TABLET, BIG]) {
      await page.setViewportSize(size);
      for (const workspace of ['edit', 'asset_library', 'export']) {
        await goToWorkspace(page, workspace);
        await isInside(page.locator('.post-pagebar__page--active'), `the page bar of ${workspace} at ${size.width}`);
      }
    }

    // The header has room for a long name and all its buttons (#207).
    const name = page.locator('.toolbar-project__name');
    const own = await name.textContent();
    await name.evaluate((element) => { element.textContent = 'The Extremely Long Documentary Title About Storms and Lighthouses in Winter'; });
    for (const width of [820, 1000, 1180, 1400, 1401, 1900]) {
      await page.setViewportSize({ width, height: 800 });
      const [first, project] = [await boxOf(page.locator('.app-toolbar__trailing > *').first()), await boxOf(page.locator('.toolbar-project'))];
      const [last, mode] = [await boxOf(page.locator('.app-toolbar__crumb').last()), await boxOf(page.getByTestId('provider-mode'))];
      assert.ok(project.right <= first.left && last.right <= mode.left, `the header is one thing over another at ${width}`);
      await isInside(page.locator('.toolbar-avatar'), `the profile at ${width}`);
      if (width === 1180) await see('header-long');
    }
    await name.evaluate((element, text) => { element.textContent = text; }, own);
    await page.setViewportSize(BIG);

    // The Library: the ring of the selected card stays under the pointer (#205), and a tablet has the panel (#197).
    await goToWorkspace(page, 'asset_library');
    const card = page.locator('.lib-card__frame').first();
    await card.click();
    await page.waitForTimeout(250);
    const ring = await styleOf(card, 'boxShadow');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(250);
    assert.equal(ring, await styleOf(card, 'boxShadow'), 'the ring changes under the pointer');
    await page.setViewportSize(TABLET);
    await see('library-tablet');
    await isInside(page.locator('.lib-inspector'), 'the panel');
    await page.getByPlaceholder('Add a tag…').waitFor();
    await page.locator('.lib-inspector__close').click();
    assert.equal(await page.locator('.lib-inspector').count(), 0);
    for (const button of await page.locator('.lib-toolbar button').all()) await isInside(button, 'a button of the Library');
    await isInside(page.getByRole('radiogroup', { name: 'Thumbnail size' }), 'the sizes of the Library');
    // The sidebar has lines, not cut words (#206).
    assert.equal(await styleOf(page.locator('.app-sidebar__label span').first(), 'color'), 'rgba(0, 0, 0, 0)');
    await goToWorkspace(page, 'edit');
    const [frame, monitor] = [await boxOf(page.locator('[data-automation-id="edit.saveFrame"]')), await boxOf(page.locator('.nle-monitor'))];
    assert.ok(frame.right <= monitor.right + 1, 'Save frame is over the next column');
    await see('edit-tablet');
    await page.setViewportSize(BIG);

    // Escape (#198): Settings, with a question when something was typed; About; Activity.
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await page.keyboard.press('Control+,');
    await settings.waitFor();
    assert.ok(await settings.evaluate((element) => element.contains(document.activeElement)), 'Settings has the focus');
    await settings.getByRole('button', { name: /^Startup/ }).click();
    // On, off and chosen are seen (#195).
    const track = await styleOf(settings.locator('.pk-switch input').first(), 'backgroundColor');
    assert.notEqual(track, 'rgba(0, 0, 0, 0)', 'a switch has no track');
    const options = settings.locator('.pk-seg').last().locator('button');
    assert.notEqual(await styleOf(settings.locator('.pk-seg').last().locator('[aria-pressed="true"], [aria-selected="true"]'), 'backgroundColor'), await styleOf(settings.locator('.pk-seg').last().locator('[aria-pressed="false"], [aria-selected="false"]').first(), 'backgroundColor'));
    await see('settings-startup');
    await options.last().scrollIntoViewIfNeeded();
    await see('settings-startup-end');
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
    await page.keyboard.press('Control+,');
    await settings.locator('input[type="password"]').first().fill('not-a-key');
    // A key of the page does nothing behind a window.
    await settings.getByRole('button', { name: /^Startup/ }).focus();
    const markers = await page.locator('.nle-ruler__marker').count();
    for (const key of ['m', '1']) await page.keyboard.press(key);
    assert.equal(await page.locator('.nle-ruler__marker').count(), markers, 'M marked behind Settings');
    assert.equal(await page.locator('[data-automation-id="edit.saveFrame"]').count(), 1, 'a key changed the page behind Settings');
    const answers = [];
    page.on('dialog', (dialog) => { answers.push(dialog.message()); void (answers.length === 1 ? dialog.dismiss() : dialog.accept()); });
    await page.keyboard.press('Escape');
    assert.equal(await settings.count(), 1, 'what was typed is still there');
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
    assert.equal(answers.length, 2);
    // A shortcut is saved at once and asks nothing; what a provider runs on waits for Save.
    await page.keyboard.press('Control+,');
    await settings.getByRole('button', { name: /^Shortcuts/ }).click();
    const shortcut = settings.locator('input:not([type]), input[type="text"]').first();
    await shortcut.fill(`${await shortcut.inputValue()} `);
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
    assert.equal(answers.length, 2, 'a question with nothing to save');
    await page.keyboard.press('Control+,');
    await settings.locator('select').first().selectOption('replicate');
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
    assert.equal(answers.length, 3, 'a choice was lost without a question');
    const activity = page.locator('[data-activity-button]');
    await activity.click();
    await page.locator('.app-toolbar__drawer').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.app-toolbar__drawer').waitFor({ state: 'detached' });
    // Its corners stay when it has the focus of the keyboard (#204).
    const corners = await styleOf(activity, 'borderTopLeftRadius');
    assert.ok(await activity.evaluate((element) => element.matches(':focus-visible')) && corners !== '0px', 'the corners are lost');

    // The assistant's guide shows whole blocks: what does not fit is folded (#208).
    await activity.click();
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    const guide = page.getByText('Quick Start Guide').locator('xpath=ancestor::div[contains(@class, "overflow-y-auto")]');
    assert.ok(await guide.evaluate((element) => element.scrollHeight <= element.clientHeight), 'the guide is cut');
    await page.getByText('Assistant Memory').click();
    await page.waitForTimeout(100);
    const [save, inGuide] = [await boxOf(page.getByRole('button', { name: 'Save Memory' })), await boxOf(guide)];
    assert.ok(save.bottom <= inGuide.bottom && save.top >= inGuide.top, 'Save Memory is cut');
    await see('assistant');
    await page.keyboard.press('Escape');

    await guide.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.app-toolbar__drawer').count(), 1, 'Escape closed Activity, behind the assistant');
    await page.waitForTimeout(50);
    assert.ok(await page.locator('[data-assistant-button]').evaluate((element) => element === document.activeElement), 'the focus is back at the button (#207)');
    await page.keyboard.press('Escape');
    await page.locator('.app-toolbar__drawer').waitFor({ state: 'detached' });

    // On a very wide screen a page to read stays together, and the Library uses all of it (#215).
    await page.setViewportSize({ width: 3440, height: 1440 });
    const isTogether = async (locator, name) => {
      const box = await locator.evaluate((element) => { const own = element.getBoundingClientRect(); const page = element.parentElement.getBoundingClientRect(); return { width: own.width, left: own.left - page.left, right: page.right - own.right, rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) }; });
      assert.ok(box.width <= 110 * box.rem + 1 && Math.abs(box.left - box.right) < 20, `${name} is not in the middle: ${JSON.stringify(box)}`);
    };
    await goToWorkspace(page, 'project');
    await isTogether(page.locator('.project-hub__inner'), 'Project Hub');
    await see('hub-wide');
    await goToWorkspace(page, 'requests');
    await isTogether(page.getByRole('heading', { name: 'Artist Requests' }).locator('xpath=ancestor::div[contains(@class, "mx-auto")]'), 'Requests');
    await see('requests-wide');
    await page.setViewportSize(BIG);

    // Burst Frame has the colours of the theme (#195).
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'storyboard');
    await page.getByRole('button', { name: 'Burst Frame', exact: true }).first().click();
    const burst = page.getByRole('dialog', { name: 'Burst Frame' });
    await burst.waitFor();
    assert.equal(await styleOf(burst.locator('> div'), 'backgroundColor'), await page.evaluate(() => { const probe = document.body.appendChild(document.createElement('i')); probe.style.background = 'var(--app-panel)'; const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; }));
    await see('burst');
    await page.keyboard.press('Escape');

    // The window of a shot stays inside of the page (#203).
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'filming');
    await page.getByRole('button', { name: 'Advanced' }).first().click();
    await page.getByTestId('shot-advanced-window').waitFor();
    await page.setViewportSize(TABLET);
    await page.waitForTimeout(200);
    await isInside(page.getByTestId('shot-advanced-window'), 'the window Advanced');
    await see('advanced-tablet');
    await page.keyboard.press('Escape');
    await page.setViewportSize(BIG);

    await goToWorkspace(page, 'image_gen');
    await page.getByRole('button', { name: 'Relight', exact: true }).first().click();
    assert.equal(await styleOf(page.locator('.relight-tile__name').nth(1), 'color'), 'rgb(243, 244, 246)');
    await page.locator('.relight-tile__name').last().scrollIntoViewIfNeeded();
    await see('relight');
    await page.getByRole('button', { name: 'Director', exact: true }).first().click();
    assert.doesNotMatch(await page.getByPlaceholder(/CYBERPUNK/).getAttribute('placeholder'), /\\n/);
    await goToWorkspace(page, 'requests');
    assert.equal(await page.getByText(/^\s*·|·\s*$/).count(), 0, 'a stray dot (#213)');
    console.log(`ok: ${theme}`);
  } finally { await studio.close(); }
};
// Each theme has its own app: both at the same time.
try { await Promise.all(['dark', 'light'].map(async (theme) => { await phone(theme); await checks(theme); })); } finally { clean(work); }
