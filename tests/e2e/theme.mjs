/**
 * The light theme can be read on every page: the contrast of each text that is seen, with what is behind it. And the
 * Library's panel fits in its column.
 *
 *   npm run build && node tests/e2e/theme.mjs [--part phases|pages] [--shots FOLDER] [--theme dark]
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject } from '../fixtures/make-projects.mjs';
import { clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : undefined; };
const [shots, theme, part] = [option('shots'), option('theme') ?? 'light', option('part')];
/** Of large text in WCAG, here for all. What is off may be fainter, but still seen. */
const LEAST = 3;
const LEAST_OFF = 1.8;

/** Texts under the limit. What is over a picture or a gradient is left out: nobody can say what is behind it. */
const faintTexts = ([least, leastOff]) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const parsed = new Map();
  const colour = (text) => {
    if (!parsed.has(text)) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = text; ctx.fillRect(0, 0, 1, 1); const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data; parsed.set(text, [r, g, b, a / 255]); }
    return parsed.get(text);
  };
  const over = ([r, g, b, a], under) => [r, g, b].map((value, index) => value * a + under[index] * (1 - a));
  const light = (rgb) => rgb.map((value) => value / 255).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.data.trim();
    const element = node.parentElement;
    if (!text || !/[\p{L}\p{N}]/u.test(text) || element.closest('option, script, style, svg')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    const [x, y] = [box.x + Math.min(box.width / 2, 40), box.y + box.height / 2];
    if (box.width < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const stack = document.elementsFromPoint(x, y);
    const at = stack.indexOf(element);
    if (at !== 0 && !element.contains(stack[0])) continue; // under something else
    const layers = [];
    let isUnknown = false;
    for (const layer of stack.slice(at)) {
      const style = getComputedStyle(layer);
      if (/^(IMG|VIDEO|CANVAS)$/.test(layer.tagName) || (style.backgroundImage !== 'none' && layer !== document.body)) { isUnknown = true; break; }
      layers.push(colour(style.backgroundColor));
      if (layers.at(-1)[3] === 1) break;
    }
    if (isUnknown) continue;
    const behind = layers.reverse().reduce((under, layer) => over(layer, under), colour(getComputedStyle(document.body).backgroundColor).slice(0, 3));
    let opacity = 1;
    for (let up = element; up; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
    const ink = colour(getComputedStyle(element).color);
    const [a, b] = [light(over([...ink.slice(0, 3), ink[3] * opacity], behind)), light(behind)];
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const isOff = opacity < 0.7 || Boolean(element.closest(':disabled, [aria-disabled="true"]')); // a clip of a muted track is faded with what is behind it
    if (contrast < (isOff ? leastOff : least)) {
      const key = `${element.className} on ${behind.map(Math.round)}`;
      if (!found.has(key)) found.set(key, `${contrast.toFixed(2)}${isOff ? ' (off)' : ''} "${text.slice(0, 40)}" <${element.tagName.toLowerCase()} class="${String(element.className).slice(0, 140)}"> on rgb(${behind.map(Math.round)})`);
    }
  }
  return [...found.values()];
};

const work = tempFolder('theme');
const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: theme, studio_sidebar_collapsed_v1: 'false' } });
const { page } = studio;
const faint = [];
const check = async (name) => {
  await page.waitForTimeout(500);
  if (shots) await page.screenshot({ path: join(shots, `${theme}-${name}.png`) });
  const seen = new Set();
  const measure = async () => { for (const line of await page.evaluate(faintTexts, [LEAST, LEAST_OFF])) seen.add(`${name}: ${line}`); };
  await measure();
  // What is below the fold too: each part that scrolls, one screen at a time.
  const parts = await page.evaluateHandle(() => [...document.querySelectorAll('*')].filter((part) => part.scrollHeight > part.clientHeight + 8 && part.clientHeight > 80 && /auto|scroll/.test(getComputedStyle(part).overflowY)));
  for (let index = 0; index < await parts.evaluate((all) => all.length); index += 1) {
    for (let screen = 1; screen <= 12; screen += 1) {
      if (!await parts.evaluate((all, [at, times]) => { const part = all[at]; const before = part.scrollTop; part.scrollTop = part.clientHeight * 0.8 * times; return part.scrollTop > before + 1; }, [index, screen])) break;
      await page.waitForTimeout(60);
      if (shots && screen === 1) await page.screenshot({ path: join(shots, `${theme}-${name}-${index}-below.png`) });
      await measure();
    }
    await parts.evaluate((all, at) => { all[at].scrollTop = 0; }, index);
  }
  faint.push(...seen);
};
try {
  if (shots) mkdirSync(shots, { recursive: true });
  const folder = makeProject('legacy', join(work, 'film'));
  const file = join(folder, 'project.json');
  const project = JSON.parse(readFileSync(file, 'utf8'));
  delete project.projectHub.shotPrompts[0].imagePath;
  writeFileSync(file, JSON.stringify(project));
  await openProject(studio, folder);
  if (part !== 'pages') for (const phase of await page.locator('[data-studio-action^="project-phase:"]').evaluateAll((all) => [...new Set(all.map((entry) => entry.dataset.studioAction.split(':')[1]))])) {
    await goToPhase(page, phase);
    await check(`phase-${phase}`);
    if (phase === 'filming') { // windows drawn outside of the page
      for (const [name, button, close] of [
        ['filming-library', 'Use video from Library…', 'Cancel'],
        ['filming-advanced', 'Advanced', null],
        ['filming-review', 'Film Shot', 'Cancel'],
      ]) {
        await page.getByRole('button', { name: button }).first().click();
        const window = name === 'filming-advanced' ? page.getByTestId('shot-advanced-window') : name === 'filming-library' ? page.getByTestId('library-video-picker') : page.getByRole('button', { name: 'Cancel' }).last();
        await window.waitFor();
        await check(name);
        if (close) await page.getByRole('button', { name: close, exact: true }).last().click();
        else await window.getByRole('button', { name: /close/i }).first().click();
        await window.waitFor({ state: 'detached' });
      }
    }
    if (phase !== 'storyboard') continue;
    await page.locator('.shot-tile').first().click();
    await check('storyboard-shot');
    await page.locator('[aria-haspopup="listbox"]').first().click();
    await check('storyboard-models');
    await page.keyboard.press('Escape');
  }
  if (part !== 'phases') {
    for (const workspace of await page.locator('[data-studio-action^="workspace:"]').evaluateAll((all) => [...new Set(all.map((entry) => entry.dataset.studioAction.split(':')[1]))])) {
      if (workspace === 'project_hub') continue;
      await goToWorkspace(page, workspace);
      await check(`page-${workspace}`);
      if (workspace !== 'asset_library') continue;
      for (const size of [{ width: 1600, height: 1000 }, { width: 1180, height: 800 }]) {
        await page.setViewportSize(size);
        await page.locator('.lib-card__frame').first().click();
        const panel = page.locator('.lib-inspector');
        await panel.waitFor();
        const beyond = await panel.evaluate((element) => [element.scrollWidth - element.clientWidth, ...[...element.querySelectorAll('*')].map((part) => part.getBoundingClientRect().right - element.getBoundingClientRect().right)].reduce((most, value) => Math.max(most, value), 0));
        // Another item, and back: its parts are there once, with room around them.
        await page.locator('.lib-card__frame').nth(1).click();
        await page.locator('.lib-card__frame').first().click();
        assert.equal(await panel.getByPlaceholder('Add a tag…').count(), 1, 'the tag field is there more than once');
        const room = await panel.evaluate((element) => { const edge = element.getBoundingClientRect(); return Math.min(...[...element.children].filter((part) => part.offsetParent).flatMap((part) => { const box = part.getBoundingClientRect(); return [box.left - edge.left, edge.right - box.right, box.top - edge.top]; })); });
        const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
        assert.ok(room >= rem - 0.5, `the panel leaves ${room} px around its content`);
        if (beyond > 1) faint.push(`library: the panel is cut by ${Math.round(beyond)} px at ${size.width} px`);
      }
      await page.setViewportSize({ width: 1600, height: 1000 });
      await check('library-item');
    }
    await page.getByRole('button', { name: 'Project menu' }).click();
    await check('project-menu');
    await page.getByTestId('project-menu.rename').click();
    await check('rename');
    await page.getByLabel('Project name').fill('Golden Wake');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.locator('.toolbar-project__name', { hasText: 'Golden Wake' }).waitFor();
    await page.keyboard.press('Control+s'); // the autosave waits 20 s
    for (const until = Date.now() + 15_000; JSON.parse(readFileSync(file, 'utf8')).name !== 'Golden Wake';) {
      assert.ok(Date.now() < until, 'the new name was not saved');
      await page.waitForTimeout(250);
    }
    await page.getByRole('button', { name: 'Open AI tools' }).click();
    await check('ai-tools');
    await page.getByTitle('AI Assistant').click();
    await page.getByRole('heading', { name: 'Assistant' }).waitFor();
    await check('assistant');
    await page.keyboard.press('Escape');
    await goToWorkspace(page, 'image_gen');
    await page.getByRole('button', { name: 'Relight', exact: true }).first().click();
    await check('relight');
    // The page of who directs (#196).
    await page.locator('.toolbar-avatar, [aria-label*="rofile"]').first().click();
    await check('profile-menu');
    await page.getByLabel('New profile name').fill('Dir');
    await page.getByLabel('New profile role').selectOption('director');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await goToWorkspace(page, 'review');
    await check('director');
  }
  assert.deepEqual(faint, [], `${faint.length} things cannot be seen well:\n${faint.join('\n')}`);
  console.log(`ok: every page can be read in the ${theme} theme`);
} finally {
  await studio.close().catch((error) => console.warn(error.message));
  clean(work);
}
