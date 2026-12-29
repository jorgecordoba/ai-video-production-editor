/**
 * Starts the built app (`npm run build` first) with its own data folder, no keys and no network: `dist-server/main.js` and
 * a Chrome of this computer, without a window. E2E_WINDOW=1 shows it, for which it needs a display.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A temporary folder, deleted by `clean`, which deletes nothing else. */
const PREFIX = join(tmpdir(), 'studio-e2e-');
export const tempFolder = (name) => mkdtempSync(`${PREFIX}${name}-`);
export const clean = (...folders) => folders.forEach((folder) => {
  if (!resolve(folder).startsWith(PREFIX)) throw new Error(`${folder} was not made by the tests.`);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

const OWN_SETTINGS = { studio_onboarding_completed_v1: 'true', ui_mode_v1: 'pro' };

/** Chrome, or the Chromium of Playwright (`npx playwright-core install chromium`). */
const browserProgram = () => {
  const found = [process.env.STUDIO_BROWSER, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', chromium.executablePath(), '/usr/bin/chromium'].find((path) => path && existsSync(path));
  if (!found) throw new Error('No Chrome or Chromium was found: set STUDIO_BROWSER to its program.');
  return found;
};

/**
 * The local server and a page of it. `newPage` is another tab.
 * - `localStorage`: values set before the app shows its start screen.
 * - `env`: of the server, which has nothing of the user's own environment.
 * - `fakes`: hosts the test answers itself with page.route.
 * - `roots`: the folders the server may use. `open`: false leaves the page empty.
 * `close()` throws when something tried to leave the app.
 */
export const startApp = async ({ home, localStorage = {}, env = {}, fakes = [], size = { width: 1600, height: 1000 }, roots = [tmpdir()], open = true } = {}) => {
  for (const file of ['dist/index.html', 'dist-server/main.js']) if (!existsSync(join(ROOT, file))) throw new Error(`${file} is missing: run "npm run build" first.`);
  const ownHome = home ?? tempFolder('home');
  const at = (...names) => join(ownHome, ...names);
  for (const folder of ['tmp', 'bin']) mkdirSync(at(folder), { recursive: true });
  const blockedLog = at('blocked.log');
  writeFileSync(blockedLog, '');
  const program = browserProgram();
  const errors = [];
  let child;
  let ended;
  /** Starts the server, and says its address when it answers. */
  const startServer = async (port = 0, more = {}) => {
    const started = spawn(process.execPath, ['-r', join(ROOT, 'tests/e2e/block-network.cjs'), join(ROOT, 'dist-server/main.js'), ...roots.flatMap((folder) => ['--root', folder]), '--port', String(port), '--data', at('server-data'), '--no-open'], {
      env: { PATH: at('bin'), LANG: 'en_US.UTF-8', TMPDIR: at('tmp'), HOME: ownHome, STUDIO_BROWSER: program, E2E_BLOCKED_LOG: blockedLog, ...env, ...more },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = started;
    ended = new Promise((done) => { started.once('close', done); });
    started.stderr.on('data', (text) => { if (!/ExperimentalWarning|--trace-warnings/.test(text)) errors.push(`server: ${text}`); });
    return new Promise((done, fail) => {
      let said = '';
      started.stdout.on('data', (text) => { said += text; const [found] = /http:\S+start=\S+/.exec(said) ?? []; if (found) done(found); });
      started.once('close', () => fail(new Error(`The server stopped:\n${said}${errors.join('')}`)));
    });
  };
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
    const address = await startServer();
    const { origin } = new URL(address);
    browser = await chromium.launch({ executablePath: program, headless: !process.env.E2E_WINDOW, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--autoplay-policy=no-user-gesture-required'] });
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
      page, home: ownHome, errors, address, origin, context, dataFolder: at('server-data'),
      get server() { return child; },
      /** The same server started again, at the same place. Gives its new start address. `more`: another environment. */
      restart: async (more = {}) => { child.kill('SIGTERM'); await ended; return startServer(Number(new URL(origin).port), more); },
      /** A file of the page whose name has `name` cannot be read; '' ends it. */
      missing: (name) => (name ? page.route((url) => url.pathname.includes(name), (route) => route.abort()) : page.unrouteAll()),
      newPage: async () => { const other = watched(await context.newPage()); await other.goto(origin); return other; },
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
          // Inside the folder, or with the file marked: Choose takes what is shown.
          await where.waitForFunction((last) => { const box = document.querySelector('[data-testid="backend-question"]'); return box?.querySelector('[data-testid="folder-picker.path"]')?.textContent.endsWith(last) || box?.querySelector('[aria-pressed="true"]'); }, name);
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
export const openProject = async ({ page, pickInPage }, folder) => {
  await page.getByTestId('project-gate.open').click();
  await pickInPage(folder);
  await page.getByTestId('project-gate').waitFor({ state: 'detached', timeout: 60_000 });
};

export const goToWorkspace = (page, name) => page.locator(`[data-studio-action="workspace:${name}"]`).first().click();
export const goToPhase = (page, name) => page.locator(`[data-studio-action="project-phase:${name}"]`).first().click();
