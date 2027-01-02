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
/** A new size of the window moves things with a transition: what counts is where they end, within 3 s. */
const isInside = async (locator, name) => {
  const fits = (box) => box.left >= -1 && box.top >= -1 && box.right <= box.width + 1 && box.bottom <= box.height + 1;
  let box = await boxOf(locator);
  for (let tries = 0; tries < 30 && !fits(box); tries += 1) { await new Promise((resolve) => setTimeout(resolve, 100)); box = await boxOf(locator); }
  assert.ok(fits(box), `${name} is not whole on the screen: ${JSON.stringify(box)}`);
};
const styleOf = (locator, name) => locator.evaluate((element, property) => getComputedStyle(element)[property], name);

const projectFile = (folder) => join(folder, 'project.json');
/** The first character also has two earlier images and two angles; the second has no prompt. */
const withVersions = (folder) => {
  const project = JSON.parse(readFileSync(projectFile(folder), 'utf8'));
  const picture = (index) => `media/images/references/ref_${index}.png`;
  Object.assign(project.references[0], {
    imageVersionPaths: [picture(2), picture(3), picture(1)], selectedVersionIndex: 2,
    multiAnglePaths: [picture(3), picture(4)], multiAngleMeta: [{ id: 'front', label: 'Front', yaw: 0, pitch: 0 }, { id: 'back', label: 'Back', yaw: 180, pitch: 0 }],
  });
  project.references[1].prompt = '';
  // Other ages, one with no picture yet (#242).
  project.references[0].baseAge = 34;
  project.references[0].ageVariants = [{ id: 'age-8', label: 'Child', age: 8, imageUrl: picture(5) }, { id: 'age-70', label: 'Old', age: 70, imageUrl: null }];
  (project.shotPrompts ?? project.projectHub.shotPrompts)[0].characters = [project.references[0].name];
  writeFileSync(projectFile(folder), JSON.stringify(project));
  return folder;
};

