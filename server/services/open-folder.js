/**
 * Opens a folder in the system's file manager. The path can come from an agent or a project, and opening
 * a file, or a macOS bundle, would run it (#20).
 */
const fsPromises = require('fs/promises');
const path = require('path');

const MAC_BUNDLE = /\.(app|pkg|mpkg|prefpane|workflow|action|saver|bundle|plugin|qlgenerator|kext|service|xpc)$/i;

const createFolderOpener = ({ openPath, assertKnownComputer, fs = fsPromises, platform = process.platform }) => async (folder) => {
  try {
    if (typeof folder !== 'string' || !path.isAbsolute(folder)) throw new Error('A full folder path is required.');
    assertKnownComputer(folder); // before the disk is touched
    const real = await fs.realpath(folder);
    const isBundle = platform === 'darwin' && (MAC_BUNDLE.test(path.basename(real)) || await fs.access(path.join(real, 'Contents', 'Info.plist')).then(() => true, () => false));
    if (isBundle || !(await fs.stat(real)).isDirectory()) throw new Error('This is not a folder.');
    const error = await openPath(real); // the one that was checked, not the link to it
    return { ok: !error, error: error || null };
  } catch (error) {
    return { ok: false, error: error && error.code === 'ENOENT' ? 'This folder does not exist.' : error.message };
  }
};

module.exports = { createFolderOpener };
