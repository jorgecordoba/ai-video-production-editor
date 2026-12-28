/**
 * The services of the local server without the server, for tests: called as the page calls them, by group and method,
 * and what goes in and out is copied, as it is over HTTP. A question of theirs is answered with Cancel.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** `channelOf`: operation of the page → the name of its service (server/operations.ts). */
const startServices = (channelOf) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-services-')));
  // They look for the user's agents and their settings.
  const home = Object.fromEntries(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME'].map((name) => [name, process.env[name]]));
  for (const name of Object.keys(home)) process.env[name] = root;
  const folder = (name) => { const made = path.join(root, name); fs.mkdirSync(made); return made; };
  const { createStudioServices } = require('../../server/services/studio-services.js');
  const { createProviderMode } = require('../../server/services/mock/mock-gate.js');
  const handlers = new Map();
  const dataFolder = folder('data');
  const { dispose } = createStudioServices({
    ipc: { handle: (channel, handler) => handlers.set(channel, handler), on: () => {} },
    dataFolder, openRoots: [os.tmpdir()], documents: folder('documents'), providerMode: createProviderMode({ env: {}, folder: dataFolder, ffmpeg: 'ffmpeg' }),
    ask: async () => false, pick: async () => null, openPath: async () => '', printPdf: async () => Buffer.alloc(0), windowOf: () => null,
  });
  const client = {};
  const sender = { id: 'page', isDestroyed: () => false }; // one page
  for (const [id, channel] of channelOf) {
    if (!handlers.has(channel)) continue;
    const [group, method] = id.split('.');
    (client[group] ??= {})[method] = async (payload) => structuredClone(await handlers.get(channel)({ sender }, structuredClone(payload)));
  }
  return { client, close: () => {
    dispose();
    for (const [name, value] of Object.entries(home)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    fs.rmSync(root, { recursive: true, force: true });
  } };
};

module.exports = { startServices };