/** Characters: one picture on the card, the earlier ones in a window, and a prompt that is seen and never blocks (#228, #231-#233). */
const characters = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, gemini_api_key: 'AIza-not-a-real-key' }, size: BIG });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-${name}.png`) }); } };
  let answer = null;
  // The answer is the one of the mock mode, when the test lets it go.
  await page.route('**/providers/request', (route) => {
    const about = Buffer.from(route.request().headers()['x-studio-relay'] ?? '', 'base64url').toString();
    if (!about.includes(':generateContent')) return route.fallback();
    answer = () => route.continue();
  });
  const asked = async () => { for (let tries = 0; tries < 100 && !answer; tries += 1) await page.waitForTimeout(50); assert.ok(answer, 'the AI was not asked'); };
  try {
    await openProject(studio, withVersions(makeProject('legacy', join(work, `cast-${theme}`))));
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'concept');
    const card = page.locator('.ref-card').first();
    const media = card.locator('.ref-card__media');
    assert.equal(await media.locator('img').count(), 1, 'Base Ref shows the angles');
    const main = () => media.locator('img').getAttribute('src');
    const before = await main();
    await see('cast');

    // The earlier images: to look at, and to make one the current one.
    await media.getByRole('button', { name: 'v3 of 3' }).click();
    const history = page.getByRole('dialog', { name: /^History: / });
    await history.waitFor();
    await isInside(history, 'History');
    await see('history');
    await history.getByRole('group', { name: 'Versions' }).getByRole('button', { name: /^v1/ }).click();
    assert.equal(await main(), before, 'looking changed the image');
    await history.getByRole('button', { name: 'Make v1 the current one' }).click();
    await page.keyboard.press('Escape');
    await history.waitFor({ state: 'detached' });
    assert.notEqual(await main(), before);
    await media.getByRole('button', { name: 'v1 of 3' }).waitFor(); // none was lost

    // Angles, outfits and ages of everyone are a table to look at: a click opens the sheet where it is changed (#237).
    const inside = page.locator('.char-sheet');
    const views = page.getByRole('group', { name: 'Views of the characters' });
    assert.deepEqual(await views.getByRole('button').allTextContents(), ['Cards', 'Overview']);
    await views.getByRole('button', { name: 'Overview' }).click();
    assert.equal(await card.isVisible(), false, 'the cards are over the table');
    const table = page.locator('.cast-table');
    await see('overview');
    assert.equal(await table.locator('tbody tr').count(), await table.locator('tbody th button').count());
    await table.getByRole('button', { name: /^Angles of .*: 2 angles$/ }).click();
    await inside.waitFor();
    const row = inside.locator('.char-sheet__main');
    const tile = (name) => row.getByRole('article', { name, exact: true });
    assert.equal(await row.locator('.angle-tile img').count(), 2);
    assert.match(await row.locator('.char-price').first().textContent(), /per angle$/, 'the price is not in sight');
    // Looking at an angle changes nothing; it is made the main image on purpose, and it is said without looking like an error.
    await tile('Front').getByRole('button', { name: 'Full view of Front' }).click();
    const angle = page.getByRole('dialog', { name: /Front$/ });
    await angle.getByRole('button', { name: 'Set as main image' }).click();
    await page.locator('.hub-notice').getByText(/is now the main image/).waitFor();
    assert.equal(await page.locator('.project-hub__inner > .pk-alert--danger').count(), 0, 'a notice looks like an error');
    await isInside(page.locator('.hub-notice'), 'the notice');
    await see('notice');
    assert.equal(await tile('Front').getByRole('button', { name: 'Is main' }).isDisabled(), true);
    await tile('Back').getByRole('button', { name: 'Set as main' }).click();
    await tile('Back').getByRole('button', { name: 'Is main' }).waitFor();
    assert.equal(await row.locator('.angle-tile img').count(), 2, 'an angle was lost');
    await page.keyboard.press('Escape');
    await inside.waitFor({ state: 'detached' });

    // One outfit is added by hand, and nothing is asked for until it has a text.
    await table.getByRole('button', { name: /^Outfits of / }).first().click();
    const outfits = inside.locator('.outfit-card');
    const had = await outfits.count();
    await inside.getByRole('button', { name: '+ Add outfit' }).click();
    const outfit = outfits.nth(had);
    const makeOutfit = outfit.getByRole('button', { name: /^Generate( \(|$)/ });
    assert.equal(await makeOutfit.isDisabled(), true, 'an empty outfit can be paid for');
    await outfit.getByLabel('What they wear').fill('A yellow raincoat');
    await outfit.getByLabel('Name', { exact: true }).fill('Storm coat');
    await page.waitForFunction((element) => !element.disabled, await makeOutfit.elementHandle());
    assert.equal(await outfit.getByRole('group', { name: 'Shoes' }).isVisible(), false, 'the pieces are not folded');
    await outfit.getByText('Try on individual pieces').click();
    await outfit.getByRole('group', { name: 'Shoes' }).waitFor();
    await see('outfits');
    page.once('dialog', (dialog) => dialog.accept());
    await outfit.getByRole('button', { name: 'Remove', exact: true }).click();
    await outfit.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await inside.waitFor({ state: 'detached' });
    // The missing angles are made from Batch, where they have their price: nothing is asked for here.
    await page.getByRole('button', { name: /^Add \d+ missing angles to Batch/ }).click();
    const batch = page.getByRole('dialog', { name: 'Batch generate' });
    await batch.getByRole('treeitem', { name: /^Character angles, [1-9]\d* of/ }).waitFor();
    await batch.locator('.batch-detail__type').getByText('Character angles').waitFor(); // what was asked for is what is seen
    await batch.getByRole('button', { name: /^Selected [1-9]/ }).click();
    await batch.getByRole('treeitem', { name: /^Character angles/ }).waitFor();
    await see('batch-angles');
    await page.keyboard.press('Escape');
    await batch.waitFor({ state: 'detached' });
    await views.getByRole('button', { name: 'Cards' }).click();

    // The bar is one row, with the price whole.
    const [bar, price] = [await boxOf(page.locator('.concept-bar')), await boxOf(page.getByTestId('concept-image-price'))];
    assert.ok(bar.bottom - bar.top < 64, `the bar is ${bar.bottom - bar.top} px high`);
    assert.ok(price.bottom - price.top < 24, 'the price is broken in lines');

    // The prompt: AI writes it while the page goes on, Cancel stops it, Undo takes it back.
    const second = page.locator('.ref-card').nth(1);
    await second.getByRole('button', { name: 'Open', exact: true }).click();
    await inside.waitFor();
    await isInside(inside, 'the sheet');
    assert.match(await styleOf(inside, 'backgroundColor'), /^rgb\(/, 'the sheet is see-through');
    const prompt = inside.getByLabel('Image prompt');
    await inside.getByRole('button', { name: 'Write with AI' }).click();
    await asked();
    await inside.getByText('Gemini is writing the prompt…').waitFor();
    assert.equal(await inside.locator('.ref-card__busy').count(), 0, 'the image is covered');
    await see('prompt-writing');
    await inside.getByRole('button', { name: 'Cancel' }).click();
    await inside.getByTestId('prompt-writing').waitFor({ state: 'detached' });
    answer = null;
    await inside.getByRole('button', { name: 'Write with AI' }).click();
    await asked();
    await answer();
    await inside.getByText('Prompt written by AI.').waitFor();
    assert.notEqual(await prompt.inputValue(), '');
    await inside.locator('.prompt-preview summary').click();
    const sent = await inside.locator('.prompt-preview__text').textContent();
    assert.match(sent, /white/);
    assert.match(sent, /t-pose/i, 'the preview is not what is sent');
    await see('prompt-written');
    await inside.getByRole('button', { name: 'Undo' }).click();
    assert.equal(await prompt.inputValue(), '');
    assert.equal(await page.getByText('Background', { exact: true }).count(), 0);

    // All of a character is in this window: the name, every part with its label, and the workshop of a creature (#234).
    const part = (name) => inside.getByRole('group', { name: 'Parts of the character' }).getByRole('button', { name: new RegExp(`^${name}`) });
    await inside.getByLabel('Name', { exact: true }).fill('Ada Rowe');
    await inside.getByRole('heading', { name: 'Ada Rowe' }).waitFor();
    assert.equal(await part('Creature Workshop').count(), 0);
    await inside.getByRole('button', { name: 'Creature', exact: true }).click();
    await part('Creature Workshop').click();
    await see('sheet-creature');
    for (const name of ['Angles', '3-View Sheet', 'Outfits', 'Ages', 'Profile']) { await part(name).click(); await see(`sheet-${name.toLowerCase()}`); }
    // The sheet is made with the models of the project, of any provider, and says its price (#238).
    await part('3-View Sheet').click();
    const models = inside.getByTitle('Model of the 3-View Sheet');
    assert.match(await models.locator('option').first().innerText(), /^Same as image model \(.+\)$/);
    assert.ok(await models.locator('optgroup').count() > 1, 'the models of one provider only');
    await row.getByText(/per image$/).waitFor();
    await part('Profile').click();
    // Do and don't: one format without AI, and AI only proposes (#243).
    const rules = inside.getByLabel("Do and don't");
    await rules.fill('Always limps. Never smokes');
    await inside.getByLabel('Voice notes').focus();
    await page.waitForFunction(() => document.querySelector('#character-do-dont')?.value === "DO: limps.\nDON'T EVER: smokes", null, { timeout: 5000 });
    await inside.getByTestId('character.do-dont-refine.open').click();
    assert.ok(await inside.getByTestId('character.do-dont-refine.run').isEnabled(), 'refining needs words');
    await see('sheet-do-dont');
    await inside.getByTestId('character.do-dont-refine.close').click();
    await rules.fill('');
    await inside.getByLabel('Voice notes').focus();
    assert.equal(await inside.locator('textarea').evaluateAll((all) => all.filter((field) => !field.labels?.length).length), 0, 'a field has no name');
    // The profile is filled in the background, and what was written stays.
    await inside.getByLabel('Personality').fill('Calm under pressure');
    answer = null;
    await inside.getByRole('button', { name: 'Auto-fill from script' }).click();
    await asked();
    await inside.getByText('Gemini is writing the profile…').waitFor();
    assert.equal(await page.locator('.project-hub__loading').count(), 0, 'the page is blocked');
    await answer();
    await inside.getByText('8 fields were filled by AI.').waitFor();
    assert.equal(await inside.getByLabel('Personality').inputValue(), 'Calm under pressure');
    assert.notEqual(await inside.getByLabel('Backstory').inputValue(), '');
    await see('sheet-profile-filled');
    await inside.getByRole('button', { name: 'Undo', exact: true }).click();
    assert.deepEqual([await inside.getByLabel('Backstory').inputValue(), await inside.getByLabel('Personality').inputValue()], ['', 'Calm under pressure']);
    // The other windows open over it, and Escape closes the front one first.
    await part('Portrait').click();
    await inside.getByRole('button', { name: 'Human', exact: true }).click();
    assert.equal(await part('Creature Workshop').count(), 0);
    await inside.getByRole('button', { name: 'Choose the voice' }).click();
    const voices = page.getByRole('dialog', { name: 'Voice for Ada Rowe' });
    await voices.waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await voices.evaluate((element) => element.contains(document.activeElement)), true, 'Tab leaves the voices');
    await page.keyboard.press('Escape');
    await voices.waitFor({ state: 'detached' });
    assert.equal(await inside.count(), 1, 'Escape closed the sheet with the voices');
    await inside.getByRole('button', { name: 'Relight…' }).click();
    const relight = page.getByRole('dialog', { name: 'Relight: Ada Rowe' });
    await relight.waitFor();
    await relight.getByRole('button', { name: 'Full View' }).click({ trial: true }); // nothing is over it
    await page.keyboard.press('Escape');
    await relight.waitFor({ state: 'detached' });
    assert.equal(await inside.count(), 1, 'Escape closed the sheet too');
    await page.keyboard.press('Escape');
    await inside.waitFor({ state: 'detached' });
    assert.equal(await second.getByLabel('Reference name').inputValue(), 'Ada Rowe');

    // What a character has is on its card, and opens there.
    await card.getByRole('button', { name: /^2 angles/ }).click();
    assert.equal(await part('Angles').getAttribute('aria-pressed'), 'true');
    await see('sheet-angles-made');
    await inside.getByRole('button', { name: /^Generate 3 angles/ }).waitFor();
    await page.keyboard.press('Escape');

    // The menu of a card closes with Escape and with a click elsewhere.
    const more = card.locator('.ref-card__menu');
    for (const close of [() => page.keyboard.press('Escape'), () => page.mouse.click(5, 5)]) {
      await more.locator('summary').click();
      await more.getByRole('button', { name: 'Upload an image…' }).waitFor();
      await close();
      assert.equal(await more.evaluate((element) => element.open), false, 'the menu stays open');
    }

    // A new character: in the project once it is saved, from an idea or from a photo.
    const cards = await page.locator('.ref-card').count();
    const add = page.getByRole('button', { name: '+ Add character' });
    const fresh = page.getByRole('dialog', { name: 'New character' });
    await add.click();
    assert.equal(await fresh.getByRole('button', { name: /^Create and generate/ }).isDisabled(), true);
    await fresh.getByLabel('Name').fill('Moss');
    await fresh.getByLabel('Brief description').fill('An old troll of the breakwater');
    assert.equal(await fresh.getByRole('button', { name: 'Creature', exact: true }).getAttribute('aria-pressed'), 'true');
    await isInside(fresh, 'New character');
    await see('new-character');
    await page.keyboard.press('Escape');
    assert.equal(await fresh.count(), 1, 'Escape lost what was written');
    assert.equal(await page.locator('.ref-card').count(), cards);
    await fresh.getByRole('button', { name: 'Save without an image' }).click();
    await fresh.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.ref-card').count(), cards + 1);
    await page.locator('.ref-card').last().getByRole('button', { name: 'Creature' }).waitFor();
    await add.click();
    await fresh.getByRole('button', { name: 'From a photo' }).click();
    await fresh.getByLabel('Photo', { exact: true }).setInputFiles(join(work, `cast-${theme}`, 'media/images/references/ref_1.png'));
    await fresh.getByRole('img', { name: 'The photo' }).waitFor();
    await fresh.getByLabel('Name').fill('Leo');
    await see('new-character-photo');
    await fresh.getByRole('button', { name: 'Create', exact: true }).click();
    await page.locator('.ref-card').last().locator('.char-card__picture img').waitFor();
    // Narrow cards never, at any size of the window.
    for (const width of [1100, 1400, 1900]) {
      await page.setViewportSize({ width, height: 900 });
      // The page folds its side menu a moment after the window changes.
      let box = await boxOf(card);
      for (let same = 0, tries = 0; same < 6 && tries < 100; tries += 1) {
        await page.waitForTimeout(50);
        const next = await boxOf(card);
        same = next.left === box.left && next.right === box.right ? same + 1 : 0;
        box = next;
      }
      assert.ok(box.right - box.left >= 225, `a card of ${box.right - box.left} px at ${width}`);
      await see(`cast-${width}`);
    }
    // In a small window the tools of the step, in many rows there, do not stay over the tabs.
    await page.setViewportSize({ width: 400, height: 900 });
    await card.evaluate((element) => element.scrollIntoView({ block: 'end' }));
    // Both in one go: the page is still folding, and moves between two questions.
    const tabs = await page.getByRole('button', { name: /^Characters/ }).first().elementHandle();
    const [toolsEnd, tabsStart] = await page.locator('.phase-bar').first().evaluate((bar, tab) => [bar.getBoundingClientRect().bottom, tab.getBoundingClientRect().top], tabs);
    assert.ok(toolsEnd <= tabsStart, `the tools (to ${toolsEnd}) are over the tabs (from ${tabsStart})`);
    await see('cast-400');
    await page.setViewportSize(BIG);

    // The age of a character in one shot, in its card (#242).
    await goToPhase(page, 'storyboard');
    await page.getByText('Teo waits. Beat 1 of scene 1.').first().click();
    const age = page.getByLabel(/^Age of /).first();
    await age.waitFor();
    assert.deepEqual(await age.locator('option').allInnerTexts(), ['Main age (34)', 'Child · 8', 'Old · 70 (no picture)']);
    assert.equal(await age.locator('option').last().isDisabled(), true);
    const pictures = () => page.getByTitle(/^Concept references sent/).first().locator('img').evaluateAll((all) => all.map(({ src }) => src));
    const before8 = await pictures();
    await age.selectOption('age-8');
    await page.getByText(/ · Age 8$/).first().waitFor();
    assert.notDeepEqual(await pictures(), before8, 'the card shows the main age');
    await age.scrollIntoViewIfNeeded();
    await see('shot-age');
    // Removing an age that a shot uses is asked first.
    await page.getByRole('button', { name: 'Make age pictures…' }).first().click();
    let question = '';
    page.once('dialog', (dialog) => { question = dialog.message(); void dialog.dismiss(); });
    await inside.getByTitle(/^Remove/).first().click();
    assert.match(question, /1 shot uses it/);
    await page.keyboard.press('Escape');
    await age.selectOption('');
    assert.deepEqual(await pictures(), before8);
  } finally { await studio.close(); }
};

/** Four places without an image: two are the same one, and one is it at another time. One character has all it needs. */
const withPlaces = (folder) => {
  const project = JSON.parse(readFileSync(projectFile(folder), 'utf8'));
  const place = (id, name, prompt = '') => ({ id, type: 'environment', name, description: `The place of ${name}`, prompt, tags: [] });
  project.references = [project.references[0], place('hold', 'Bodega de carga de la Estela Dorada'), place('hold2', 'LA ESTELA DORADA - BODEGA DE CARGA - CONTINUO'), place('hold3', 'La Estela Dorada, bodega de carga - Amanecer'), place('bridge', 'Bridge', 'A narrow bridge')];
  writeFileSync(projectFile(folder), JSON.stringify(project));
  return folder;
};

/** Batch: what is chosen, its prompts read before anything is paid, and the images, also with the window closed (#237). */
const batch = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, gemini_api_key: 'AIza-not-a-real-key', replicate_api_key: 'r8_fake', replicate_api_token: 'r8_fake', runway_api_key: 'key_fake' }, size: { width: 1440, height: 900 } });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-batch-${name}.png`) }); } };
  /** Requests to the AI that wait to be let go: texts and images. */
  const waiting = { text: [], image: [] };
  await page.route('**/providers/request', (route) => {
    const { url } = JSON.parse(Buffer.from(route.request().headers()['x-studio-relay'] ?? '', 'base64url').toString() || '{}');
    if (!/generateContent|predict/i.test(url ?? '')) return route.fallback();
    waiting[/image|imagen/i.test(url) ? 'image' : 'text'].push(route);
  });
  const next = async (kind) => { for (let tries = 0; tries < 200 && !waiting[kind].length; tries += 1) await page.waitForTimeout(50); assert.ok(waiting[kind].length, `no ${kind} was asked for`); return waiting[kind].shift(); };
  try {
    await openProject(studio, withPlaces(makeProject('legacy', join(work, `batch-${theme}`))));
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'concept');
    const open = page.getByTestId('concept.batch');
    assert.equal(await open.textContent(), 'Batch generate4');
    await see('bar');
    // One row with every model: with sizes that have a price, and with a LoRA.
    const bar = page.locator('.concept-bar');
    const picker = page.getByTestId('concept-model-picker');
    for (const [model, widths] of [[null, [1280, 1440]], ['Gen-4 Image (Runway)', [1440, 1900]], ['Z-Image', [1440, 1900]]]) {
      if (model) { await picker.getByRole('button').first().click(); await picker.getByText(model, { exact: true }).first().click(); }
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForFunction(() => document.querySelector('.concept-bar').getBoundingClientRect().height < 64, null, { timeout: 5000 }).catch(() => {});
        await see(`bar-${model ?? 'first'}-${width}`);
        const { top, bottom } = await boxOf(bar);
        assert.ok(bottom - top < 64, `the bar is ${bottom - top} px high with ${model ?? 'the first model'} at ${width}`);
      }
    }
    await picker.getByRole('button').first().click();
    await picker.getByText('Nano Banana 2', { exact: true }).first().click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await open.click();
    const win = page.getByRole('dialog', { name: 'Batch generate' });
    const item = (name) => win.getByRole('treeitem', { name });
    await isInside(win, 'Batch');
    const veil = await win.evaluate((element) => { const { top, left, width, height } = element.parentElement.getBoundingClientRect(); return [top, left, width >= innerWidth - 1, height >= innerHeight - 1]; });
    assert.deepEqual(veil, [0, 0, true, true], 'the page is not covered whole');
    assert.equal(await item(/^Characters, 0 of 1/).getAttribute('aria-expanded'), 'false', 'a group with nothing to make is open');
    await item(/^Environments, 4 of 4/).waitFor();
    await see('open');
    // The repeated one is left out with a click; the one of another time of the day is only told.
    await win.getByText('1 possible duplicate').waitFor();
    await win.getByText(/another time of the day/).first().waitFor();
    await win.getByTestId('batch-duplicates').getByRole('button', { name: 'Leave out' }).click();
    await item(/^Environments, 3 of 4/).waitFor();
    await item(/CONTINUO, Left out · duplicate$/).waitFor();

    // With the keys: arrows, Space, and Left to fold.
    await item(/^Environments/).focus();
    await page.keyboard.press('ArrowDown');
    await win.getByRole('heading', { name: 'Bodega de carga de la Estela Dorada' }).waitFor();
    await page.keyboard.press('Space');
    await item(/^Environments, 2 of 4/).waitFor();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await item(/^Environments/).getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('ArrowRight');
    await item(/^Bridge/).click();
    await win.getByLabel('Image prompt').press('Alt+ArrowUp');
    await win.getByRole('heading', { name: /Amanecer$/ }).waitFor();

    // Without prompts nothing can be paid for, unless it is asked for.
    await win.getByRole('button', { name: /^Next: confirm 3/ }).click();
    const pay = win.getByRole('button', { name: /^Generate 3 images/ });
    assert.equal(await pay.isDisabled(), true, 'images are paid with prompts nobody read');
    assert.equal(await win.getByRole('button', { name: 'Cancel' }).evaluate((element) => element === document.activeElement), true, 'the focus is not on Cancel');
    const blind = win.getByLabel(/Write the empty prompts/);
    assert.equal(await blind.isChecked(), false);
    await blind.check();
    assert.equal(await pay.isEnabled(), true);
    await see('confirm-empty');
    await win.getByRole('button', { name: 'Back to prompts' }).click();
    await win.getByRole('button', { name: /^Next: confirm/ }).click();
    assert.equal(await blind.isChecked(), false, 'it was remembered');
    await win.getByRole('button', { name: 'Back to prompts' }).click();

    // They are written one after another; the first is read meanwhile, and the bar tells it with the window closed.
    await win.getByRole('button', { name: 'Write 2 missing prompts' }).click();
    await (await next('text')).continue();
    const second = await next('text');
    await win.getByText(/^Writing prompt 2 of 2/).waitFor();
    await item(/^Bodega de carga de la Estela Dorada, Written/).click();
    assert.notEqual(await win.getByLabel('Image prompt').inputValue(), '');
    await see('writing');
    await page.keyboard.press('Escape');
    await win.waitFor({ state: 'detached' });
    assert.match(await open.textContent(), /^Batch: writing 2\/2/);
    await open.click();
    await second.continue();
    await win.getByText('2 prompts written by Gemini').waitFor();
    await win.getByRole('button', { name: 'Read them' }).click();
    await item(/^Environments/).waitFor();
    assert.equal(await win.getByRole('treeitem', { name: /, Written$/ }).count(), 2);
    assert.equal(await item(/^Bridge/).count(), 0);
    await see('written');
    await win.getByRole('button', { name: 'Undo all' }).click();
    await win.getByRole('button', { name: 'Write 2 missing prompts' }).click();
    await (await next('text')).continue();
    await (await next('text')).continue();
    await win.getByText('2 prompts written by Gemini').waitFor();

    // The images: one after another, and Stop keeps the one that is paid already.
    assert.equal(waiting.image.length, 0, 'an image was asked for');
    await win.getByRole('button', { name: /^Next: confirm 3/ }).click();
    await see('confirm');
    await pay.click();
    const first = await next('image');
    await win.getByText(/^Making image 1 of 3/).waitFor();
    assert.equal(await win.getByRole('button', { name: /^Generate/ }).isDisabled(), true, 'it can be paid twice');
    await see('making');
    await page.keyboard.press('Escape');
    assert.match(await open.textContent(), /^Batch: image 1\/3/);
    await open.click();
    await win.getByRole('button', { name: 'Stop' }).click();
    await win.getByText('It stops after this one, which is already paid.').waitFor();
    await first.continue();
    await win.getByText('1 of 3 images made · stopped').waitFor();
    await page.waitForTimeout(300);
    assert.equal(waiting.image.length, 0, 'Stop did not stop it');
    await see('made');
    await item(/^Environments, 2 of 4/).waitFor();
    for (const width of [900, 400]) { await page.setViewportSize({ width, height: 800 }); await isInside(win, `Batch at ${width}`); await see(`${width}`); }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press('Escape');
    assert.equal(await open.textContent(), 'Batch generate3');
  } finally { await studio.close(); }
};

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
    const field = page.getByPlaceholder('e.g. Harbour short');
    for (let tries = 0; theme === 'light' && tries < 60 && await styleOf(field, 'borderTopColor') === 'rgba(0, 0, 0, 0)'; tries += 1) await page.waitForTimeout(50); // later on a busy computer
    if (theme === 'light') assert.notEqual(await styleOf(field, 'borderTopColor'), 'rgba(0, 0, 0, 0)');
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
    // Its window for a whole scene can be read in both themes, and Escape closes it (#220).
    await page.getByRole('button', { name: /^Fill scene .*from one image$/ }).click();
    const scene = page.getByRole('dialog', { name: 'Fill scene from one image' });
    await scene.waitFor();
    assert.doesNotMatch(await styleOf(scene, 'backgroundColor'), /rgba/, 'the page is seen through the window');
    await see('burst-scene');
    await page.keyboard.press('Escape');
    await scene.waitFor({ state: 'detached' });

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

    // Video says each thing once, and its price has its date (#220).
    await goToWorkspace(page, 'video_gen');
    const action = page.getByTestId('video-gen.action-panel');
    await action.getByText('Add the scene description').waitFor();
    assert.equal(await action.getByRole('button', { name: 'Create Video' }).isDisabled(), true);
    const price = page.locator('[data-automation-id="video-gen.cost"]');
    assert.match(await price.textContent(), /\$\d/);
    assert.match(await price.getAttribute('title'), /Price (updated|checked)/);
    // The line under it has the price of another provider (#285).
    const isPrice = page.locator('main').getByText(/\$\d+\.\d\d/);
    assert.equal(await isPrice.count() - await page.locator('main [data-testid="price-hint"]').getByText(/\$\d+\.\d\d/).count(), 1, 'the price is on the page more than once');
    await page.locator('[data-automation-id="burst-frame.toggle"] input').check();
    await see('video');

    // One button for the analysis (#222).
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'review');
    await page.getByRole('button', { name: 'Run Analysis' }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Analyze Project|Re-run/ }).count(), 0);
    await see('continuity-check');

    // The formats have clean names, once each (#223); the steps are a strip on a tablet (#224).
    await goToPhase(page, 'concept');
    for (const [name, count] of [['2.35:1', 1], ['2.39:1', 1], ['239:100', 0], ['235:100', 0]]) assert.equal(await page.getByLabel('Aspect ratio').getByRole('option', { name, exact: true }).count(), count, name);
    // The windows of a card are solid, whole and close with Escape, the front one first (#226, #227).
    const refCard = page.locator('.ref-card').first();
    const windowOf = async (item, name, note) => {
      await refCard.locator('.ref-card__menu > summary').click();
      await refCard.getByRole('button', { name: item, exact: true }).click();
      const box = page.getByRole('dialog', { name, exact: true });
      await box.waitFor();
      assert.match(await styleOf(box, 'backgroundColor'), /^rgb\(/, `${item} is see-through`);
      await isInside(box, item);
      assert.ok(await box.evaluate((element) => element.contains(document.activeElement)), `${item} has no focus`);
      await see(note);
      return box;
    };
    const who = await refCard.getByLabel('Reference name').inputValue();
    await refCard.getByRole('button', { name: 'Full view', exact: true }).click();
    const full = page.getByRole('dialog', { name: who, exact: true });
    await full.waitFor();
    assert.match(await styleOf(full, 'backgroundColor'), /^rgb\(/, 'Full view is see-through');
    await isInside(full, 'Full view');
    await see('full-view');
    const [picture, frameOf] = [await boxOf(full.locator('img')), await boxOf(full)];
    assert.ok(picture.top >= frameOf.top && picture.bottom <= frameOf.bottom, 'Full view cuts the picture');
    await page.keyboard.press('Escape');
    await full.waitFor({ state: 'detached' });
    const relight = await windowOf('Relight…', `Relight: ${who}`, 'relight-card');
    await relight.getByRole('button', { name: 'Full View' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[aria-modal="true"]').length === 2);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[aria-modal="true"]').length === 1);
    assert.equal(await relight.count(), 1, 'Escape closed the window behind');
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Full View'); // the focus is back in it
    const notes = relight.getByPlaceholder('e.g., keep skin tones natural');
    await notes.fill('softer');
    await page.keyboard.press('Escape');
    assert.equal(await relight.count(), 1, 'Escape lost the notes');
    await notes.fill('');
    await page.keyboard.press('Escape');
    await relight.waitFor({ state: 'detached' });
    await refCard.getByRole('button', { name: `Open ${who}`, exact: true }).click();
    const sheet = page.getByRole('dialog', { name: who, exact: true });
    await sheet.waitFor();
    await see('sheet');
    assert.equal(await sheet.evaluate((element) => element === document.activeElement), true, 'the first key could pay for an image');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await sheet.evaluate((element) => element.contains(document.activeElement)), true, 'Shift+Tab leaves the window');
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    const picker = await windowOf('Pick from library…', 'Library', 'library-picker');
    await page.mouse.click(5, 5);
    await picker.waitFor({ state: 'detached' });
    const profile = page.locator('.toolbar-avatar').first();
    await profile.click();
    assert.equal(await page.locator('#header-mode-select').isVisible(), false);
    assert.equal(await page.getByText('Design System').count(), 0);
    await page.keyboard.press('Escape');
    await page.setViewportSize(TABLET);
    const strip = await boxOf(page.locator('.project-hub__nav'));
    assert.ok(strip.bottom - strip.top < 260, `the steps take ${strip.bottom - strip.top} px`);
    await page.locator('.project-hub__checklist summary').click();
    await page.locator('.project-hub__check').first().waitFor();
    await page.locator('.project-hub__checklist summary').click();
    await page.locator('.project-hub__scroll').evaluate((node) => { node.scrollTop = 0; });
    await see('steps-tablet');
    await profile.click();
    await page.locator('#header-mode-select').waitFor();
    await page.getByRole('radio', { name: 'Light', exact: true }).waitFor();
    await see('profile-tablet');
    await page.keyboard.press('Escape');
    await page.setViewportSize(BIG);

    // A small image has a stage, and its size in the title.
    await goToWorkspace(page, 'asset_library');
    await page.locator('.lib-card__frame').first().dblclick();
    await page.getByTestId('quick-look-size').waitFor();
    const stage = await boxOf(page.locator('.lib-quicklook__body'));
    assert.ok(stage.bottom - stage.top > 300);
    await see('quick-look');
    await page.locator('.lib-quicklook').getByRole('button', { name: 'Close' }).click();

    // The developer flag stays in the address when the key goes, and shows the sheet (#223).
    const key = await page.evaluate(() => localStorage.getItem('studio-server-key'));
    await page.goto(`${new URL(page.url()).origin}/?dev#studio-key=${key}`);
    await page.locator('.toolbar-project__status-text', { hasText: /Saved|not saved/ }).waitFor();
    assert.equal(new URL(page.url()).search + new URL(page.url()).hash, '?dev');
    await profile.click();
    await page.getByRole('button', { name: 'Design System' }).waitFor();
    console.log(`ok: ${theme}`);
  } finally { await studio.close(); }
};

