/**
 * The folders the user approved when the server started (#116). The page, and what a project says, can only name folders
 * inside them, also after following links. In a container there is one: where the projects are mounted.
 */
import { lstat, mkdir, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { hostOfPath } from './services/file-access.js';

export type BrowsedFolder = { name: string; path: string; isProject?: boolean; isFile?: boolean };
const MOST_ENTRIES = 5000;

const isWithin = (path: string, folder: string) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** Where a path leads, also one that does not exist yet: through the nearest folder that does. */
const whereItLeads = async (path: string): Promise<string> => {
  try { return await realpath(path); } catch (error) {
    // A link that leads nowhere could lead somewhere later.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || await lstat(path).then(() => true, () => false) || dirname(path) === path) throw new Error(`This folder cannot be used: ${path}`);
    return join(await whereItLeads(dirname(path)), basename(path));
  }
};

/**
 * `own`: folders of the app itself, which are never shown. `isPrivate`: never shown nor opened. `linkHost`: the computer that a link
 * on the path leads to when nobody allowed it, or ''. It is asked before a link is followed, as on Windows that alone signs in there (#258).
 */
export const createRoots = async ({ roots, own = [], isPrivate = () => false, linkHost = () => '' }: { roots: string[]; own?: string[]; isPrivate?: (path: string) => boolean; linkHost?: (path: string) => string }) => {
  const approved = await Promise.all([...new Set(roots.map((folder) => resolve(folder)))].map(async (path) => {
    const real = await realpath(path).catch(() => { throw new Error(`This folder does not exist: ${path}`); });
    if (!(await stat(real)).isDirectory()) throw new Error(`This is not a folder: ${path}`);
    return { path, real };
  }));
  const knownHosts = new Set(approved.map(({ real }) => hostOfPath(real)));
  const isInside = async (path: string, list: Array<{ path: string; real: string }>) => {
    if (!list.some((root) => isWithin(path, root.path) || isWithin(path, root.real))) return false; // before the disk is touched
    const host = linkHost(path);
    if (host && !knownHosts.has(host)) return false; // nothing on another computer is inside, but on that of a root
    const real = await whereItLeads(path);
    return list.some((root) => isWithin(real, root.real));
  };
  const ownFolders = await Promise.all(own.map(async (path) => ({ path: resolve(path), real: await whereItLeads(resolve(path)) })));

  const assertInside = async (path: unknown) => {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new Error('A full path is required.');
    const full = resolve(path);
    if (await isInside(full, approved) || await isInside(full, ownFolders)) return full;
    throw new Error(`${full} is outside the folders this server may use (${approved.map((root) => root.path).join(', ')}). Start it with --root to add another one.`);
  };
  const assertShown = async (path: string) => {
    const full = await assertInside(path);
    if (isPrivate(join(full, 'any.mp4'))) throw new Error('This folder may hold keys or sign-in data, so the app does not open it.');
    return full;
  };

  return {
    assertInside,
    assertShown,
    /** For a path whose links were followed already. */
    holds: (real: string) => [...approved, ...ownFolders].some((root) => isWithin(real, root.real)),
    /** What the picker shows: the approved folders, or what is in one. `extensions`: files too. */
    browse: async (path?: string, extensions: string[] = []): Promise<{ path: string | null; parent: string | null; folders: BrowsedFolder[]; isCut?: boolean }> => {
      if (!path) return { path: null, parent: null, folders: approved.map((root) => ({ name: root.path, path: root.path })) };
      const full = await assertShown(path);
      const entries = (await readdir(full, { withFileTypes: true }).catch(() => { throw new Error(`This folder cannot be opened: ${full}`); }))
        .filter((entry) => !entry.name.startsWith('.'));
      const shown = entries.slice(0, MOST_ENTRIES);
      const found = await Promise.all(shown.map(async (entry): Promise<BrowsedFolder | null> => {
        const name = join(full, entry.name);
        try {
          if (entry.isSymbolicLink() && !(await isInside(name, approved))) return null;
          const isFolder = entry.isSymbolicLink() ? (await stat(name)).isDirectory() : entry.isDirectory();
          if (!isFolder) return extensions.some((extension) => entry.name.toLowerCase().endsWith(`.${extension}`)) && !isPrivate(name) && !isPrivate(await realpath(name)) ? { name: entry.name, path: name, isFile: true } : null;
          if (isPrivate(join(name, 'any.mp4'))) return null;
          return { name: entry.name, path: name, ...(await lstat(join(name, 'project.json')).then((file) => file.isFile(), () => false) ? { isProject: true } : {}) };
        } catch { return null; } // a broken link, or one the user may not open
      }));
      const parent = approved.some((root) => root.path === full || root.real === full) ? null : dirname(full);
      return {
        path: full,
        parent,
        folders: found.filter((entry) => entry !== null).sort((one, other) => Number(one.isFile ?? false) - Number(other.isFile ?? false) || one.name.localeCompare(other.name, undefined, { numeric: true })),
        ...(entries.length > shown.length ? { isCut: true } : {}),
      };
    },
    create: async (path: string, name: string): Promise<BrowsedFolder> => {
      const folder = await assertShown(path);
      if (typeof name !== 'string' || !name.trim() || name.length > 200 || /[\\/:*?"<>|\0-\x1f]|^\.|[. ]$|^ /.test(name)) throw new Error('This name cannot be used for a folder.');
      const made = join(folder, name);
      await mkdir(made).catch((error) => { throw new Error(error.code === 'EEXIST' ? `There is already something named "${name}" there.` : `The folder could not be made (${error.code}).`); });
      return { name, path: made };
    },
  };
};
export type Roots = Awaited<ReturnType<typeof createRoots>>;
