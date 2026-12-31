/**
 * Paths for the project:* file IPC. The renderer names a project folder and a path inside it; a
 * relative path that leaves the folder ("../", an absolute path, a NUL byte) is refused, so a
 * renderer bug or injected script cannot write, read or delete files elsewhere through these
 * handlers. (The folder itself is still the renderer's choice.)
 */
const path = require('path');
const nodeFs = require('fs');
const fsPromises = require('fs/promises');
const { realPathOf } = require('./file-access');

const resolveProjectTarget = (folderPath, relativePath) => {
  if (typeof folderPath !== 'string' || !folderPath.trim()) throw new Error('A project folder is required.');
  if (typeof relativePath !== 'string' || !relativePath.trim()) throw new Error('A path inside the project is required.');
  if (folderPath.includes('\0') || relativePath.includes('\0')) throw new Error('Invalid project path.');
  if (path.isAbsolute(relativePath) || /^[a-zA-Z]:/.test(relativePath) || relativePath.startsWith('\\\\')) {
    throw new Error(`Refusing a path outside the project folder: ${relativePath}`);
  }
  const base = path.resolve(folderPath);
  const target = path.resolve(base, relativePath.replace(/\\/g, '/'));
  const prefix = base.endsWith(path.sep) ? base : base + path.sep; // a drive/filesystem root already ends with one
  if (target === base || !target.startsWith(prefix)) {
    throw new Error(`Refusing a path outside the project folder: ${relativePath}`);
  }
  // The same file however it was written ("./project.json", "media/../project.json").
  const normalized = path.relative(base, target).split(path.sep).join('/');
  return { base, target, normalized };
};

/**
 * Before a write: a link at that name, symbolic or hard (a copied project folder can hold one), is removed, so the write makes
 * a file in the project instead of changing the file the link points to (#20). Linked folders are left alone.
 */
const replaceLink = async (target, fs = fsPromises) => {
  // Only a missing file is fine: any other failure stops the write instead of risking the link.
  const stats = await fs.lstat(target).catch((error) => { if (error && error.code === 'ENOENT') return null; throw error; });
  // A pipe too: writing to one waits for ever (#96). A folder stays: the write fails and says so.
  if (stats && !stats.isDirectory() && (!stats.isFile() || stats.nlink > 1)) await fs.unlink(target);
};

/** Opens a file whose links were followed and checked: not one put there since, nor a pipe that never ends. */
const openPlainFile = async (real, { notAFile = 'This is not a file.' } = {}) => {
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = nodeFs.constants;
  const file = await fsPromises.open(real, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    const stats = await file.stat();
    if (!stats.isFile()) throw new Error(notAFile);
    // A folder on the way can be changed for a link too.
    const there = await fsPromises.stat(real);
    // Linux knows the name of what is open; elsewhere the name is looked at once more.
    const now = await realPathOf(process.platform === 'linux' ? `/proc/self/fd/${file.fd}` : real);
    if (now !== real || there.ino !== stats.ino || there.dev !== stats.dev) throw Object.assign(new Error('This file was changed while it was opened. Try again.'), { code: 'CHANGED' });
    return { file, stats };
  } catch (error) {
    await file.close();
    throw error;
  }
};

module.exports = { resolveProjectTarget, replaceLink, openPlainFile };