/** Simple has fewer things, not other names for the same ones (#216). */
const simple = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, ui_mode_v1: 'beginner' }, size: BIG });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-simple-${name}.png`) }); } };
  const steps = () => page.locator('[data-studio-action^="project-phase:"]').evaluateAll((all) => all.map((element) => element.dataset.studioAction.split(':')[1]));
  try {
    const folder = makeProject('legacy', join(work, `simple-${theme}`));
    await openProject(studio, folder);
    await goToWorkspace(page, 'project');
    const more = page.getByTestId('more-steps');
    await more.waitFor();
    if (await more.getAttribute('aria-expanded') === 'true') await more.click();
    await goToPhase(page, 'script');
    assert.deepEqual(await steps(), ['script', 'concept', 'storyboard', 'filming']);
    await page.getByText('Step 1 of 4').waitFor();
    assert.equal(await page.getByText('Director Persona').count(), 0);
    assert.equal(await page.getByText('Style references for preproduction').count(), 0);
    await page.getByText('Project group and subgroup').waitFor();
    await see('script');
    await more.click();
    assert.deepEqual(await steps(), ['script', 'concept', 'storyboard', 'filming', 'review', 'marketing']);
    await goToPhase(page, 'review');
    await page.getByText('Optional step').waitFor();
    await see('more-steps');
    await more.click();
    assert.deepEqual(await steps(), ['script', 'concept', 'storyboard', 'filming', 'review'], 'the open step left the list');
    // The cast: the basics, and what a character already has (#234).
    await goToPhase(page, 'concept');
    await page.locator('.ref-card').first().waitFor();
    for (const name of [/^Project voice/, /^Overview/]) assert.equal(await page.getByRole('button', { name }).count(), 0, `${name} is in Simple`);
    await see('cast');
    await page.locator('.ref-card').first().getByRole('button', { name: 'Open', exact: true }).click();
    const sheet = page.locator('.char-sheet');
    assert.equal(await sheet.getByRole('button', { name: 'Creature Workshop' }).count(), 0);
    assert.equal(await sheet.getByLabel('Framing').count(), 0);
    await sheet.getByLabel('Image prompt').waitFor();
    await see('sheet');
    // In a narrow window the portrait is over the tabs, not on them.
    await page.setViewportSize({ width: 700, height: 1000 });
    const [rail, main] = [await boxOf(sheet.locator('.char-rail')), await boxOf(sheet.locator('.char-sheet__main'))];
    const voice = await boxOf(sheet.locator('.char-voice'));
    assert.ok(voice.bottom <= rail.bottom && rail.bottom <= main.top + 1, `the portrait covers the tabs: ${voice.bottom}, ${rail.bottom}, ${main.top}`);
    await see('sheet-narrow');
    await page.setViewportSize(BIG);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await goToPhase(page, 'storyboard');
    assert.equal(await page.getByText('Director Persona').count(), 0);
    await see('storyboard');
    await goToPhase(page, 'filming');
    await see('filming');

    await goToWorkspace(page, 'image_gen');
    await page.locator('[data-automation-id="image-gen.format"]').waitFor();
    for (const name of ['Moodboard', 'Relight', 'Photoreal check', 'Director', 'Use as Relight', 'Edit moodboard']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0, `${name} is in Make Image`);
    await page.locator('[data-automation-id="image-gen.more-options"]').click();
    assert.equal(await page.getByText(/LoRA|ComfyUI/).count(), 0);
    await see('images');

    // What was begun in Pro can be reached in Simple; what was only open is left.
    const mode = (name) => page.getByRole('radio', { name, exact: true }).first().click();
    const tool = (name) => page.locator(`[data-automation-id="image-gen.tab.${name}"]`);
    await mode('Pro');
    await tool('director').click();
    await page.getByPlaceholder(/CYBERPUNK/).fill('A boat leaves the harbour.');
    await mode('Simple');
    assert.equal(await page.getByPlaceholder(/CYBERPUNK/).inputValue(), 'A boat leaves the harbour.');
    await tool('generate').click();
    await tool('director').click();
    await page.getByPlaceholder(/CYBERPUNK/).fill('');
    await mode('Pro');
    await mode('Simple');
    await page.locator('[data-automation-id="image-gen.format"]').waitFor();
    assert.equal(await tool('director').count(), 0);

    for (const [workspace, name] of [['asset_library', 'Library'], ['edit', 'Edit'], ['export', 'Download']]) {
      await goToWorkspace(page, workspace);
      assert.equal((await page.locator('.post-pagebar__page--active').textContent()).trim(), name);
      if (workspace === 'export') await page.getByRole('heading', { name: 'Download', exact: true }).waitFor();
      if (workspace === 'edit') { await page.getByRole('button', { name: 'Open Library' }).waitFor(); await see('edit'); }
    }

    // Local AI is in Settings.
    const local = page.locator('[data-studio-action="workspace:local_ai"]');
    assert.equal(await local.count(), 0);
    await page.keyboard.press('Control+,');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('button', { name: /^Local AI/ }).click();
    await see('settings-local-ai');
    await settings.getByTestId('settings-open-local-ai').click();
    await settings.waitFor({ state: 'detached' });
    await page.locator('.plugins-sidebar__title', { hasText: 'Local AI' }).waitFor();
    await local.waitFor();
    await see('local-ai');
    console.log(`ok: ${theme}, Simple`);
  } finally { await studio.close({ looksFor: ['main 127.0.0.1:7860', 'main 127.0.0.1:11434', 'main 127.0.0.1:1234', 'main 127.0.0.1:8188'] }); } // Local AI looks for them
};
/** One moodboard (#244): an old project's two are joined, and each image says whether it goes with Concept. */
const moodboard = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, ui_mode_v1: 'pro', gemini_api_key: 'AIza-not-a-real-key' }, size: { width: 1440, height: 900 } });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-mood-${name}.png`) }); } };
  try {
    const folder = makeProject('legacy', join(work, `mood-${theme}`));
    const project = JSON.parse(readFileSync(projectFile(folder), 'utf8'));
    const picture = (index) => `media/images/references/ref_${index}.png`;
    project.storyBible.moodboard = [1, 2].map((index) => ({ id: `old-${index}`, url: picture(index), label: `Script ${index}` }));
    project.storyBible.categorizedMoodboard = { categories: [{ id: 'uncategorized', label: 'All', icon: '🗂️' }], items: [2, 3].map((index, at) => ({ id: `side-${index}`, kind: 'image', url: picture(index), label: `Side ${index}`, categoryId: 'uncategorized', layout: { x: 80 + at * 360, y: 80, width: 320, height: 240, zIndex: at + 1 } })) };
    writeFileSync(projectFile(folder), JSON.stringify(project));
    await openProject(studio, folder);
    await goToWorkspace(page, 'moodboard');
    const items = page.locator('.mood-item--image');
    await items.nth(2).waitFor();
    assert.equal(await items.count(), 3, 'the boards were not joined');
    assert.equal(await page.locator('.mood-item__concept').count(), 2);
    await see('board');
    // One that was only here is not sent until it is ticked.
    await items.filter({ hasText: 'Side 3' }).click();
    const bar = page.locator('.mood-selection-bar');
    const tick = bar.getByRole('checkbox', { name: 'Send with Concept' });
    assert.equal(await tick.isChecked(), false);
    await isInside(bar, 'the bar of the selection');
    await tick.check();
    await see('selected');
    await page.getByText('3 images go with Concept').waitFor();
    for (const size of [TABLET, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await isInside(bar, `the bar of the selection at ${size.width}`);
      await see(`selected-${size.width}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    // Script shows the same images and the same ticks.
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'script');
    await page.getByText('3 images, 3 sent with Concept').waitFor();
    const section = page.locator('details.script-section', { has: page.locator('summary', { hasText: 'Moodboard' }) });
    await section.locator('summary').click();
    await section.getByRole('checkbox', { name: /^Send .* with Concept$/ }).first().uncheck();
    await page.getByText('3 images, 2 sent with Concept').waitFor();
    await see('script');
    await section.getByRole('button', { name: 'Send none' }).click();
    await page.getByText('3 images, 0 sent with Concept').waitFor();
    console.log(`ok: ${theme}, one moodboard`);
  } finally { await studio.close(); }
};
/** The "?" beside what is not evident, where each thing is used, and prices in sight (#239). */
const help = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, ui_mode_v1: 'pro', gemini_api_key: 'AIza-not-a-real-key', fal_api_key: 'not-a-real-key' }, size: { width: 1440, height: 900 } });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-help-${name}.png`) }); } };
  const tip = (about) => page.getByRole('button', { name: `Help: ${about}`, exact: true });
  const box = (about) => page.getByRole('region', { name: `Help: ${about}`, exact: true });
  /** Opens it, looks at it and leaves it open. */
  const read = async (about, name) => {
    await tip(about).scrollIntoViewIfNeeded();
    await tip(about).click();
    await box(about).waitFor();
    await page.locator(`[aria-label="Help: ${about}"][aria-expanded="true"]`).waitFor();
    await isInside(box(about), `the help of ${about}`);
    const own = await boxOf(box(about));
    const around = await boxOf(tip(about).locator('xpath=ancestor::*[@role="dialog" or contains(concat(" ", @class, " "), " phase-bar ")][1]'));
    assert.ok(own.width <= 640 || (own.left >= around.left && own.right <= around.right), `the help of ${about} is out of its window`);
    assert.doesNotMatch(await box(about).innerText(), /\$\d/, 'a price is hidden in a help');
    assert.ok((await box(about).innerText()).split(/\s+/).length <= 75, `the help of ${about} is long`);
    await see(name);
  };
  try {
    // A browser with no popover has no help; a question must still open and take its answer.
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('no-popover')) return;
      delete HTMLElement.prototype.popover;
      const all = Document.prototype.querySelectorAll;
      Document.prototype.querySelectorAll = function (selector) { if (selector.includes(':popover-open')) throw new SyntaxError(selector); return all.call(this, selector); };
    });
    await page.evaluate(() => sessionStorage.setItem('no-popover', '1'));
    await page.reload();
    await page.getByTestId('project-gate.open').click();
    await page.getByTestId('backend-question.cancel').click();
    await page.getByTestId('backend-question').waitFor({ state: 'detached' });
    await page.waitForTimeout(200);
    assert.ok(await page.getByTestId('project-gate').isVisible(), 'answering a question broke the page of an older browser');
    await page.evaluate(() => sessionStorage.removeItem('no-popover'));
    await page.reload();

    await openProject(studio, makeProject('legacy', join(work, `help-${theme}`)));
    await goToWorkspace(page, 'project');
    await goToPhase(page, 'concept');
    await page.locator('.ref-card').first().getByRole('button', { name: /^(Open|Edit)/ }).first().click();
    const sheet = page.locator('.char-sheet');
    await sheet.waitFor();
    const part = (name) => sheet.getByRole('group', { name: 'Parts of the character' }).getByRole('button', { name: new RegExp(`^${name}`) });

    // Escape closes the help and not the window it is in; the focus is back at its button.
    await part('Portrait').click();
    await read('Base wardrobe', 'wardrobe');
    await page.keyboard.press('Escape');
    await box('Base wardrobe').waitFor({ state: 'hidden' });
    assert.ok(await sheet.isVisible(), 'Escape closed the window of the character too');
    assert.ok(await tip('Base wardrobe').evaluate((element) => element === document.activeElement));
    // By the keyboard; "?" again and a click outside close it.
    await page.keyboard.press('Enter');
    await box('Base wardrobe').waitFor();
    await tip('Base wardrobe').click();
    await box('Base wardrobe').waitFor({ state: 'hidden' });
    await tip('Base wardrobe').click();
    await box('Base wardrobe').waitFor();
    await sheet.getByRole('heading').first().click();
    await box('Base wardrobe').waitFor({ state: 'hidden' });

    await part('3-View Sheet').click();
    await sheet.getByText('Optional: generate it if shots drift').waitFor();
    await see('sheet');
    await read('When to use this instead of Angles', 'sheet-open');
    await page.keyboard.press('Escape');
    // On a phone it is a sheet at the bottom, with its Close.
    await page.setViewportSize({ width: 400, height: 844 });
    await read('When to use this instead of Angles', 'phone');
    const low = await boxOf(box('When to use this instead of Angles'));
    assert.ok(low.bottom > low.height - 20 && low.left < 20 && low.right > low.width - 20, `not at the bottom: ${JSON.stringify(low)}`);
    await box('When to use this instead of Angles').getByRole('button', { name: 'Close help' }).click();
    await box('When to use this instead of Angles').waitFor({ state: 'hidden' });
    // A tap on the dark part closes it and presses nothing behind.
    await tip('When to use this instead of Angles').click();
    await box('When to use this instead of Angles').waitFor();
    const under = await boxOf(part('Profile'));
    await page.mouse.click((under.left + under.right) / 2, (under.top + under.bottom) / 2);
    await box('When to use this instead of Angles').waitFor({ state: 'hidden' });
    await page.waitForTimeout(100);
    assert.equal(await part('3-View Sheet').getAttribute('aria-pressed'), 'true', 'the tap pressed what is behind the help');
    await page.setViewportSize({ width: 1440, height: 900 });

    await part('Profile').click();
    assert.deepEqual(await sheet.locator('.char-form__group > h3').allTextContents(), ['Used in Filming video prompts', 'Used in Outfits planning', 'Notes for you (no prompt uses them)']);
    await see('profile');
    await part('Portrait').click();
    await sheet.getByRole('button', { name: 'Creature', exact: true }).click();
    await part('Creature Workshop').click();
    await see('creature');
    assert.ok(await sheet.locator('.char-price').count() >= 3, 'a step of the workshop has no price');
    await part('Portrait').click();
    await sheet.getByRole('button', { name: 'Relight…' }).click();
    const relight = page.getByRole('dialog', { name: /^Relight/ });
    assert.match(await relight.locator('.char-price').innerText(), /\$\d.* per image/);
    await see('relight');
    await page.keyboard.press('Escape');
    await relight.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });

    await goToPhase(page, 'storyboard');
    await read('Burst Frame and Fill scene from one image', 'burst');
    await tip('AI Shot Director').click(); // one at a time
    await box('AI Shot Director').waitFor();
    await box('Burst Frame and Fill scene from one image').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Fill scene .*from one image$/ }).click();
    assert.match(await page.locator('[data-automation-id="burst-scene.generate"]').innerText(), /about \$\d|price not known/);
    await page.keyboard.press('Escape');
    await page.locator('details.phase-settings summary').first().click();
    await page.getByText(/^Auto-retry on drift \(up to 4× image cost\)$/).waitFor();
    await see('storyboard');

    await goToPhase(page, 'filming');
    await read('Auto video model', 'auto');
    await read('Send cut to timeline', 'timeline');
    await page.keyboard.press('Escape');
    await page.locator('details.phase-settings summary', { hasText: 'reference matching' }).click();
    await page.getByText('Auto re-film on drift · up to 3× video cost').waitFor();
    await page.getByRole('button', { name: /^Re-film flagged shots \(\d+\)$/ }).waitFor();
    await see('filming');

    await page.setViewportSize({ width: 400, height: 844 });
    await tip('Auto video model').scrollIntoViewIfNeeded();
    await isInside(tip('Auto video model'), 'the help of Auto on a phone');
    await see('filming-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
    await goToPhase(page, 'review');
    assert.ok((await boxOf(page.getByRole('button', { name: 'Check shots for drift' }))).bottom - (await boxOf(page.getByRole('button', { name: 'Check shots for drift' }))).top < 60, 'the button is a column of words');
    await see('review');
    await goToPhase(page, 'concept');

    await page.keyboard.press('Control+,');
    await page.locator('.settings__item', { hasText: 'Inside this app' }).click();
    const places = page.getByRole('group', { name: 'Where you use Claude and Codex' });
    await see('settings');
    await places.getByRole('button', { name: /^From Claude or Codex/ }).click();
    await page.getByRole('heading', { name: 'From Claude or Codex' }).waitFor();
    assert.equal(await places.locator('[aria-current]').innerText().then((text) => text.split('\n')[0]), 'From Claude or Codex');
    console.log(`ok: ${theme}, help`);
  } finally { await studio.close(); }
};
/** Setting, in place of World (#245): typed once, sent in sight, left out once; and what the project had in World. */
const setting = async (theme) => {
  const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, ui_mode_v1: theme === 'dark' ? 'beginner' : 'pro', gemini_api_key: 'AIza-not-a-real-key' }, size: { width: 1440, height: 900 } });
  const { page } = studio;
  const see = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${theme}-setting-${name}.png`) }); } };
  const label = (where, name = 'Uses Setting') => where.getByRole('button', { name, exact: true });
  const sent = page.getByRole('region', { name: 'Setting', exact: true }).filter({ hasText: /Sent with this request|Not sent this time/ });
  try {
    const folder = makeProject('legacy', join(work, `setting-${theme}`));
    const project = JSON.parse(readFileSync(projectFile(folder), 'utf8'));
    const world = { universeName: 'Low Tide', era: 'Lisbon, 1974', rules: `Nobody has a phone. ${'The quay is always wet. '.repeat(50)}`.trim(), factions: [{ id: 'f1', name: 'The union', baseRegionId: 'r1' }], mapRegions: [{ id: 'r1', name: 'The docks', kind: 'city' }], environments: [{ id: 'e1', name: 'Pier 9', description: 'Cranes in fog', linkedRegionId: 'r1' }], unknown: 'Of another version' };
    project.storyBible.worldbuilding = world;
    project.references[0].prompt = '';
    writeFileSync(projectFile(folder), JSON.stringify(project));
    await openProject(studio, folder);
    await goToWorkspace(page, 'project');
    assert.equal(await page.locator('[data-studio-action="project-phase:worldbuilding"]').count(), 0, 'World is still a step');
    await goToPhase(page, 'script');
    const own = page.getByTestId('setting');
    await own.getByText('Empty: nothing is sent.').waitFor();
    assert.equal(await label(page).count(), 0, 'an empty Setting is said to be used');

    // The notes: read, taken to Setting after a look, and never changed.
    const notes = page.getByTestId('world-notes');
    await notes.locator('summary').click();
    for (const text of ['Low Tide', 'Of another version', 'Cranes in fog']) await notes.getByText(text, { exact: true }).waitFor();
    await notes.getByText('The docks', { exact: true }).nth(1).waitFor();
    await notes.scrollIntoViewIfNeeded();
    await see('notes');
    await notes.getByRole('button', { name: 'Create Pier 9 in Concept' }).click();
    assert.equal(await notes.getByRole('button', { name: 'Pier 9 is in Concept' }).isDisabled(), true);
    const [file] = await Promise.all([page.waitForEvent('download'), notes.getByRole('button', { name: 'Export JSON' }).click()]);
    assert.deepEqual(JSON.parse(readFileSync(await file.path(), 'utf8')), world);
    await notes.getByRole('button', { name: 'Use in Setting…' }).click();
    const taking = page.getByRole('dialog', { name: 'Use in Setting' });
    assert.equal(await taking.getByLabel('When and where').inputValue(), 'Lisbon, 1974');
    await taking.getByText(/too many$/).waitFor();
    assert.equal(await taking.getByRole('button', { name: 'Save in Setting' }).isDisabled(), true, 'a text over the limit would be cut unseen');
    await isInside(taking, 'the window of Use in Setting');
    await see('use');
    await taking.getByLabel('Always true on screen').fill('Nobody has a phone.');
    await taking.getByRole('button', { name: 'Save in Setting' }).click();
    assert.equal(await own.getByLabel('Always true on screen').inputValue(), 'Nobody has a phone.');
    // Six questions that write the same text (#252): what was there is kept, and nothing is saved before the button.
    const always = own.getByLabel('Always true on screen');
    const helpButton = own.getByRole('button', { name: 'Help me describe it…' });
    await helpButton.click();
    const helping = page.getByRole('dialog', { name: 'Describe the setting' });
    assert.equal(await helping.getByLabel('Already written').inputValue(), 'Nobody has a phone.');
    assert.equal(await helping.getByRole('button', { name: 'Save in Setting' }).isDisabled(), true, 'there is nothing new to save');
    await helping.getByLabel('Never seen').fill('x'.repeat(1000));
    await helping.getByText(/too many$/).waitFor();
    assert.equal(await helping.getByRole('button', { name: 'Save in Setting' }).isDisabled(), true, 'a text over the limit would be cut unseen');
    await helping.getByLabel('Never seen').fill('Plastic');
    await helping.getByLabel('People and clothes').fill('Wool coats\nand caps');
    await isInside(helping, 'the window of the questions');
    await helping.getByLabel('Technology and transport').scrollIntoViewIfNeeded();
    await isInside(helping.locator('pre'), 'what will be saved, seen while typing');
    await see('help');
    page.once('dialog', (dialog) => void dialog.dismiss());
    await page.keyboard.press('Escape');
    assert.ok(await helping.isVisible(), 'Escape threw away what was written');
    assert.equal(await always.inputValue(), 'Nobody has a phone.', 'saved before the button');
    await helping.getByRole('button', { name: 'Save in Setting' }).click();
    assert.equal(await always.inputValue(), 'Nobody has a phone.\nPeople and clothes: Wool coats and caps\nNever seen: Plastic');
    // Changed from elsewhere while it is open: it asks before replacing it.
    await helpButton.click();
    await helping.getByLabel('Signs and writing').fill('Pictures');
    await always.evaluate((field) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Of an agent'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    page.once('dialog', (dialog) => void dialog.dismiss());
    await helping.getByRole('button', { name: 'Save in Setting' }).click();
    assert.ok(await helping.isVisible());
    assert.equal(await always.inputValue(), 'Of an agent', 'a newer text was replaced with no question');
    page.once('dialog', (dialog) => void dialog.accept());
    await helping.getByRole('button', { name: 'Save in Setting' }).click();
    assert.equal(await always.inputValue(), 'Nobody has a phone.\nPeople and clothes: Wool coats and caps\nSigns and writing: Pictures\nNever seen: Plastic');
    await helpButton.click();
    assert.equal(await helping.getByLabel('People and clothes').inputValue(), 'Wool coats and caps');
    await page.setViewportSize({ width: 400, height: 844 });
    await isInside(helping, 'the questions on a phone');
    await isInside(helping.locator('.setting-help__preview'), 'what will be saved, on a phone');
    await see('help-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
    await helping.getByRole('button', { name: 'Cancel' }).click();
    await always.fill('Nobody has a phone.');
    await own.getByLabel('When and where').fill('Lisbon, April 1974');
    await own.getByText('18 of 160').waitFor();
    await own.scrollIntoViewIfNeeded();
    await see('script');

    // The label of a button: the exact text, and a way out of one request.
    await page.getByRole('radio', { name: 'AI Writer' }).click();
    await label(page.locator('.script-page__editor')).click();
    await sent.waitFor();
    await isInside(sent, 'the text that is sent');
    assert.match(await sent.locator('pre').innerText(), /<film_setting>\nWhen and where: Lisbon, April 1974\nAlways true on screen: Nobody has a phone\.\n<\/film_setting>/);
    await see('label');
    await sent.getByLabel('Leave it out this time').check();
    await page.keyboard.press('Escape');
    await label(page.locator('.script-page__editor'), 'Setting left out').waitFor();

    await goToPhase(page, 'concept');
    const card = page.locator('.ref-card').first();
    await label(card).click();
    await sent.waitFor();
    await see('card');
    await page.keyboard.press('Escape');
    // In a window, Escape closes the text that is sent and not the window, however soon it comes.
    await page.getByRole('button', { name: /Add character/ }).first().click();
    const added = page.getByRole('dialog', { name: 'New character' });
    assert.equal(await label(added).count(), 1);
    await label(added).click();
    await page.keyboard.press('Escape');
    await sent.waitFor({ state: 'hidden' });
    assert.ok(await added.isVisible(), 'Escape closed the window behind');
    await see('new-character');
    await added.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: /^Batch generate/ }).click();
    await label(page.locator('.batch-foot')).waitFor();
    await see('batch');
    await page.locator('.batch-foot').getByRole('button', { name: 'Close' }).click();
    await goToPhase(page, 'storyboard');
    await page.getByRole('tab', { name: 'Shots', exact: true }).click();
    await label(page.locator('.phase-bar')).first().waitFor();
    await see('storyboard');
    await page.getByRole('button', { name: /^Sc 1/ }).first().click();
    const extra = page.locator('.help-pair', { has: page.getByTestId('add-extra-shot') });
    await label(extra).waitFor();
    await extra.scrollIntoViewIfNeeded();
    const [button, chip] = [await boxOf(extra.getByTestId('add-extra-shot')), await boxOf(label(extra))];
    assert.ok(chip.left - button.right < 20 && chip.top < button.bottom, 'the label is away from its button');
    await see('scene');

    // Off: nothing is sent, and no button says it is. All of it is in the file.
    await goToPhase(page, 'script');
    await own.getByLabel('Use when AI writes').uncheck();
    await own.getByText('Not sent').waitFor();
    assert.equal(await page.getByRole('button', { name: /^(Uses Setting|Setting left out)$/ }).count(), 0);
    await see('off');
    await page.keyboard.press('Control+s');
    const saved = () => JSON.parse(readFileSync(projectFile(folder), 'utf8')).storyBible;
    for (let tries = 0; tries < 100 && !saved().setting?.isOff; tries += 1) await page.waitForTimeout(100);
    assert.deepEqual([saved().setting, saved().worldbuilding], [{ whenWhere: 'Lisbon, April 1974', always: 'Nobody has a phone.', isOff: true }, world]);
    await page.setViewportSize({ width: 400, height: 844 });
    await own.scrollIntoViewIfNeeded();
    await isInside(own, 'Setting on a phone');
    await see('phone');
    console.log(`ok: ${theme}, setting`);
  } finally { await studio.close(); }
};
// Each theme has its own app: both at the same time.
try { await Promise.all(['dark', 'light'].map(async (theme) => { await Promise.all([phone(theme).then(() => checks(theme)).then(() => setting(theme)), simple(theme).then(() => batch(theme)).then(() => characters(theme)).then(() => moodboard(theme)).then(() => help(theme))]); })); } finally { clean(work); }
