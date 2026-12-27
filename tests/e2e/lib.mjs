/**
 * Starts the built desktop app (`npm run build` first) with its own data folder, no keys and no network.
 * Linux only, with a display: `xvfb-run -a node tests/e2e/perf.mjs`.
 */
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';

const require = createRequire(import.meta.url);
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Addresses the app loads on every start today. They are refused like the rest, and expected. */
export const KNOWN_OUTSIDE = [/^page GET https:\/\/fonts\.googleapis\.com\/css2\?/, /^page GET https:\/\/images\.unsplash\.com\/photo-1536240478700-/];

/** Electron takes any program name but "electron" for a packaged app, which loads dist/ instead of the dev server. */
const packagedLikeElectron = () => {
  const real = require('electron');
  const named = join(dirname(real), 'studio-e2e');
  if (existsSync(named) && statSync(named).ino !== statSync(real).ino) rmSync(named, { force: true });
  try { linkSync(real, named); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  return named;
};

/** A temporary folder, deleted by `clean`. */
export const tempFolder = (name) => mkdtempSync(join(tmpdir(), `studio-e2e-${name}-`));
export const clean = (...folders) => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

/**
 * - `localStorage`: values set before the app shows its start screen.
 * - `ports`: local ports a test serves itself; everything else is refused.
 * - `outside()`: what tried to leave the app, without KNOWN_OUTSIDE. `close()` throws when there is any.
 */
export const startApp = async ({ home, localStorage = {}, env = {}, ports = [], size = { width: 1600, height: 1000 } } = {}) => {
  // Elsewhere the app would find the user's own home folder and the dev server.
  if (process.platform !== 'linux') throw new Error('The E2E tests run on Linux only.');
  for (const file of ['dist/studio.html', 'dist-electron/main.js']) if (!existsSync(join(ROOT, file))) throw new Error(`${file} is missing: run "npm run build" first.`);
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
    env: { PATH: at('bin'), DISPLAY: process.env.DISPLAY ?? '', XAUTHORITY: process.env.XAUTHORITY ?? '', LANG: 'en_US.UTF-8', TMPDIR: at('tmp'), HOME: ownHome, XDG_CONFIG_HOME: at('.config'), XDG_CACHE_HOME: at('.cache'), XDG_DATA_HOME: at('.local'), E2E_BLOCKED_LOG: blockedLog, E2E_PORTS: ports.join(','), ...env },
  });
  const errors = [];
  const outside = () => readFileSync(blockedLog, 'utf8').split('\n').filter((line) => line && !KNOWN_OUTSIDE.some((known) => known.test(line)));
  const stop = async () => {
    await app.close();
    const tried = outside();
    if (!home) clean(ownHome);
    return tried;
  };
  try {
    const page = await app.firstWindow();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' && !/ERR_NAME_NOT_RESOLVED/.test(message.text())) errors.push(message.text()); });
    await app.evaluate(({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0].setSize(width, height), size);
    await page.evaluate((entries) => { for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value); }, { studio_onboarding_completed_v1: 'true', ui_mode_v1: 'pro', ...localStorage });
    await page.reload();
    await page.getByTestId('project-gate').waitFor();
    return {
      app, page, home: ownHome, errors, outside,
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

/** Opens a project from the start screen. */
export const openProject = async ({ page, chooseInDialogs }, folder) => {
  await chooseInDialogs(join(folder, 'project.json'));
  await page.getByTestId('project-gate.open').click();
  await page.getByTestId('project-gate').waitFor({ state: 'detached', timeout: 60_000 });
};

export const goToWorkspace = (page, name) => page.locator(`[data-studio-action="workspace:${name}"]`).first().click();
export const goToPhase = (page, name) => page.locator(`[data-studio-action="project-phase:${name}"]`).first().click();
