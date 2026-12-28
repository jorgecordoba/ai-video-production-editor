/**
 * Starts the built desktop app (`npm run build` first) with its own data folder, no keys and no network.
 * Linux only, with a display: `xvfb-run -a node tests/e2e/smoke.mjs`.
 *
 * With E2E_BROWSER=1 the same test runs in the browser version (#116): `dist-server/main.js` and a Chrome of this computer.
 */
import { spawn } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Electron takes any program name but "electron" for a packaged app, which loads dist/ instead of the dev server. */
const packagedLikeElectron = () => {
  const real = require('electron');
  const named = join(dirname(real), 'studio-e2e');
  if (existsSync(named) && statSync(named).ino !== statSync(real).ino) rmSync(named, { force: true });
  try { linkSync(real, named); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  return named;
};

/** A temporary folder, deleted by `clean`, which deletes nothing else. */
const PREFIX = join(tmpdir(), 'studio-e2e-');
export const tempFolder = (name) => mkdtempSync(`${PREFIX}${name}-`);
export const clean = (...folders) => folders.forEach((folder) => {
  if (!resolve(folder).startsWith(PREFIX)) throw new Error(`${folder} was not made by the tests.`);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

/**
 * - `localStorage`: values set before the app shows its start screen.
 * - `ports`: local ports a test serves itself; everything else is refused.
 * - `fakes`: hosts the test answers itself with page.route.
 * - `answersItself`: the app is in its mock mode and answers https.
 * - `outside()`: what tried to leave the app. `close()` throws when there is any.
 */
export const startApp = (options) => (process.env.E2E_BROWSER ? startBrowserApp(options) : startDesktopApp(options));

const OWN_SETTINGS = { studio_onboarding_completed_v1: 'true', ui_mode_v1: 'pro' };
const startDesktopApp = async ({ home, localStorage = {}, env = {}, ports = [], fakes = [], answersItself = false, size = { width: 1600, height: 1000 } } = {}) => {
  // Elsewhere the app would find the user's own home folder and the dev server.
  if (process.platform !== 'linux') throw new Error('The E2E tests run on Linux only.');
  for (const file of ['dist/index.html', 'dist-electron/main.js']) if (!existsSync(join(ROOT, file))) throw new Error(`${file} is missing: run "npm run build" first.`);
  const ownHome = home ?? tempFolder('home');
  const at = (...names) => join(ownHome, ...names);
  // An empty PATH folder: the user's own programs (claude, codex…) are not found.
  for (const folder of ['user-data', 'tmp', 'bin']) mkdirSync(at(folder), { recursive: true });
  const blockedLog = at('blocked.log');
  writeFileSync(blockedLog, '');
  const app = await _electron.launch({
    executablePath: packagedLikeElectron(),
    args: ['-r', join(ROOT, 'tests/e2e/block-network.cjs'), ROOT, '--no-sandbox', `--user-data-dir=${at('user-data')}`, '--no-proxy-server',
      `--host-resolver-rules=MAP * ~NOTFOUND${ports.length ? ', EXCLUDE localhost, EXCLUDE 127.0.0.1' : ''}`],
    // Nothing of the user's own environment: no keys, no settings.
    env: { PATH: at('bin'), DISPLAY: process.env.DISPLAY ?? '', XAUTHORITY: process.env.XAUTHORITY ?? '', LANG: 'en_US.UTF-8', TMPDIR: at('tmp'), HOME: ownHome, XDG_CONFIG_HOME: at('.config'), XDG_CACHE_HOME: at('.cache'), XDG_DATA_HOME: at('.local'), E2E_BLOCKED_LOG: blockedLog, E2E_PORTS: ports.join(','), E2E_FAKES: fakes.join(','), E2E_ANSWERS_ITSELF: answersItself ? '1' : '', ...env },
  });
  const errors = [];
  const outside = () => readFileSync(blockedLog, 'utf8').split('\n').filter(Boolean);
  const stop = async () => {
    await app.close();
    const tried = outside();
    if (!home) clean(ownHome);
    return tried;
  };
  try {
    const page = await app.firstWindow();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' && !/ERR_BLOCKED_BY_CLIENT|ERR_NAME_NOT_RESOLVED/.test(message.text())) errors.push(message.text()); });
    await app.evaluate(({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0].setSize(width, height), size);
    await page.evaluate((entries) => { for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value); }, { ...OWN_SETTINGS, ...localStorage });
    await page.reload();
    await page.getByTestId('project-gate').waitFor();
    return {
      app, page, home: ownHome, errors, outside, program: app.process(), dataFolder: at('user-data'),
      missing: (name) => app.evaluate((_electron, file) => { globalThis.e2eMissingFile = file; }, name),
      /** Chooses `path` in the next system folder or file dialogs. */
      chooseInDialogs: (path) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, path),
      close: async () => {
        const tried = await stop();
        if (tried.length) throw new Error(`The app tried to leave this computer:\n${tried.join('\n')}`);
      },
    };
  } catch (error) {
    await stop().catch(() => undefined);
    throw error;
  }
};

/** Chrome, or the Chromium of Playwright (`npx playwright-core install chromium`). */
const browserProgram = () => {
  const found = [process.env.STUDIO_BROWSER, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', chromium.executablePath(), '/usr/bin/chromium'].find((path) => path && existsSync(path));
  if (!found) throw new Error('No Chrome or Chromium was found: set STUDIO_BROWSER to its program.');
  return found;
};

/** The local server and a page of it, as `startDesktopApp` gives them. `newPage` is another tab. */
export const startBrowserApp = async ({ home, localStorage = {}, env = {}, fakes = [], size = { width: 1600, height: 1000 }, roots = [tmpdir()], open = true } = {}) => {
  for (const file of ['dist/index.html', 'dist-server/main.js']) if (!existsSync(join(ROOT, file))) throw new Error(`${file} is missing: run "npm run build" first.`);
  const ownHome = home ?? tempFolder('home');
  const at = (...names) => join(ownHome, ...names);
  for (const folder of ['tmp', 'bin']) mkdirSync(at(folder), { recursive: true });
  const blockedLog = at('blocked.log');
  writeFileSync(blockedLog, '');
  const program = browserProgram();
  const child = spawn(process.execPath, ['-r', join(ROOT, 'tests/e2e/block-network.cjs'), join(ROOT, 'dist-server/main.js'), ...roots.flatMap((folder) => ['--root', folder]), '--port', '0', '--data', at('server-data'), '--no-open'], {
    env: { PATH: at('bin'), LANG: 'en_US.UTF-8', TMPDIR: at('tmp'), HOME: ownHome, STUDIO_BROWSER: program, E2E_BLOCKED_LOG: blockedLog, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const errors = [];
  const ended = new Promise((done) => { child.once('close', done); });
  child.stderr.on('data', (text) => { if (!/ExperimentalWarning|--trace-warnings/.test(text)) errors.push(`server: ${text}`); });
  let browser;
  const stop = async () => {
    await browser?.close();
    child.kill('SIGTERM');
    await ended;
    const tried = readFileSync(blockedLog, 'utf8').split('\n').filter(Boolean);
    if (!home) clean(ownHome);
    return tried;
  };
  try {
    const address = await new Promise((done, fail) => {
      let said = '';
      child.stdout.on('data', (text) => { said += text; const [found] = /http:\S+start=\S+/.exec(said) ?? []; if (found) done(found); });
      child.once('close', () => fail(new Error(`The server stopped:\n${said}${errors.join('')}`)));
    });
    const { origin } = new URL(address);
    browser = await chromium.launch({ executablePath: program, headless: process.env.E2E_BROWSER !== 'window', args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--autoplay-policy=no-user-gesture-required'] });
    const context = await browser.newContext({ viewport: size });
    const watched = (page) => {
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource: the server responded/.test(message.text())) errors.push(message.text()); });
      page.on('response', async (response) => { if (response.status() >= 400) errors.push(`${response.request().method()} ${response.url().slice(origin.length)}: ${response.status()} ${await response.text().catch(() => '')} (${(response.request().postData() ?? '').slice(0, 200)})`); });
      page.on('requestfailed', (request) => { const { hostname, protocol } = new URL(request.url()); if (/^(https?|wss?):$/.test(protocol) && hostname !== '127.0.0.1' && !fakes.includes(hostname)) writeFileSync(blockedLog, `page ${request.method()} ${request.url()}\n`, { flag: 'a' }); });
      return page;
    };
    await context.addInitScript((entries) => { for (const [key, value] of Object.entries(entries)) if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value); }, { ...OWN_SETTINGS, ...localStorage });
    const page = watched(await context.newPage());
    if (open) {
      await page.goto(address);
      await page.getByTestId('project-gate').waitFor();
    }
    return {
      page, home: ownHome, errors, address, origin, context, server: child, program: child, dataFolder: at('server-data'),
      /** A file of the page whose name has `name` cannot be read; '' ends it. */
      missing: (name) => (name ? page.route((url) => url.pathname.includes(name), (route) => route.abort()) : page.unrouteAll()),
      newPage: async () => { const other = watched(await context.newPage()); await other.goto(origin); return other; },
      chooseInDialogs: async () => {},
      /** Goes to `path` in the folder picker of the page, and chooses it, or leaves that to the test. */
      pickInPage: async (path, where = page, { accept = true } = {}) => {
        const picker = where.getByTestId('backend-question');
        await picker.waitFor();
        const shown = async () => { await picker.getByTestId('folder-picker.entry').first().waitFor(); return picker.getByTestId('folder-picker.path').innerText(); };
        const root = realpathSync(roots[0]);
        for (let at = await shown(); at !== 'Approved folders'; at = await picker.getByTestId('folder-picker.path').innerText()) {
          await picker.getByRole('button', { name: 'Up', exact: true }).click();
          await where.waitForFunction((before) => document.querySelector('[data-testid="folder-picker.path"]')?.textContent !== before, at);
        }
        for (const name of [root, ...path.slice(root.length + 1).split('/')]) {
          const entry = picker.locator('[data-testid="folder-picker.entry"]').filter({ hasText: new RegExp(`^\\S+ ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( · project)?$`) });
          await entry.click();
        }
        if (!accept) return;
        await picker.getByTestId('backend-question.accept').click();
        await picker.waitFor({ state: 'detached' });
      },
      /** `looksFor`: what this test makes the app look for on this computer; it was refused too. */
      close: async ({ looksFor = [] } = {}) => {
        const tried = (await stop()).filter((line) => !looksFor.includes(line));
        if (tried.length) throw new Error(`The app tried to leave this computer:\n${tried.join('\n')}`);
      },
    };
  } catch (error) {
    await stop().catch(() => undefined);
    throw error;
  }
};

/** Opens a project from the start screen. */
export const openProject = async ({ page, chooseInDialogs, pickInPage }, folder) => {
  await chooseInDialogs(join(folder, 'project.json'));
  await page.getByTestId('project-gate.open').click();
  await pickInPage?.(join(folder, 'project.json'));
  await page.getByTestId('project-gate').waitFor({ state: 'detached', timeout: 60_000 });
};

export const goToWorkspace = (page, name) => page.locator(`[data-studio-action="workspace:${name}"]`).first().click();
export const goToPhase = (page, name) => page.locator(`[data-studio-action="project-phase:${name}"]`).first().click();
