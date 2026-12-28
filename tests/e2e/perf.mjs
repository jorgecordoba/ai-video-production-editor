/**
 * Speed of the app on the large project (60 scenes, 300 shots); see docs/plans/performance-baseline.md.
 *
 *   npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" node tests/e2e/perf.mjs [--runs 3] [--check] [--json out.json]
 *
 * - open and phase: from the click to the first frame painted with the new content.
 * - typing: from the key to the frame painted after it.
 * - components: how many React components ran again for one key, counted apart so it does not slow the typing.
 * `--check` fails when a value is over its budget.
 */
import { writeFileSync } from 'node:fs';
import { makeProject } from '../fixtures/make-projects.mjs';
import { clean, goToPhase, startApp, tempFolder } from './lib.mjs';

/** Milliseconds for 95 % of the samples; components for the median. */
const BUDGETS = {
  'open project': 200,
  'Script → Storyboard': 150,
  'Storyboard → Filming': 100,
  'Filming → Concept': 60,
  'Concept → Script': 60,
  'key: logline': 16,
  'key: script': 16,
  'key: video prompt': 16,
  'components: logline': 30,
  'components: script': 30,
  'components: video prompt': 30,
};

const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('-')) throw new Error(`--${name} needs a value.`);
  return value;
};
const RUNS = Number(option('runs', 3));
const KEYS = 'the lamp goes out and rain ';

const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil((p / 100) * values.length) - 1)];
const round = (value) => Math.round(value * 10) / 10;

/** Before the page loads: React tells its developer tools about every update, also in the built app. */
const countComponents = () => {
  const meter = { count: false, components: 0 };
  window.meter = meter;
  const RAN = 1; // React's PerformedWork flag
  const isComponent = new Set([0, 1, 11, 14, 15]);
  const visit = (fiber, before) => {
    if (before && isComponent.has(fiber.tag) && fiber.flags & RAN) meter.components += 1;
    if (before && fiber.child === before.child) return; // nothing below ran
    for (let child = fiber.child; child; child = child.sibling) if (child.alternate !== null) visit(child, child.alternate);
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberUnmount: () => {}, onPostCommitFiberRoot: () => {},
    onCommitFiberRoot: (_id, root) => { if (meter.count && root.current.alternate) visit(root.current, root.current.alternate); },
  };
};
/** A frame counts as painted in the task after its animation frame. */
const installClock = () => {
  const { meter } = window;
  meter.painted = () => new Promise((resolve) => requestAnimationFrame(() => { const channel = new MessageChannel(); channel.port1.onmessage = () => resolve(performance.now()); channel.port2.postMessage(0); }));
  meter.keys = [];
  /** Clicks in the page, so the time of the test's own messages is not counted. */
  meter.clickUntil = async (button, isThere) => {
    const start = performance.now();
    button.click();
    for (;;) {
      const at = await meter.painted();
      if (isThere()) return at - start;
      if (at - start > 60_000) throw new Error('It did not show.');
    }
  };
  window.addEventListener('keydown', (event) => { const at = event.timeStamp; void meter.painted().then((end) => meter.keys.push(end - at)); }, true);
};

const phase = async (page, name, content) => {
  const ms = await page.evaluate(([id, selector]) => {
    if (document.querySelector(selector)) throw new Error(`${selector} was already there`);
    return window.meter.clickUntil(document.querySelector(`[data-studio-action="project-phase:${id}"]`), () => Boolean(document.querySelector(selector)));
  }, [name, content]);
  await page.waitForTimeout(700);
  return ms;
};

const typing = async (page, field, add, name) => {
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await page.keyboard.press('Control+End');
  const press = async (text) => { for (const key of text) { await page.keyboard.press(key === ' ' ? 'Space' : key); await page.waitForTimeout(60); } };
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.meter.keys = []; });
  await press(KEYS);
  await page.waitForTimeout(500);
  if (!(await field.inputValue()).endsWith(KEYS)) throw new Error(`${name}: the text did not arrive.`);
  add(`key: ${name}`, ...await page.evaluate(() => window.meter.keys));
  for (const key of 'abcde') {
    await page.evaluate(() => { Object.assign(window.meter, { count: true, components: 0 }); });
    await press(key);
    add(`components: ${name}`, await page.evaluate(() => { window.meter.count = false; return window.meter.components; }));
  }
};

const FILMING = 'textarea[placeholder^="Describe the motion"]';
const samples = {};
const add = (name, ...values) => { (samples[name] ??= []).push(...values); };
const work = tempFolder('perf');
try {
  for (let run = 0; run < RUNS; run += 1) {
    const project = makeProject('large', `${work}/large-${run}`);
    const session = await startApp({ home: `${work}/home-${run}`, localStorage: { autosave_settings_v1: JSON.stringify({ enabled: false, minIntervalMs: 60000, debounceMs: 5000, recoverOnCrash: false }) } });
    const { page } = session;
    let done = false;
    try {
      await page.addInitScript(countComponents);
      await page.reload();
      await page.getByTestId('project-gate').waitFor();
      await page.evaluate(installClock);
      await session.chooseInDialogs(`${project}/project.json`);
      await page.waitForTimeout(1000);
      // In the browser version the file is chosen in the page: from its last click.
      if (session.pickInPage) {
        await page.getByTestId('project-gate.open').click();
        await session.pickInPage(`${project}/project.json`, page, { accept: false });
        await page.locator('[data-testid="backend-question.accept"]:enabled').waitFor();
      }
      add('open project', await page.evaluate((button) => window.meter.clickUntil(document.querySelector(`[data-testid="${button}"]`), () => !document.querySelector('[data-testid="project-gate"]') && Boolean(document.querySelector('.project-hub__title')?.textContent.includes('Large fixture'))), session.pickInPage ? 'backend-question.accept' : 'project-gate.open'));
      await page.waitForTimeout(1500);
      await goToPhase(page, 'script');
      await page.waitForTimeout(700);

      add('Script → Storyboard', await phase(page, 'storyboard', 'textarea[placeholder^="Extra shot idea"]'));
      add('Storyboard → Filming', await phase(page, 'filming', FILMING));
      add('Filming → Concept', await phase(page, 'concept', 'input[value="Mara"], img[alt="Mara"], [title="Mara"]'));
      add('Concept → Script', await phase(page, 'script', 'textarea[placeholder^="INT. SCENE"]'));

      await typing(page, page.getByPlaceholder('In a world where...'), add, 'logline');
      await typing(page, page.getByPlaceholder('INT. SCENE - DAY...'), add, 'script');
      await phase(page, 'filming', FILMING);
      await typing(page, page.getByPlaceholder('Describe the motion').first(), add, 'video prompt');
      if (session.errors.length) throw new Error(session.errors.join('\n'));
      done = true;
    } finally {
      await session.close().catch((error) => { if (done) throw error; });
    }
  }
} finally {
  clean(work);
}

const table = Object.entries(samples).map(([name, values]) => ({ name, samples: values.length, median: round(percentile(values, 50)), p95: round(percentile(values, 95)), budget: BUDGETS[name] }));
console.table(table);
if (option('json')) writeFileSync(option('json'), `${JSON.stringify(table, null, 2)}\n`);
const over = table.filter(({ name, median, p95, budget }) => !((name.startsWith('components') ? median : p95) <= budget));
if (process.argv.includes('--check') && over.length) {
  console.error(`Over budget: ${over.map(({ name }) => name).join(', ')}`);
  process.exitCode = 1;
}
