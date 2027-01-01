/**
 * Where files may be saved (#85). An output folder is chosen once and kept, and a folder of a project can be a link: the project may
 * come from someone else. So before a write the folder must be in the project, picked by the user, or allowed in a question.
 */
const nodeFs = require('fs');
const path = require('path');
const { realPathOf } = require('./file-access');
const { createFileConsent } = require('./consent');

const isWithin = (folder, root) => folder === root || folder.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

/** Where a folder leads, also one that does not exist yet: through the nearest one that does. */
const realFolderOf = async (folder) => {
  let known = folder;
  for (;;) {
    const real = await realPathOf(known).catch(() => null);
    if (real) return path.join(real, path.relative(known, folder));
    if (await nodeFs.promises.lstat(known).catch(() => null)) throw new Error(`${known} leads to a place that cannot be found.`);
    if (path.dirname(known) === known) return folder;
    known = path.dirname(known);
  }
};

/** `isInRoots(real)`: false for what may not be used even with a yes. `isOpened({ path, real })`: a folder of the project or one the user opened. A yes, and a folder the user picks, are kept in `storePath`. */
const createOutputFolders = ({ storePath, isOpened, ask, fs = nodeFs, isInRoots = (_real) => true }) => {
  const kept = new Set();
  try { for (const folder of JSON.parse(fs.readFileSync(storePath, 'utf8'))) if (typeof folder === 'string' && path.isAbsolute(folder)) kept.add(folder); } catch { /* none yet */ }
  const isKept = (real) => [...kept].some((folder) => isWithin(real, folder));
  const consent = createFileConsent({ isOpened: (entry) => isKept(entry.real) || isOpened(entry), ask });
  const store = () => fs.writeFileSync(storePath, JSON.stringify([...kept], null, 2));
  const keep = (real) => {
    if (isKept(real)) return;
    kept.add(real);
    try { store(); } catch { /* asked again next time */ }
  };
  /** The folder itself: one chosen as the output, maybe before the app asked about them. */
  const allow = async (folder, context) => {
    const entry = { path: path.resolve(folder), real: await realFolderOf(path.resolve(folder)), isFolder: true };
    if (!isInRoots(entry.real)) throw Object.assign(new Error(`${entry.path} leads outside the folders this server may use (${entry.real}). Start it with --root to add that one.`), { refused: true });
    if (isKept(entry.real) || isOpened(entry)) return;
    await consent([entry], context);
    await assertSameFolder(entry);
    keep(entry.real);
  };
  const allowInside = async (root, folder, context) => {
    const [realRoot, real] = await Promise.all([root, folder].map((name) => realFolderOf(path.resolve(name))));
    if (!isWithin(real, realRoot)) await allow(folder, context);
  };
  const refused = new Set();
  const pending = new Map(); // several saves at once share one question
  /** Whether a folder below `root` is still in it once its links are followed. */
  const staysInside = async (root, folder) => {
    const [realRoot, real] = await Promise.all([root, folder].map((name) => realFolderOf(path.resolve(name)).catch(() => null)));
    return Boolean(realRoot && real) && isWithin(real, realRoot);
  };
  return {
    allow,
    staysInside,
    /** Without a question: whether a folder below `root` stays in it or was already allowed. */
    isAllowedInside: async (root, folder) => {
      if (await staysInside(root, folder)) return true;
      const entry = { path: path.resolve(folder), real: await realFolderOf(path.resolve(folder)).catch(() => null), isFolder: true };
      return Boolean(entry.real) && isInRoots(entry.real) && (isKept(entry.real) || isOpened(entry));
    },
    /** A folder below `root` (the project, or an allowed output folder): only asked about when a link takes it somewhere else. */
    allowInside,
    /** The same for what the app saves by itself: false when the user says no, asked once until the app closes, so the rest is still saved. Any other failure is tried again at the next save. */
    maySaveInside: async (root, folder, context) => {
      const name = path.resolve(folder);
      if (refused.has(name)) return false;
      if (!pending.has(name)) {
        pending.set(name, allowInside(root, folder, context)
          .then(() => true, (error) => { if (error.refused) refused.add(name); return false; })
          .finally(() => pending.delete(name)));
      }
      return pending.get(name);
    },
    /** The folders kept, for the user to see. */
    list: () => [...kept].sort(),
    forget: (folder) => {
      if (!kept.delete(folder)) return;
      consent.forget(folder);
      store();
    },
    /** The user picked it, or said yes to an agent. */
    remember: async (folder) => keep(await realFolderOf(path.resolve(folder))),
    /** The same, with its links followed before the question: the name can lead to another folder by now (#272). */
    rememberReal: (real) => keep(real),
  };
};

/** While the user answered, a link may have been changed to lead somewhere else than the question said. */
const assertSameFolder = async (folder) => {
  if (await realFolderOf(folder.path) !== folder.real) throw new Error(`${folder.path} changed while the question was open, so it was not used.`);
};

module.exports = { createOutputFolders, realFolderOf, assertSameFolder };
