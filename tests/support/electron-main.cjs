/**
 * The real main process and the real preload without Electron, for tests: `require('electron')` gives a stand-in whose
 * two sides are joined, and values cross it copied, as they do between processes.
 */
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

/** As contextBridge does. */
const freeze = (value) => { if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze); return value; };

/** `picks`: what the user chooses in each folder or file dialog, in order. A question is answered with Cancel. */
const startMain = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-main-')));
  // Its modules look for the user's agents and their settings.
  const home = Object.fromEntries(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME'].map((name) => [name, process.env[name]]));
  for (const name of Object.keys(home)) process.env[name] = root;
  const picks = [];
  const handlers = new Map();
  const toMain = new EventEmitter();
  const toPage = new EventEmitter();
  const copy = (values) => values.map((value) => structuredClone(value));
  const sender = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: (channel, ...values) => { const sent = copy(values); setImmediate(() => toPage.emit(channel, {}, ...sent)); },
  });
  const app = Object.assign(new EventEmitter(), {
    isPackaged: true,
    commandLine: { hasSwitch: () => true },
    getPath: (name) => { const folder = path.join(root, name); fs.mkdirSync(folder, { recursive: true }); return folder; },
    getAppPath: () => path.join(__dirname, '../..'),
    getVersion: () => '0.0.0',
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}), // no window, no servers
    quit: () => {},
  });
  class BrowserWindow {
    static getAllWindows() { return [{ isDestroyed: () => false, webContents: sender }]; }
    static fromWebContents(contents) { return { isDestroyed: () => false, webContents: contents }; }
  }
  const pick = async () => { const filePath = picks.shift(); return { canceled: !filePath, filePaths: filePath ? [filePath] : [], filePath }; };
  let bridge;
  const electron = {
    app, BrowserWindow,
    shell: { openPath: async () => '', openExternal: async () => {} },
    session: { defaultSession: {}, fromPartition: () => ({}) },
    dialog: { showOpenDialog: pick, showSaveDialog: pick, showMessageBox: async () => ({ response: 0 }) },
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), on: (channel, handler) => toMain.on(channel, handler) },
    ipcRenderer: {
      invoke: async (channel, ...values) => {
        try {
          if (!handlers.has(channel)) throw new Error(`No handler registered for '${channel}'`);
          return structuredClone(await handlers.get(channel)({ sender }, ...copy(values)));
        } catch (error) {
          throw new Error(`Error invoking remote method '${channel}': ${error}`);
        }
      },
      send: (channel, ...values) => { toMain.emit(channel, { sender }, ...copy(values)); },
      on: (channel, listener) => toPage.on(channel, listener),
      removeListener: (channel, listener) => toPage.removeListener(channel, listener),
    },
    contextBridge: { exposeInMainWorld: (_name, value) => { bridge = freeze(value); } },
  };

  const page = 'file:///app/dist/index.html';
  const load = Module._load;
  Module._load = (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest));
  const hadWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const { argv } = process;
  try {
    require('../../electron/main.js');
    globalThis.window = { location: { href: page } };
    process.argv = [...argv, require('../../electron/app-pages').appPagesArgument([page])];
    require('../../electron/preload.js');
  } finally {
    Module._load = load;
    process.argv = argv;
    if (hadWindow) Object.defineProperty(globalThis, 'window', hadWindow); else delete globalThis.window;
  }
  return { bridge, picks, root, emit: (channel, value) => sender.send(channel, value), close: () => {
    for (const [name, value] of Object.entries(home)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    fs.rmSync(root, { recursive: true, force: true });
  } };
};

module.exports = { startMain };
