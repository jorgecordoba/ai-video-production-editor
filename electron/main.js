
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
const { ffmpegBinaryPath } = require('./ffmpeg-handler');
const { createProviderMode } = require('./mock/mock-gate');
const { appPagesArgument, navigationFor, popupFor } = require('./app-pages');
const { isLocalWebUrl } = require('./file-access');
const { createRedirectGuard } = require('./redirect-guard');
const { setBroadcast } = require('./broadcast');
const { createStudioServices } = require('./studio-services');
const studioMcp = require('./studio-mcp-server');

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

// In development Electron loads the Vite dev server; the packaged app loads its own files.
const devServerCandidates = [
  process.env.ELECTRON_START_URL,
  process.env.VITE_DEV_SERVER_URL,
  'http://localhost:5173/index.html',
  'http://127.0.0.1:5173/index.html',
  'http://localhost:5174/index.html',
  'http://127.0.0.1:5174/index.html',
].filter(Boolean);

const devServerHosts = () => new Set(app.isPackaged ? [] : devServerCandidates.flatMap((url) => { try { return [new URL(url).hostname.toLowerCase()]; } catch { return []; } }));

const openInBrowser = (url) => shell.openExternal(url).catch((error) => console.error('Could not open the link:', error));

/** The pages that get the bridge (app-pages.js). */
const appPageBases = () => (app.isPackaged
  ? [pathToFileURL(path.join(__dirname, '../dist/index.html')).href]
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
    win.loadFile(path.join(__dirname, '../dist/index.html'));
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
    // Hidden helper windows (PDF export) would otherwise keep the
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

/** Always in a studio window: a question of a hidden one (PDF export) could not be seen, and the rest would wait for it. */
const askUser = async (sender, options) => {
  if (sender && sender.isDestroyed()) throw new Error('The window was closed.');
  const own = sender && BrowserWindow.fromWebContents(sender);
  const win = own && mainWindows.has(own) ? own : [...mainWindows].find((entry) => !entry.isDestroyed() && entry.isVisible());
  if (!win) throw new Error('There is no window to ask in.');
  const { response, checkboxChecked } = await dialog.showMessageBox(win, { type: 'warning', defaultId: 0, cancelId: 0, noLink: true, ...options });
  return response === 1 && (checkboxChecked ? 'checked' : true);
};

const pickPath = async (_sender, { kind, title, defaultPath, filters }) => {
  if (kind === 'save') {
    const saved = await dialog.showSaveDialog({ title, defaultPath, filters, properties: ['createDirectory', 'showOverwriteConfirmation'] });
    return (!saved.canceled && saved.filePath) || null;
  }
  const picked = await dialog.showOpenDialog({ title, filters, properties: kind === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile'] });
  return (!picked.canceled && picked.filePaths[0]) || null;
};

/** In a hidden window. */
const printPdf = async (html) => {
  let tempFolder = null;
  let pdfWindow = null;
  try {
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

    return await pdfWindow.webContents.printToPDF({
      landscape: true,
      printBackground: true,
      pageSize: 'A4',
      marginsType: 0,
      preferCSSPageSize: true,
    });
  } finally {
    if (pdfWindow && !pdfWindow.isDestroyed()) {
      pdfWindow.close();
    }
    if (tempFolder) {
      await fs.rm(tempFolder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
};

/** The page where the tools of agents run: the one that offered them, or else a studio window. */
const editorWindow = (sender) => {
  if (sender && !sender.isDestroyed()) {
    const owner = BrowserWindow.fromWebContents(sender);
    if (owner && !owner.isDestroyed()) return owner;
  }
  const windows = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
  return windows.find((w) => /studio\.html|index\.html|localhost:\d+\/?$/.test(w.webContents.getURL()) && w.isVisible())
    || windows.find((w) => w.isVisible())
    || windows[0]
    || null;
};

setBroadcast((channel, payload) => {
  for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(channel, payload);
});

const { fileAccess, networkAllowed, dispose } = createStudioServices({
  ipc: ipcMain,
  dataFolder: app.getPath('userData'),
  openRoots: [app.getPath('temp'), app.getAppPath(), path.join(__dirname, '..')],
  documents: app.getPath('documents'),
  version: app.getVersion(),
  providerMode,
  ask: askUser,
  pick: pickPath,
  openPath: (folder) => shell.openPath(folder),
  printPdf,
  isOwnHost: (host) => devServerHosts().has(host),
  windowOf: editorWindow,
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  // The Midjourney window left the app (#107): its sign-in does not stay behind.
  if (fsSync.existsSync(path.join(app.getPath('userData'), 'Partitions', 'midjourney'))) {
    const old = session.fromPartition('persist:midjourney');
    Promise.all([old.clearStorageData(), old.clearCache(), old.clearAuthCache()]).catch((error) => console.warn('The old Midjourney sign-in was not cleared; the next start tries again:', error.message));
  }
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
  dispose();
});
