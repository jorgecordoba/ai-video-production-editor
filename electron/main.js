
const { app, BrowserWindow, shell, ipcMain, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
// AI Video Studio has its own data folder: the first start copies the previous app's settings and
// API keys once, before anything else touches the folder. Not with --user-data-dir (tests, E2E).
if (!app.commandLine.hasSwitch('user-data-dir')) {
  require('./user-data-migration').migrateUserDataOnce({ fs: fsSync, appData: app.getPath('appData'), to: app.getPath('userData'), log: (message) => console.log(message) });
}
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const { readMediaFacts } = require('./media-facts');
const { renderTimeline, prepareVideoProxy, resolveSourcePath, setFileGuard, ffmpegBinaryPath } = require('./ffmpeg-handler');
const { createProviderMode } = require('./mock/mock-gate');
const { isMockFile } = require('./mock/mock-media');
const { registerFxBakeIpc } = require('./fx-bake');
const { resolveProjectTarget, replaceLink } = require('./project-paths');
const { appPagesArgument, navigationFor, popupFor } = require('./app-pages');
const { createFileAccess, isLocalWebUrl } = require('./file-access');
const { createProgramConsent, createNetworkGate, createFileConsent } = require('./consent');
const { createOutputFolders, assertSameFolder } = require('./output-folders');
const { findLinks, computersOf, holdsProject, someLeaves } = require('./project-links');
const { createRedirectGuard } = require('./redirect-guard');
const { programEnv } = require('./agent-env');
const { createFolderOpener } = require('./open-folder');
const { registerOfxIpc } = require('./ofx/registerOfxIpc');
const { registerMediaBrowseIpc } = require('./media-browse');
const { registerPlaybackCacheIpc } = require('./playback-cache');
const { registerLibrary3dIpc } = require('./library-download');
const { registerPricePagesIpc } = require('./price-pages');
const {
  ensureAudioMasteringEnvironment,
  probeAudioMasteringEnvironment,
  runAudioMasteringProcess,
} = require('./audio-mastering-runtime');
const {
  ensureMatcheringEnvironment,
  probeMatcheringEnvironment,
  runAudioRemasterProcess,
} = require('./audio-remaster-runtime');
const {
  probeCorridorKeyEnvironment,
  runCorridorKeyProcess,
  setupCorridorKeyEnvironment,
} = require('./corridor-key-runtime');
const {
  probeSurfaceMapEnvironment,
  runSurfaceMapProcess,
  setupSurfaceMapEnvironment,
} = require('./surface-map-runtime');
const fontList = require('font-list');
const midjourneyAgent = require('./midjourney-agent');
const localAgents = require('./local-agents');
const { untilRendererResets } = require('./renderer-lifecycle');
const studioMcp = require('./studio-mcp-server');
const agentConnect = require('./agent-connect');
const localAi = require('./local-ai');

// #124: what may leave this computer. Before any window or request; in the live mode it changes nothing.
const providerMode = createProviderMode({ folder: app.getPath('userData'), ffmpeg: ffmpegBinaryPath });
providerMode.guardFetch();
providerMode.register(ipcMain);
app.on('session-created', (created) => providerMode.install(created));

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

const PROJECT_FOLDERS = [
  'media/images',
  'media/images/references',
  'media/images/avatars',
  'media/images/storyboards',
  'media/videos',
  'media/videos/storyboards',
  'media/audio',
  'scripts',
  'exports',
];

const ensureProjectFolders = async (rootPath) => {
  await Promise.all(PROJECT_FOLDERS.map(async (folder) => {
    // Nothing is made through a link before the user is asked (#85); media on another disk is a normal way to work (#20).
    const isLink = !isMediaPath(folder) && (await fs.lstat(path.join(rootPath, folder)).catch(() => null))?.isSymbolicLink();
    if (!isLink) await fs.mkdir(path.join(rootPath, folder), { recursive: true });
  }));
};
const isMediaPath = (relativePath) => /^media\//i.test(relativePath);

const {
  PROJECT_FILE_NAME,
  PROJECT_FILE_BACKUP_NAME,
  projectFilePath,
  projectBackupFilePath,
  parseProjectJson,
  readOwnFile,
  readProjectFile,
  assertBinaryTarget,
  writeProjectJsonAtomic,
  PENDING_TASKS_NAME,
  assertMayReplaceProject,
  assertOwnName,
  assertFolderNotNewer,
  prepareProjectSave,
  inTurn,
  writeProjectJsonNow,
  openProjectFile,
  repairProjectFile,
} = require('./project-file');
const { applyPulledFiles, clearPulledFiles, fingerprintProjectFile, stagePulledFile } = require('./cloud-files');

/** What a project may make the app read (file-access.js). The data and temp folders sit under private ones. */
const fileAccess = createFileAccess({
  storePath: path.join(app.getPath('userData'), 'known-computers.json'),
  // Not the whole data folder: it also keeps the token of Connect an agent and the browser's own files.
  ownFolders: ['media-cache', 'voice-samples', 'library3d-cache', 'midjourney'].map((name) => path.join(app.getPath('userData'), name)),
  openRoots: [app.getPath('temp'), app.getAppPath(), path.join(__dirname, '..')],
});

const MAX_COMPUTERS = 20;

/**
 * The computers something points to, before anything of it loads: asks the user (`ask`) or refuses. Every
 * name is shown, because the answer is kept for all of them.
 */
const allowComputers = async (event, computers, { ask, what }) => {
  if (!computers.length) return;
  if (computers.length > MAX_COMPUTERS) throw new Error(`This ${what} points to ${computers.length} other computers, so it was not opened.`);
  const names = computers.join(', ');
  if (!ask) throw new Error(`This ${what} points to other computers (${names}). Open it to decide whether to allow them.`);
  const options = {
    type: 'warning',
    buttons: ['Cancel', `Open ${what}`],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: `This ${what} uses other computers`,
    message: `This ${what} has files or addresses on ${computers.length === 1 ? 'another computer' : 'other computers'}:`,
    detail: `${computers.map((name) => `"${name}"`).join('\n')}\n\nOpening it connects to them, and Windows may send them your sign-in. Open it only if you know them. The app will not ask again for the same ones.`,
  };
  const win = BrowserWindow.fromWebContents(event.sender);
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  if (response !== 1) throw new Error(`Not opened: this ${what} points to other computers (${names}).`);
  fileAccess.trust(computers);
};

/** Only Windows contacts a computer by following a link, and not all the links of this folder could be read. */
const uncheckedFolders = new Set();
const allowUncheckedLinks = async (event, folderPath, { ask }) => {
  if (process.platform !== 'win32' || uncheckedFolders.has(folderPath)) return;
  if (!ask) throw new Error('Part of this project folder could not be checked. Open the project to decide.');
  const yes = await askUser(event.sender, {
    buttons: ['Cancel', 'Open project'],
    title: 'Part of this project could not be checked',
    message: 'Open this project without checking all its files?',
    detail: `${folderPath}\n\nThe folder has too many files, or some that cannot be listed. A link among them could lead to another computer, and Windows may send it your sign-in. Open it only if you know where the project comes from.`,
  });
  if (!yes) throw new Error('Not opened: part of the project folder could not be checked.');
  uncheckedFolders.add(folderPath);
};

/** Always in a studio window: a question of a hidden one (PDF export) could not be seen, and the rest would wait for it. */
const askUser = async (sender, options) => {
  if (sender && sender.isDestroyed()) throw new Error('The window was closed.');
  const own = sender && BrowserWindow.fromWebContents(sender);
  const win = own && mainWindows.has(own) ? own : [...mainWindows].find((entry) => !entry.isDestroyed() && entry.isVisible());
  if (!win) throw new Error('There is no window to ask in.');
  const { response, checkboxChecked } = await dialog.showMessageBox(win, { type: 'warning', defaultId: 0, cancelId: 0, noLink: true, ...options });
  return response === 1 && (checkboxChecked ? 'checked' : true);
};
const openFolder = createFolderOpener({ openPath: (folder) => shell.openPath(folder), assertKnownComputer: fileAccess.assertKnownComputer });

/** ComfyUI and the Python tools run what is typed in their settings, which agents can fill in too. */
const allowProgram = createProgramConsent({
  storePath: path.join(app.getPath('userData'), 'allowed-programs.json'),
  ask: ({ kind, lines }, sender) => askUser(sender, {
    buttons: ['Cancel', `Start ${kind}`],
    title: `Start ${kind}`,
    message: `Start ${kind} on this computer?`,
    detail: `${lines.map(([label, value]) => `${label}:\n${value}`).join('\n\n')}\n\nIt runs with your user account and can do anything you can. Start it only if you recognise it: an agent can fill in these settings. The app asks again if anything here changes.`,
  }),
});

/** Files an agent names that are not in the project or in a folder the user opened (#80). */
const allowAgentFiles = createFileConsent({
  isOpened: ({ path: file, isFolder }) => fileAccess.isOpened(file, { isFolder }),
  ask: ({ lines, total, folders, isFolder }, { sender, by }) => {
    const what = isFolder ? 'folder' : total === 1 ? 'file' : 'files';
    return askUser(sender, {
      buttons: ['Cancel', isFolder ? 'Show the folder' : `Use ${total === 1 ? 'this' : 'these'} ${what}`],
      title: 'An agent wants to use your files',
      message: isFolder ? 'Let the agent see and use the files in this folder?' : total === 1 ? 'Let the agent use this file?' : `Let the agent use these ${total} files?`,
      detail: `${lines.join('\n')}\n\nAsked by: ${by}\n\n${what === 'files' ? 'They are' : 'It is'} outside the project and the folders you opened. The agent can copy ${isFolder ? 'its files' : what === 'files' ? 'them' : 'it'} into the project or send ${what === 'file' ? 'it' : 'them'} to an AI service. If you did not ask for this, cancel.`,
      ...(isFolder ? {} : { checkboxLabel: `Do not ask again for the other files in ${folders === 1 ? 'this folder' : 'these folders'} until I close the app` }),
    });
  },
});

const isOpenedOutput = ({ path: folder, real }) => [folder, real].every((name) => fileAccess.isOpened(name, { isFolder: true }));

/** The folders where files may be saved, whoever asks (#85). */
const outputFolders = createOutputFolders({
  storePath: path.join(app.getPath('userData'), 'output-folders.json'),
  isOpened: isOpenedOutput,
  ask: ({ lines }, sender) => askUser(sender, {
    buttons: ['Cancel', 'Save there'],
    title: 'Save outside the project',
    message: 'Save files in this folder?',
    detail: `${lines.join('\n')}\n\nIt is outside the project and the folders you opened. It is set as the output folder, or the project has a link that leads there. A file there with the same name can be replaced. Allow it if you know this folder; the app remembers a yes.`,
  }),
});

/** The folders where an agent wants files written (#81), and those of the projects it opens or makes (#85). Apart from the ones it may read: a yes to one is not a yes to the other. */
const askAboutAgentFolder = (isProject) => createFileConsent({
  isOpened: isOpenedOutput,
  ask: ({ lines }, { sender, by }) => askUser(sender, {
    buttons: ['Cancel', 'Use this folder'],
    title: isProject ? 'An agent wants to work in another project folder' : 'An agent wants to choose where files are saved',
    message: isProject ? 'Let the agent use this folder for a project?' : 'Let the app save files in this folder?',
    detail: `${lines.join('\n')}\n\nAsked by: ${by}\n\nIt is outside the project and the folders you opened. ${isProject
      ? 'The agent can then use and save files in it, and in the folders inside it, until the app closes.'
      : 'A file there with the same name can be replaced. For Export and Upscale, it stays set as your output folder until you change it, also after a restart.'} If you did not ask for this, cancel.`,
  }),
});
const askAboutAgentOutput = askAboutAgentFolder(false);
const askAboutAgentFile = askAboutAgentFolder(false); // a yes for one file is not a yes for an output folder that stays
const askAboutAgentProject = askAboutAgentFolder(true);
const allowAgentOutput = async (folder, context) => {
  if (isOpenedOutput(folder)) return;
  await (context.isProject ? askAboutAgentProject : context.isFile ? askAboutAgentFile : askAboutAgentOutput)([folder], context);
  await assertSameFolder(folder);
  // Not asked again when the files are saved.
  // Both names: a new folder below a link does not exist yet, so the app could not tell where it leads.
  if (context.isProject) [folder.path, folder.real].forEach(fileAccess.allowFolder);
  else if (!context.isFile) await outputFolders.remember(folder.path);
};

/** Every web request of the page, redirects included, and those of the local AI bridge. */
const networkAllowed = createNetworkGate({
  unknownHost: (url) => { const host = fileAccess.unknownNetworkHost(url); return devServerHosts().has(host) ? '' : host; },
  trust: (hosts) => fileAccess.trust(hosts, { web: true }),
  ask: (host, sender) => askUser(sender, {
    buttons: ['Cancel', 'Connect'],
    title: 'Connect to another computer',
    message: `Connect to "${host}" on your network?`,
    detail: 'The app is about to send a request to this address. Allow it if it is yours, such as a ComfyUI or Ollama server. If you do not know it, cancel: a project, an agent or a web link may have asked for it.\n\nThe app remembers a yes. After a Cancel it asks again when you restart it.',
  }),
});

/** The task journals hold addresses too. The page gets the ones checked here: on a shared folder the files can change. */
const readTaskJournals = async (folderPath) => Object.fromEntries(await Promise.all([PENDING_TASKS_NAME, 'runway-tasks.json'].map(async (name) => {
  try { return [name, JSON.parse((await readOwnFile(folderPath, name)).toString('utf8').replace(/^\uFEFF/, ''))]; } catch { return [name, null]; } // missing or unreadable
})));

const outputGuard = { ...fileAccess, allowOutput: outputFolders.allow, allowInside: outputFolders.allowInside, maySaveInside: outputFolders.maySaveInside };
setFileGuard(outputGuard);
studioMcp.setFileGuard(fileAccess, allowAgentFiles, allowAgentOutput);

// In development Electron loads the Vite dev server; the packaged app loads its own files.
const devServerCandidates = [
  process.env.ELECTRON_START_URL,
  process.env.VITE_DEV_SERVER_URL,
  'http://localhost:5173/studio.html',
  'http://127.0.0.1:5173/studio.html',
  'http://localhost:5174/studio.html',
  'http://127.0.0.1:5174/studio.html',
].filter(Boolean);

const devServerHosts = () => new Set(app.isPackaged ? [] : devServerCandidates.flatMap((url) => { try { return [new URL(url).hostname.toLowerCase()]; } catch { return []; } }));

const openInBrowser = (url) => shell.openExternal(url).catch((error) => console.error('Could not open the link:', error));

/** The pages that get the bridge (app-pages.js). */
const appPageBases = () => (app.isPackaged
  ? [pathToFileURL(path.join(__dirname, '../dist/studio.html')).href]
  : devServerCandidates.flatMap((url) => { try { return [new URL('./', url).href]; } catch { return []; } }));

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0f1115', // Match --app-bg so resizes never flash a foreign colour
    // macOS: hide the title bar and let the toolbar host the traffic lights (Finder/Xcode style).
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } }
      : {}),
    // Window/taskbar icon (Windows/Linux; macOS uses the bundle icon). public/ is copied to dist/ by Vite.
    icon: path.join(__dirname, app.isPackaged ? '../dist/app-icon.png' : '../public/app-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      additionalArguments: [appPagesArgument(appPageBases()), providerMode.argument],
      // Off only in development: a page served from http://localhost cannot load the project's file:// media otherwise.
      // The packaged app is itself a file:// page, which Electron already lets read files and call the providers.
      webSecurity: app.isPackaged,
    },
  });

  // Remove the default menu bar for a cinematic look
  win.setMenuBarVisibility(false);

  const resetZoom = () => {
    if (win.isDestroyed()) return;
    win.webContents.setZoomFactor(1);
    win.webContents.setZoomLevel(0);
  };

  // Prevent accidental pinch-zoom from leaving the UI huge.
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  win.webContents.on('zoom-changed', resetZoom);

  win.webContents.on('before-input-event', (event, input) => {
    const isZoomShortcut =
      (input.control || input.meta) &&
      !input.alt &&
      (input.key === '+' || input.key === '=' || input.key === '-' || input.key === '0');
    const isPinchGesture =
      input.type === 'gesturePinchBegin' ||
      input.type === 'gesturePinchUpdate' ||
      input.type === 'gesturePinchEnd';

    if (isZoomShortcut || isPinchGesture) {
      event.preventDefault();
      resetZoom();
    }
  });

  // In production, load the built index.html
  // In development, load the Vite dev server
  const isDev = !app.isPackaged;

  let devServerIndex = 0;
  const showDevServerHelp = (reason) => {
    const message = `
      <html>
        <body style="background:#0b0f19;color:#e5e7eb;font-family:system-ui;padding:24px;">
          <h2>Dev server not reachable</h2>
          <p>${reason || 'Electron could not load the Vite dev server.'}</p>
          <p>Try:</p>
          <ul>
            <li>Run <code>npm run electron:dev</code> (recommended)</li>
            <li>Or start Vite on port 5173 and then relaunch Electron</li>
          </ul>
        </body>
      </html>
    `;
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(message)}`);
  };

  const tryLoadDevServer = () => {
    if (devServerIndex >= devServerCandidates.length) {
      showDevServerHelp('No reachable dev server URL found.');
      return;
    }
    const targetUrl = devServerCandidates[devServerIndex];
    devServerIndex += 1;
    win.loadURL(targetUrl).catch((error) => {
      console.error(`Failed to load dev server ${targetUrl}:`, error);
      setTimeout(tryLoadDevServer, 600);
    });
  };

  if (isDev) {
    win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      console.error(`did-fail-load (${errorCode}) ${errorDescription} for ${validatedURL}`);
      setTimeout(tryLoadDevServer, 600);
    });
    tryLoadDevServer();
    win.webContents.openDevTools(); // Open DevTools to see errors
  } else {
    win.loadFile(path.join(__dirname, '../dist/studio.html'));
  }

  win.webContents.on('did-finish-load', resetZoom);
  win.on('focus', resetZoom);

  // Open external links (like Gumroad) in the default browser, not the app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    const where = popupFor(url);
    if (where === 'browser') openInBrowser(url);
    return { action: where === 'app' ? 'allow' : 'deny' };
  });

  // The main window stays on the app: a dropped file or link would replace it, with web security off.
  win.webContents.on('will-navigate', (event, url) => {
    const where = navigationFor(url, appPageBases(), { signIn: isDev });
    if (where === 'app') return;
    event.preventDefault();
    if (where === 'browser') openInBrowser(url);
  });
  // A new window shows the app's own content (its first load counts as a page change) and never a web page.
  win.webContents.on('did-create-window', (child) => {
    child.webContents.on('will-navigate', (event, url) => { if (popupFor(url) !== 'app') event.preventDefault(); });
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });

  mainWindows.add(win);
  win.on('closed', () => {
    mainWindows.delete(win);
    // Hidden helper windows (Midjourney session, PDF export) would otherwise keep the
    // process alive after the last studio window closes, holding the profile's storage lock.
    if (mainWindows.size === 0 && process.platform !== 'darwin') app.quit();
  });
  return win;
}

const mainWindows = new Set();

// One process per profile: a second instance cannot open the locked Local Storage
// database, starts with empty storage (setup again, keys "forgotten") and loses what it saves.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = mainWindows;
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

// Windows: after a native alert/confirm/prompt the page keeps showing focus but text fields no
// longer take the caret or keys (Electron bug). Blurring and focusing the window restores them.
ipcMain.on('window:refocus', (event) => {
  // The lost-focus bug after native dialogs is Windows-only; elsewhere blur/focus would only flicker.
  if (process.platform !== 'win32') return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  win.blur();
  win.focus();
  event.sender.focus();
});

// Runway preset voice samples (UI previews, not project media): kept per user, outside projects.
ipcMain.handle('voice:sampleCacheDir', async () => {
  try {
    const dir = path.join(app.getPath('userData'), 'voice-samples');
    await fs.mkdir(dir, { recursive: true });
    return { ok: true, path: dir };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

/** `isOutput`: picked to save files in, so the app remembers it for that. */
ipcMain.handle('project:selectFolder', async (_event, { isOutput = false } = {}) => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  fileAccess.allowFolder(result.filePaths[0]);
  if (isOutput) await outputFolders.remember(result.filePaths[0]).catch(() => undefined);
  return result.filePaths[0];
});

ipcMain.handle('project:selectFile', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Project Files', extensions: ['json'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  fileAccess.allowFolder(path.dirname(result.filePaths[0]));
  return result.filePaths[0];
});

// What a file of the project, or one linked from it, really is: the exports for other editors need it (#99).
ipcMain.handle('project:mediaFacts', async (_event, { folderPath, path: inside, url } = {}) => {
  try {
    // Without a folder, a path would be looked for next to the app.
    const folder = typeof folderPath === 'string' ? folderPath : '';
    const file = resolveSourcePath(folder, { path: folder && typeof inside === 'string' ? inside : null, url: typeof url === 'string' ? url : null });
    if (!file || !(await fs.stat(file)).isFile()) return { exists: false, duration: null };
    const [facts, mock] = await Promise.all([readMediaFacts(ffmpegBinaryPath, file), isMockFile(file)]);
    return { exists: true, ...facts, ...(mock ? { mock } : {}) };
  } catch {
    return { exists: false, duration: null };
  }
});

/** Which of these files came from the mock mode (#124), in the same order. */
const mockFilesSeen = new Map();
ipcMain.handle('project:mockMedia', async (_event, { folderPath, media } = {}) => {
  const folder = typeof folderPath === 'string' ? folderPath : '';
  const found = [];
  for (const entry of Array.isArray(media) ? media.slice(0, 10_000) : []) {
    try {
      const { path: inside, url } = entry;
      const file = resolveSourcePath(folder, { path: folder && typeof inside === 'string' ? inside : null, url: typeof url === 'string' ? url : null });
      const stat = await fs.stat(file);
      const state = `${stat.size} ${stat.mtimeMs}`;
      const seen = mockFilesSeen.get(file);
      const mock = seen?.state === state ? seen.mock : stat.isFile() && await isMockFile(file);
      if (mockFilesSeen.size > 20_000) mockFilesSeen.clear();
      mockFilesSeen.set(file, { state, mock });
      found.push(mock);
    } catch { found.push(false); }
  }
  return found;
});

ipcMain.handle('project:probe', async (_event, { folderPath }) => {
  // A folder with only the backup holds a project too (Open recovers it from there).
  const exists = fsSync.existsSync(projectFilePath(folderPath)) || fsSync.existsSync(projectBackupFilePath(folderPath));
  // #31: a new project or a "Save as" never takes over a folder that already holds something.
  let folderExists = false;
  let empty = true;
  try {
    const entries = await fs.readdir(folderPath);
    folderExists = true;
    empty = entries.length === 0;
  } catch (error) {
    if (!error || error.code !== 'ENOENT') { folderExists = true; empty = false; }
  }
  return { exists, folderExists, empty };
});

ipcMain.handle('project:init', async (_event, { folderPath }) => {
  fileAccess.assertWritable(projectFilePath(folderPath));
  await assertMayReplaceProject(folderPath);
  await ensureProjectFolders(folderPath);
  return { ok: true };
});

ipcMain.handle('project:save', (event, { folderPath, project, assets }) => inTurn(folderPath, async () => {
  fileAccess.assertWritable(projectFilePath(folderPath));
  await prepareProjectSave(folderPath, project); // before its files
  await ensureProjectFolders(folderPath);

  if (Array.isArray(assets)) {
    for (const asset of assets) {
      const { target: targetPath, normalized } = resolveProjectTarget(folderPath, asset.relativePath);
      assertOwnName(normalized);
      assertBinaryTarget(normalized); // project.json goes through writeProjectJsonAtomic
      fileAccess.assertWritable(targetPath);
      // The script is in project.json too: without this copy the project is still whole.
      if (!isMediaPath(normalized) && !(await outputFolders.maySaveInside(folderPath, path.dirname(targetPath), event.sender))) continue;
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await replaceLink(targetPath);
      if (typeof asset.data === 'string') {
        await fs.writeFile(targetPath, asset.data, asset.encoding || 'utf8');
      } else {
        await fs.writeFile(targetPath, Buffer.from(asset.data));
      }
    }
  }

  await writeProjectJsonNow(folderPath, project);
  return { ok: true };
}));

/** `ask`: the user is opening it. The Library and the update check read projects too, and never ask. */
ipcMain.handle('project:load', async (event, { folderPath, ask }) => {
  await allowComputers(event, fileAccess.unknownComputerOf(folderPath), { ask, what: 'project' });
  // Not a project: nothing to look through, and reading it fails below.
  const isProject = await holdsProject(folderPath, [PROJECT_FILE_NAME, PROJECT_FILE_BACKUP_NAME]);
  const links = isProject ? await findLinks(folderPath) : { links: [], incomplete: true };
  await allowComputers(event, computersOf(links.links, fileAccess), { ask, what: 'project' });
  if (isProject && links.incomplete) await allowUncheckedLinks(event, folderPath, { ask });
  const hasLinksOutside = await someLeaves(folderPath, links);
  const opened = await openProjectFile(folderPath);
  const { project, recovered } = opened;
  const taskJournals = await readTaskJournals(folderPath);
  await allowComputers(event, fileAccess.unknownComputers([project, taskJournals]), { ask, what: 'project' });
  fileAccess.allowFolder(folderPath);
  // The questions above come before the first write.
  const unreadableKept = Boolean(recovered && ask) && await repairProjectFile(folderPath, opened);

  // As it is on disk: the page turns its paths into addresses, and copes with a damaged one (#80).
  return {
    project,
    taskJournals,
    hasLinksOutside,
    recoveredFromBackup: Boolean(recovered),
    recoveryReason: recovered?.reason,
    unreadableKept,
  };
});

ipcMain.handle('project:stat', async (_event, { folderPath }) => {
  try {
    const stats = await fs.stat(projectFilePath(folderPath));
    return { exists: true, mtimeMs: stats.mtimeMs, size: stats.size };
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { exists: false };
    }
    throw error;
  }
});

ipcMain.handle('project:readProjectFile', async (_event, { folderPath, relativePath }) => {
  const { target: targetPath } = resolveProjectTarget(folderPath, relativePath);
  fileAccess.assertReadable(targetPath);
  return readProjectFile(folderPath, relativePath);
});

// The cloud copy (#79).
ipcMain.handle('project:fingerprint', async (_event, { folderPath, relativePath }) => {
  fileAccess.assertReadable(resolveProjectTarget(folderPath, relativePath).target);
  return fingerprintProjectFile(folderPath, relativePath);
});

ipcMain.handle('project:clearPull', async (_event, { folderPath }) => {
  fileAccess.assertWritable(resolveProjectTarget(folderPath, 'pull.png').target);
  return clearPulledFiles(folderPath);
});

ipcMain.handle('project:stagePull', async (_event, { folderPath, relativePath, data }) => {
  fileAccess.assertWritable(resolveProjectTarget(folderPath, relativePath).target);
  if (!(data instanceof Uint8Array)) throw new Error('A pulled file is written as bytes.');
  await stagePulledFile(folderPath, relativePath, data);
});

ipcMain.handle('project:applyPull', async (_event, { folderPath, relativePaths, stamp }) => {
  if (!Array.isArray(relativePaths) || typeof stamp !== 'string' || !/^[\w-]{1,60}$/.test(stamp)) throw new Error('Invalid pull.');
  for (const relativePath of relativePaths) {
    for (const name of [relativePath, `conflicts/assets_${stamp}/${relativePath}`]) fileAccess.assertWritable(resolveProjectTarget(folderPath, name).target);
  }
  return inTurn(folderPath, async () => {
    await prepareProjectSave(folderPath); // before its media are replaced
    return applyPulledFiles(folderPath, relativePaths, stamp);
  });
});

ipcMain.handle('project:writeProjectFile', async (event, { folderPath, relativePath, data, encoding, isOutput }) => {
  const { target: targetPath, normalized: normalizedRelativePath } = resolveProjectTarget(folderPath, relativePath);
  fileAccess.assertWritable(targetPath);
  assertOwnName(normalizedRelativePath);
  const resolvedEncoding = encoding || 'utf8';
  if (resolvedEncoding !== 'utf8' && resolvedEncoding !== 'base64') throw new Error(`Unsupported encoding: ${resolvedEncoding}`);
  if (typeof data !== 'string') throw new Error('Project files are written as text or base64.');
  if (resolvedEncoding === 'base64') assertBinaryTarget(normalizedRelativePath);
  if (normalizedRelativePath.toLowerCase() === PROJECT_FILE_NAME && resolvedEncoding === 'utf8') {
    const parsedProject = parseProjectJson(data, PROJECT_FILE_NAME);
    await writeProjectJsonAtomic(folderPath, parsedProject);
    return { ok: true };
  }
  // Nothing is added to a project of a newer format, except what is exported (#96).
  if (!isOutput && !normalizedRelativePath.startsWith('exports/')) await assertFolderNotNewer(folderPath);
  if (isOutput) await outputFolders.allow(folderPath, event.sender);
  // A media folder linked to another disk is a normal way to work (#20).
  if (isOutput || !isMediaPath(normalizedRelativePath)) await outputFolders.allowInside(folderPath, path.dirname(targetPath), event.sender);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await replaceLink(targetPath);
  await fs.writeFile(targetPath, data, resolvedEncoding);
  return { ok: true };
});

ipcMain.handle('project:deleteProjectFile', async (event, { folderPath, relativePath }) => {
  const { target: targetPath, normalized } = resolveProjectTarget(folderPath, relativePath);
  fileAccess.assertWritable(targetPath);
  assertOwnName(normalized);
  await assertFolderNotNewer(folderPath); // nor are its files deleted
  if (!isMediaPath(normalized)) await outputFolders.allowInside(folderPath, path.dirname(targetPath), event.sender);
  try {
    await fs.unlink(targetPath);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { ok: true };
    }
    throw error;
  }
  return { ok: true };
});

ipcMain.handle('project:statPath', async (_event, { folderPath, relativePath }) => {
  const { target: targetPath } = resolveProjectTarget(folderPath, relativePath);
  try {
    const stats = await fs.stat(targetPath);
    return { exists: true, mtimeMs: stats.mtimeMs, size: stats.size };
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { exists: false };
    }
    throw error;
  }
});

ipcMain.handle('project:readFile', async (_event, { filePath }) => {
  fileAccess.assertReadable(filePath);
  const data = await fs.readFile(filePath);
  return data;
});

ipcMain.handle('project:prepareVideoForEditing', async (_event, { filePath, fileName }) => {
  fileAccess.assertReadable(filePath);
  const cacheRoot = path.join(app.getPath('userData'), 'media-cache', 'video-proxies');
  const sourcePath = path.resolve(filePath);
  const sourceInfo = await prepareVideoProxy({
    sourcePath,
    cacheRoot,
    fileName,
  });
  const proxyPath = sourceInfo.proxyPath;

  return {
    ok: true,
    sourcePath,
    sourceUrl: pathToFileURL(sourcePath).toString(),
    proxyPath,
    proxyUrl: pathToFileURL(proxyPath).toString(),
    durationSeconds: typeof sourceInfo.durationSeconds === 'number' ? sourceInfo.durationSeconds : null,
  };
});

ipcMain.handle('project:openFolder', async (_event, { folderPath }) => {
  return openFolder(folderPath);
});

ipcMain.handle('project:listSystemFonts', async () => {
  try {
    const fonts = await fontList.getFonts({ disableQuoting: true });
    return { fonts: Array.isArray(fonts) ? fonts : [] };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { fonts: [], error: reason };
  }
});

registerFxBakeIpc(ipcMain, { fileGuard: outputGuard, getFfmpegPath: () => ffmpegBinaryPath, resolveSourcePath });
// Native OpenFX host sidecar (native/ofx-host): scan, proxy renders and bakes.
const ofxIpc = registerOfxIpc(ipcMain, { getFfmpegPath: () => ffmpegBinaryPath, fileGuard: fileAccess });
app.on('will-quit', () => ofxIpc.dispose());
// Read-only folder browsing for the Media (import) page.
registerMediaBrowseIpc(ipcMain, { getPath: (name) => app.getPath(name), beforeList: (event, dir) => allowComputers(event, fileAccess.unknownComputerOf(dir), { ask: true, what: 'folder' }) });
// Playback performance: render cache files and Optimized Media (src/playback/).
registerPlaybackCacheIpc(ipcMain, {
  getFfmpegPath: () => ffmpegBinaryPath,
  getCacheRoot: () => path.join(app.getPath('userData'), 'media-cache'),
  prepareVideoProxy,
  assertReadable: fileAccess.assertReadable,
});
// 3D libraries (Poly Haven, ambientCG, Sketchfab, Smithsonian): downloads with an app User-Agent, cache without a project.
registerPricePagesIpc(ipcMain);
registerLibrary3dIpc(ipcMain, { getPath: (name) => app.getPath(name), version: app.getVersion() });

ipcMain.handle('project:exportVideo', async (event, { folderPath, project, settings }) => {
  try {
    const outputPath = await renderTimeline(folderPath, project, settings, (progress) => {
      const percent = typeof progress?.percent === 'number' ? progress.percent : 0;
      event.sender.send('export:progress', { ...progress, percent });
    });
    return { ok: true, outputPath };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, error: reason };
  }
});

ipcMain.handle('project:exportStoryboardPdf', async (_event, { folderPath, defaultFileName, html }) => {
  let tempFolder = null;
  let pdfWindow = null;

  try {
    if (!html || typeof html !== 'string') {
      throw new Error('Missing storyboard HTML payload.');
    }

    const safeFileName = String(defaultFileName || 'storyboard.pdf').endsWith('.pdf')
      ? String(defaultFileName || 'storyboard.pdf')
      : `${String(defaultFileName || 'storyboard')}.pdf`;
    const defaultDirectory = folderPath
      ? path.join(folderPath, 'exports')
      : app.getPath('documents');

    await fs.mkdir(defaultDirectory, { recursive: true });

    const saveResult = await dialog.showSaveDialog({
      title: 'Export Storyboard PDF',
      defaultPath: path.join(defaultDirectory, safeFileName),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });

    if (saveResult.canceled || !saveResult.filePath) {
      return { ok: false, canceled: true };
    }

    tempFolder = await fs.mkdtemp(path.join(app.getPath('temp'), 'avs-storyboard-'));
    const tempHtmlPath = path.join(tempFolder, 'storyboard.html');
    await fs.writeFile(tempHtmlPath, html, 'utf8');

    pdfWindow = new BrowserWindow({
      show: false,
      width: 1440,
      height: 1024,
      backgroundColor: '#ffffff',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
      },
    });

    pdfWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pdfWindow.webContents.on('will-navigate', (event) => event.preventDefault());
    await pdfWindow.loadFile(tempHtmlPath);
    await pdfWindow.webContents.executeJavaScript(`
      Promise.resolve()
        .then(() => document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => undefined) : undefined)
        .then(() => Promise.all(Array.from(document.images || []).map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise((resolve) => {
            const finish = () => resolve();
            img.addEventListener('load', finish, { once: true });
            img.addEventListener('error', finish, { once: true });
            setTimeout(finish, 5000);
          });
        })))
        .then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    `);

    const pdfBuffer = await pdfWindow.webContents.printToPDF({
      landscape: true,
      printBackground: true,
      pageSize: 'A4',
      marginsType: 0,
      preferCSSPageSize: true,
    });

    await fs.writeFile(saveResult.filePath, pdfBuffer);
    return { ok: true, outputPath: saveResult.filePath };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, error: reason };
  } finally {
    if (pdfWindow && !pdfWindow.isDestroyed()) {
      pdfWindow.close();
    }
    if (tempFolder) {
      await fs.rm(tempFolder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

ipcMain.handle('audioRemaster:status', async () => {
  return probeMatcheringEnvironment({ verifyImport: true });
});

ipcMain.handle('audioRemaster:setup', async () => {
  return ensureMatcheringEnvironment();
});

ipcMain.handle('audioRemaster:process', async (_event, payload) => {
  allowOutput(payload, 'media', 'audio', 'remasters');
  return runAudioRemasterProcess(payload);
});

ipcMain.handle('audioMastering:status', async () => {
  return probeAudioMasteringEnvironment({ verifyImport: true });
});

ipcMain.handle('audioMastering:setup', async () => {
  return ensureAudioMasteringEnvironment();
});

ipcMain.handle('audioMastering:process', async (_event, payload) => {
  allowOutput(payload, 'media', 'audio', 'remasters');
  return runAudioMasteringProcess(payload);
});

ipcMain.handle('corridorKey:status', async (_event, payload) => {
  return probeCorridorKeyEnvironment(payload);
});

/** These run code found in the folder. Without one there is nothing to run, and the runtime says so. */
const allowToolFolder = async (event, kind, payload) => {
  const typed = String((payload && payload.repoPath) || '').trim();
  if (!typed) return payload;
  fileAccess.assertKnownComputer(typed);
  const repoPath = await realFolder(typed);
  await allowProgram(kind, [['Folder', repoPath]], event.sender);
  return { ...payload, repoPath };
};
/** The folder itself, not a link to it: it is shown, remembered and used. */
const realFolder = (folder) => fs.realpath(path.resolve(folder)).catch(() => { throw new Error(`This folder does not exist: ${folder}`); });
/** The runtimes make their own file names; the folder they go to may be a link. */
const allowOutput = (payload, ...folder) => { if (payload && payload.projectPath) fileAccess.assertWritable(path.join(payload.projectPath, ...folder, 'output.png')); };

ipcMain.handle('corridorKey:setup', async (event, payload) => {
  return setupCorridorKeyEnvironment(await allowToolFolder(event, 'CorridorKey', payload));
});

ipcMain.handle('corridorKey:process', async (event, payload) => {
  allowOutput(payload, 'media', 'videos', 'corridorkey');
  return runCorridorKeyProcess(await allowToolFolder(event, 'CorridorKey', payload));
});

// Local coding agents over ACP (see local-agents.js); the editor's tools reach them through studio-mcp-server.js
localAi.register(ipcMain, { networkAllowed: (url, sender) => providerMode.staysHere(url) && networkAllowed(url, sender), fileAccess, openFolder, refuse: providerMode.refuse });
midjourneyAgent.setFileGuard(outputGuard);
ipcMain.handle('localAgents:list', async () => localAgents.list());
// A reload or a closed window cancels the turn it started (review 4, L7).
ipcMain.handle('localAgents:prompt', async (event, payload) => untilRendererResets(event.sender, () => localAgents.cancel({ agent: payload && payload.agent }), () => { providerMode.refuse('A local agent'); return localAgents.prompt(payload); }));
ipcMain.handle('localAgents:cancel', async (_event, payload) => localAgents.cancel(payload));
ipcMain.handle('localAgents:stop', async (_event, payload) => localAgents.stop(payload));
ipcMain.handle('localAgents:answerPermission', async (_event, payload) => localAgents.answerPermission(payload));
ipcMain.handle('localAgents:openLogin', async (_event, payload) => localAgents.openLogin(payload));
// Text-only agent turns (AI Writer, text steps) on separate short-lived sessions; see agent-writer.js.
require('./agent-writer').register(ipcMain, { refuse: () => providerMode.refuse('A local agent') });
// External agents (Claude Code, Codex, Claude Desktop, scripts) reach the same tools over MCP / REST.
agentConnect.register(ipcMain);

// Jeff: the Midjourney browser agent (see midjourney-agent.js)
ipcMain.handle('midjourney:status', async (_event, payload) => (providerMode.mode === 'live' ? midjourneyAgent.status(payload || {}) : { connected: false, checkedAt: Date.now(), error: null, visible: false }));
ipcMain.handle('midjourney:connect', async () => { providerMode.refuse('Midjourney'); return midjourneyAgent.connect(); });
ipcMain.handle('midjourney:disconnect', async () => midjourneyAgent.disconnect());
ipcMain.handle('midjourney:toggleWindow', async (_event, payload) => { providerMode.refuse('Midjourney'); return midjourneyAgent.toggleWindow(Boolean(payload && payload.show)); });
ipcMain.handle('midjourney:generate', async (_event, payload) => { providerMode.refuse('Midjourney'); return midjourneyAgent.generate(payload); });
ipcMain.handle('midjourney:cancel', async (_event, payload) => midjourneyAgent.cancel(payload || {}));
ipcMain.handle('midjourney:setOptions', async (_event, payload) => midjourneyAgent.setOptions(payload || {}));
ipcMain.handle('midjourney:listJobs', async () => midjourneyAgent.listJobs());
midjourneyAgent.onEvent((event) => {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('midjourney:event', event);
  }
});

ipcMain.handle('surfaceMaps:status', async (_event, payload) => {
  return probeSurfaceMapEnvironment(payload);
});

ipcMain.handle('surfaceMaps:setup', async (event, payload) => {
  return setupSurfaceMapEnvironment(await allowToolFolder(event, 'Depth Anything V2', payload));
});

ipcMain.handle('surfaceMaps:process', async (event, payload) => {
  allowOutput(payload, 'media', 'images', 'surface_maps');
  return runSurfaceMapProcess(payload, { allowRepo: async (repoPath) => (await allowToolFolder(event, 'Depth Anything V2', { repoPath })).repoPath });
});



// MCP Integration
const McpClient = require('./mcp-client');
let mcpClient = null;
let comfyProcess = null;
let comfyLastStart = null;
let comfyLogs = [];
const COMFY_LOG_LIMIT = 500;

const pushComfyLog = (line) => {
  if (!line) return;
  const trimmed = line.toString().trim();
  if (!trimmed) return;
  trimmed.split(/\r?\n/).forEach((entry) => {
    if (!entry) return;
    comfyLogs.push(`${new Date().toISOString()} ${entry}`);
  });
  if (comfyLogs.length > COMFY_LOG_LIMIT) {
    comfyLogs = comfyLogs.slice(comfyLogs.length - COMFY_LOG_LIMIT);
  }
};

ipcMain.handle('mcp:init', async () => {
  if (!mcpClient) {
    try {
      providerMode.refuse('NotebookLM');
      mcpClient = new McpClient();
      await mcpClient.start();
      return { ok: true };
    } catch (e) {
      console.error("Failed to start MCP client:", e);
      mcpClient = null;
      return { ok: false, error: e.message };
    }
  }
  return { ok: true };
});

ipcMain.handle('mcp:listTools', async () => {
  if (!mcpClient) return { tools: [] };
  try {
    const result = await mcpClient.listTools();
    return result;
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('mcp:callTool', async (_event, { name, args }) => {
  if (!mcpClient) return { error: "MCP Client not initialized" };
  try {
    const result = await mcpClient.callTool(name, args);
    return result;
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('mcp:listResources', async () => {
  if (!mcpClient) return { resources: [] };
  try {
    const result = await mcpClient.listResources();
    return result;
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('mcp:readResource', async (_event, { uri }) => {
  if (!mcpClient) return { error: "MCP Client not initialized" };
  try {
    const result = await mcpClient.readResource(uri);
    return result;
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('comfyui:start', async (event, { command, args, cwd }) => {
  const running = () => (comfyProcess && !comfyProcess.killed ? { ok: true, pid: comfyProcess.pid, running: true } : null);
  if (running()) return running();
  if (!command) {
    return { error: 'Missing ComfyUI command.' };
  }
  try {
    // The line the shell gets, so what is shown is what runs.
    const parts = [command, ...(args || [])];
    if (!parts.every((part) => typeof part === 'string') || (cwd && typeof cwd !== 'string')) throw new Error('The ComfyUI command and folder must be text.');
    const line = parts.join(' ');
    if (cwd) fileAccess.assertKnownComputer(cwd);
    const folder = cwd ? await realFolder(cwd) : '';
    await allowProgram('ComfyUI', [['Command', line], ['Folder', folder || '(none set)']], event.sender);
    if (running()) return running(); // started while the question was open
    comfyProcess = spawn(line, [], {
      cwd: folder || undefined,
      env: programEnv(),
      shell: true,
      windowsHide: true,
    });
    comfyLastStart = { command, args, cwd };
    if (comfyProcess.stdout) {
      comfyProcess.stdout.on('data', (data) => {
        const text = data.toString();
        console.log(`[ComfyUI] ${text}`);
        pushComfyLog(text);
      });
    }
    if (comfyProcess.stderr) {
      comfyProcess.stderr.on('data', (data) => {
        const text = data.toString();
        console.error(`[ComfyUI] ${text}`);
        pushComfyLog(text);
      });
    }
    comfyProcess.on('exit', () => {
      comfyProcess = null;
    });
    return { ok: true, pid: comfyProcess.pid, running: true };
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('comfyui:stop', async () => {
  if (!comfyProcess || comfyProcess.killed) {
    return { ok: true, running: false };
  }
  try {
    comfyProcess.kill('SIGTERM');
    comfyProcess = null;
    return { ok: true, running: false };
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('comfyui:status', async () => {
  if (comfyProcess && !comfyProcess.killed) {
    return { running: true, pid: comfyProcess.pid, lastStart: comfyLastStart };
  }
  return { running: false, lastStart: comfyLastStart };
});

ipcMain.handle('comfyui:getLogs', async () => {
  return { lines: comfyLogs };
});

ipcMain.handle('comfyui:clearLogs', async () => {
  comfyLogs = [];
  return { ok: true };
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  const redirects = createRedirectGuard(isLocalWebUrl);
  session.defaultSession.webRequest.onCompleted(redirects.done);
  session.defaultSession.webRequest.onErrorOccurred(redirects.done);
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['file://*/*', 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
    const allowed = /^file:/i.test(details.url)
      ? fileAccess.requestAllowed(details.url) && fileAccess.linkAllowed(details.url)
      : providerMode.allowsAddress(details.url) && redirects.allows(details) && networkAllowed(details.url, details.webContents);
    if (typeof allowed === 'boolean') callback({ cancel: !allowed });
    else allowed.then((yes) => callback({ cancel: !yes }), () => callback({ cancel: true }));
  });
  createWindow();
  studioMcp.start().catch((error) => console.warn('[studio-mcp] could not start', error));

  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().some((window) => window.isVisible())) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  app.isQuittingForReal = true;
  midjourneyAgent.dispose();
  localAgents.dispose();
  localAi.dispose();
});

app.on('will-quit', () => {
  if (mcpClient) {
    mcpClient.stop();
  }
  if (comfyProcess && !comfyProcess.killed) {
    comfyProcess.kill('SIGTERM');
    comfyProcess = null;
  }
});
