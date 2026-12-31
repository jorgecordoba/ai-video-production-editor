/** Links in a project folder (#82, #85): the project may come from someone else, and one can lead to any file or computer. */
const fs = require('fs/promises');
const path = require('path');
const { realPathOf, resolveLink } = require('./file-access');

/** A project has far fewer files. Past it, the folder is treated as one with links that leave it. */
const MAX_ENTRIES = 200_000;

/**
 * Every link of the folder as { path, target }, without following any: on Windows that alone can contact another computer.
 * `incomplete`: some folder could not be listed, or there are too many files. A file in such a folder can still be opened by its name.
 */
const findLinks = async (folder, { maxEntries = MAX_ENTRIES } = {}) => {
  const links = [];
  let incomplete = false;
  let seen = 0;
  const pending = [folder];
  while (pending.length) {
    const current = pending.pop();
    const entries = await fs.readdir(current, { withFileTypes: true }).catch((error) => { if (error.code !== 'ENOENT') incomplete = true; return []; });
    seen += entries.length;
    if (seen > maxEntries) return { links, incomplete: true };
    for (const entry of entries) {
      const name = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(name);
      else if (entry.isSymbolicLink()) {
        const target = await fs.readlink(name).catch(() => null);
        if (target === null) incomplete = true;
        else links.push({ path: name, target: resolveLink(current, target) });
      }
    }
  }
  return { links, incomplete };
};

/** The computers these links lead to that the user has not allowed. Throws for an address that hides its computer. Only Windows reaches one by a path. */
const computersOf = (links, access, platform = process.platform) => (platform !== 'win32' ? [] : [...new Set(links
  .filter(({ target }) => !/^\\\\\?\\Volume\{/i.test(target)) // a disk of this computer, mounted in a folder
  .flatMap(({ target }) => access.unknownComputerOf(target)))].sort());

/** Whether one of them may leave the folder. One that leads nowhere counts too: its disk may be connected later. */
const someLeaves = async (folder, { links, incomplete }) => {
  if (incomplete) return true;
  if (!links.length) return false;
  // By their text first: following a link that leaves the folder could contact another computer. The rest lead to files of the folder.
  const top = path.resolve(folder);
  if (links.some(({ target }) => target !== top && !target.startsWith(top.endsWith(path.sep) ? top : top + path.sep))) return true;
  const root = await realPathOf(folder);
  for (const link of links) {
    const real = await realPathOf(link.path).catch(() => '');
    if (real !== root && !real.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return true;
  }
  return false;
};

/** The links that lead out of the folder, as { path, real, isFolder }. It follows them: only after the user allowed their computers. */
const linksOutside = async (folder, { links }) => {
  const root = await realPathOf(folder);
  const found = await Promise.all(links.map(async ({ path: name }) => {
    const real = await realPathOf(name).catch(() => null);
    if (!real || real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return [];
    return [{ path: name, real, isFolder: await fs.stat(real).then((stats) => stats.isDirectory(), () => false) }];
  }));
  return found.flat();
};

/** Whether the folder holds a project: the disk decides, as Windows ignores capital letters. Nothing is followed. */
const holdsProject = async (folder, names) => (await Promise.all(names.map((name) => fs.lstat(path.join(folder, name)).then(() => true, () => false)))).some(Boolean);

module.exports = { holdsProject, findLinks, computersOf, someLeaves, linksOutside };
