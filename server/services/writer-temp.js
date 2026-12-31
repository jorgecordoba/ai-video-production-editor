// Temp working folders and the start-up timeout of the text-only agent writer (agent-writer.js).

const fs = require('fs');
const os = require('os');
const path = require('path');

const TEMP_PREFIX = 'avpe-writer-';

/** Temp folders that could not be removed yet (Windows keeps them busy for a moment). */
const leftoverFolders = new Set();

const removeFolder = (folder) => {
  try {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    leftoverFolders.delete(folder);
  } catch {
    leftoverFolders.add(folder);
  }
};

/** Anyone can make a folder in a shared temp folder: only one of this user, that nobody else can change, is ours (#266). */
const isOurs = (stats, uid = process.getuid?.()) => stats.isDirectory() && (uid === undefined || (stats.uid === uid && (stats.mode & 0o022) === 0));

/** Folders of earlier runs that were left behind (crash, killed app): older than an hour. */
const sweepStaleFolders = (now = Date.now(), dir = os.tmpdir()) => {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(TEMP_PREFIX)) continue;
    const folder = path.join(dir, entry.name);
    try {
      const stats = fs.lstatSync(folder);
      if (isOurs(stats) && now - stats.mtimeMs > 60 * 60 * 1000) removeFolder(folder);
    } catch { /* gone */ }
  }
};

const withTimeout = (promise, ms, message) => {
  let timer = null;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

module.exports = { TEMP_PREFIX, isOurs, leftoverFolders, removeFolder, sweepStaleFolders, withTimeout };
