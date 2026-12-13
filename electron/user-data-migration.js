// AI Video Studio is this fork's own app (its own name, app id and data folder), so it no longer
// installs over upstream's AI Video Production Editor. On the first start its data folder is empty:
// copy the previous one once (settings, API keys in Local Storage, recent projects, voice samples),
// leaving the original in place for upstream. Caches are not copied; they rebuild themselves.
const path = require('path');

/** Data folders the app used before, newest naming first. */
const PREVIOUS_DATA_FOLDERS = ['ai-video-production-editor', 'AI Video Production Editor'];

/** Chromium caches and crash dumps: large, rebuilt on demand, and unsafe to copy while in use. */
const SKIPPED = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache', 'Crashpad', 'media-cache', 'blob_storage', 'VideoDecodeStats', 'Shared Dictionary']);

const MARKER = '.copied-from-previous-app.json';

/**
 * Copy the first previous data folder that exists into `to`, once. Skipped when `to` already has a
 * marker or holds data of its own (Local Storage or Preferences). Returns what happened.
 */
const migrateUserDataOnce = ({ fs, appData, to, log = () => {} }) => {
  try {
    if (fs.existsSync(path.join(to, MARKER))) return { copied: false, reason: 'already copied' };
    if (fs.existsSync(path.join(to, 'Local Storage')) || fs.existsSync(path.join(to, 'Preferences'))) return { copied: false, reason: 'has its own data' };
    const from = PREVIOUS_DATA_FOLDERS.map((name) => path.join(appData, name)).find((dir) => path.resolve(dir) !== path.resolve(to) && fs.existsSync(dir));
    if (!from) return { copied: false, reason: 'no previous data' };
    fs.mkdirSync(to, { recursive: true });
    fs.cpSync(from, to, {
      recursive: true,
      errorOnExist: false,
      force: false,
      filter: (source) => {
        const relative = path.relative(from, source);
        return !relative || !SKIPPED.has(relative.split(path.sep)[0]);
      },
    });
    fs.writeFileSync(path.join(to, MARKER), JSON.stringify({ from, at: new Date().toISOString() }, null, 2));
    log(`[user-data] copied settings from ${from}`);
    return { copied: true, from };
  } catch (error) {
    // Usually the previous app is still open (its files are locked). It starts empty this time.
    log(`[user-data] could not copy the previous settings: ${error && error.message ? error.message : error}`);
    return { copied: false, reason: 'error', error };
  }
};

module.exports = { migrateUserDataOnce, PREVIOUS_DATA_FOLDERS, MARKER };
