/**
 * The project files the cloud copy needs (#79): their fingerprints, so that a push only uploads what changed, and a
 * temporary folder for a pull, so that nothing of the project is touched until everything has arrived.
 */
const crypto = require('crypto');
const nodeFs = require('fs');
const path = require('path');
const { assertBinaryTarget, ownFilePath } = require('./project-file');
const { resolveProjectTarget } = require('./project-paths');
const { realPathOf } = require('./file-access');

const fs = nodeFs.promises;
const PULL_FOLDER = '.cloud-pull';
const DROPBOX_BLOCK = 4 * 1024 * 1024;
/** Larger files are not copied (MAX_CLOUD_FILE), so they are not read either. */
const MAX_FILE = 1024 ** 3;
/** Some disks round dates to 2 seconds: a file changed just now could change again with the same date. */
const SETTLED_MS = 3000;
const MAX_FINGERPRINTS = 20_000;
/** By file, size and dates: a project of many GB is read once, not on every save. */
const fingerprints = new Map();

/** Size, MD5 (Google Drive) and Dropbox content hash of a project file; null when it is missing. */
const fingerprintProjectFile = async (rootPath, relativePath) => {
  const real = await ownFilePath(rootPath, relativePath);
  if (!real) return null;
  const keyOf = (stats) => JSON.stringify([real, stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs]);
  const stats = await fs.stat(real);
  if (stats.size > MAX_FILE) return { size: stats.size, md5: '', dropbox: '' };
  const key = keyOf(stats);
  const known = fingerprints.get(key);
  if (known) return known;
  const md5 = crypto.createHash('md5');
  // Dropbox: the SHA-256 of the SHA-256 of each 4 MB block.
  const blocks = crypto.createHash('sha256');
  let block = crypto.createHash('sha256');
  let inBlock = 0;
  let size = 0;
  for await (const chunk of nodeFs.createReadStream(real, { highWaterMark: 1024 * 1024 })) {
    md5.update(chunk);
    size += chunk.length;
    if (size > MAX_FILE) throw new Error(`${relativePath} is still growing.`);
    for (let start = 0; start < chunk.length;) {
      const part = chunk.subarray(start, start + DROPBOX_BLOCK - inBlock);
      block.update(part);
      inBlock += part.length;
      start += part.length;
      if (inBlock === DROPBOX_BLOCK) {
        blocks.update(block.digest());
        block = crypto.createHash('sha256');
        inBlock = 0;
      }
    }
  }
  if (inBlock) blocks.update(block.digest());
  const result = { size, md5: md5.digest('hex'), dropbox: blocks.digest('hex') };
  // Written meanwhile, or just before: the next push reads it again.
  if (keyOf(await fs.stat(real)) !== key || Date.now() - Math.max(stats.mtimeMs, stats.ctimeMs) < SETTLED_MS) return result;
  if (fingerprints.size >= MAX_FINGERPRINTS) fingerprints.delete(fingerprints.keys().next().value);
  fingerprints.set(key, result);
  return result;
};

/** Only media goes through a pull; project.json is written as checked text. */
const mediaPath = (rootPath, relativePath) => {
  const { normalized } = resolveProjectTarget(rootPath, relativePath);
  if (!normalized.startsWith('media/')) throw new Error(`Refusing to pull ${relativePath}: it is not a media file.`);
  assertBinaryTarget(normalized);
  return normalized;
};

/**
 * Also at the start of a pull: a link with this name, or what a crash left, goes away (a link itself, not what it points
 * to). Returns the free space of the disk.
 */
const clearPulledFiles = async (rootPath) => {
  await fs.rm(resolveProjectTarget(rootPath, PULL_FOLDER).target, { recursive: true, force: true });
  // Some network disks do not say.
  return fs.statfs(rootPath).then(({ bavail, bsize }) => bavail * bsize, () => Infinity);
};

/** Whether the folder of this path, or the nearest one that exists, is really inside the project. */
const isInProject = async (rootPath, target) => {
  const root = await realPathOf(rootPath);
  for (let folder = path.dirname(target); ; folder = path.dirname(folder)) {
    const real = await realPathOf(folder).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (real) return real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
    if (path.dirname(folder) === folder) return false;
  }
};

const stagePulledFile = async (rootPath, relativePath, data) => {
  if (data.byteLength > MAX_FILE) throw new Error('The file is larger than 1 GB.');
  const target = path.join(resolveProjectTarget(rootPath, PULL_FOLDER).target, mediaPath(rootPath, relativePath));
  if (!(await isInProject(rootPath, target))) throw new Error('The temporary folder of the pull is a link.');
  await fs.mkdir(path.dirname(target), { recursive: true });
  // Never through a link with this name.
  await fs.rm(target, { force: true });
  await fs.writeFile(target, data, { flag: 'wx' });
};

const move = async (from, to) => {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    // media can be on another disk. A link is moved as a link: a copy would hold what it points to.
    const stats = await fs.lstat(from);
    await fs.rm(to, { force: true });
    if (stats.isSymbolicLink()) await fs.symlink(await fs.readlink(from), to);
    else if (stats.isFile()) await fs.copyFile(from, to, nodeFs.constants.COPYFILE_EXCL);
    else throw new Error('It is not a file.');
    await fs.unlink(from);
  }
};

/** Puts the files of a finished pull in their place; the ones they replace go to conflicts/. Returns the ones that failed. */
const applyPulledFiles = async (rootPath, relativePaths, stamp) => {
  if (!/^[\w-]{1,60}$/.test(stamp)) throw new Error('Invalid pull.');
  const failed = [];
  for (const relativePath of relativePaths) {
    try {
      const normalized = mediaPath(rootPath, relativePath);
      const staged = path.join(resolveProjectTarget(rootPath, PULL_FOLDER).target, normalized);
      if (!(await fs.lstat(staged)).isFile() || !(await isInProject(rootPath, staged))) throw new Error('The downloaded file is not a file.');
      const target = resolveProjectTarget(rootPath, normalized).target;
      const kept = resolveProjectTarget(rootPath, `conflicts/assets_${stamp}/${normalized}`).target;
      const current = await fs.lstat(target).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
      if (current && !current.isFile() && !current.isSymbolicLink()) throw new Error('There is a folder with this name.');
      const replaces = Boolean(current);
      // A linked folder may lead to the user's own files: new ones can go there, none is moved or replaced.
      if (replaces && !(await isInProject(rootPath, target) && await isInProject(rootPath, kept))) throw new Error('It is in a linked folder outside the project, so the file there was not replaced.');
      if (replaces) await move(target, kept);
      try {
        await move(staged, target);
      } catch (error) {
        if (replaces) await move(kept, target);
        throw error;
      }
    } catch (error) {
      failed.push({ path: String(relativePath), reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return failed;
};

module.exports = { applyPulledFiles, clearPulledFiles, fingerprintProjectFile, stagePulledFile };
