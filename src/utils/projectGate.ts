/**
 * Projects always live in a folder on disk (#31): the start-up dialog opens one or creates one,
 * and the app is not used without one. Pure helpers for that flow.
 */
import { SUPPORTED_PROJECT_VERSION } from './projectVersion.ts';
import { nameForFile } from './projectName.ts';
import type { RecentProject } from '../types';

/** Characters Windows, macOS or Linux refuse in a folder name, and control characters. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[<>:"/\\|?*\u0000-\u001f]/g;

/**
 * The folder name for a new project called `name`: unsafe characters become spaces, runs of
 * spaces collapse, trailing dots and spaces go (Windows drops them), and names Windows reserves
 * get a suffix. Null when nothing usable is left.
 */
export const projectFolderName = (name: string): string | null => {
  const cleaned = name.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return null;
  // Cut, then drop trailing dots and spaces again (a cut can end on one).
  const limited = cleaned.slice(0, 80).replace(/[. ]+$/, '').trim();
  if (!limited) return null;
  // Windows treats CON, NUL, COM1… as devices also with an extension ("nul.take").
  // The suffix goes right after the reserved stem ("CON.txt" → "CON project.txt": "CON.txt project"
  // would still be the device CON).
  const dot = limited.indexOf('.');
  const stem = (dot < 0 ? limited : limited.slice(0, dot)).trim();
  const safe = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(stem) ? `${stem} project${dot < 0 ? '' : limited.slice(dot)}` : limited;
  // A folder ending in ".json" is read as a project file path by the save code, which would then
  // write into the parent folder: keep it a folder name.
  return /\.json$/i.test(safe) ? `${safe} project` : safe;
};

/** `parent` + the project's folder, with the parent's own separator (Windows or POSIX). */
export const joinProjectFolder = (parent: string, folderName: string): string => {
  const windows = /^[A-Za-z]:\\|^\\\\/.test(parent) || (parent.includes('\\') && !parent.includes('/'));
  const separator = windows ? '\\' : '/';
  const trimmed = parent.replace(/[\\/]+$/, '');
  // A drive or file-system root keeps its separator: "C:\" + name, "/" + name.
  if (!trimmed) return `${separator}${folderName}`;
  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}\\${folderName}`;
  return `${trimmed}${separator}${folderName}`;
};

/** The project.json of a new, empty project (the loader fills every missing part with its default). */
export const newProjectFile = (name: string, savedAt: string) => ({ version: SUPPORTED_PROJECT_VERSION, name: nameForFile(name), savedAt });

/** Session storage: the project that this tab has open, for when it is reloaded. Another tab may have opened another one since. */
export const TAB_PROJECT_KEY = 'open_project_v1';

/**
 * The project to reopen at start-up: the one this tab had, the one a crash interrupted, else the most recently opened.
 * Null when there is none (the start-up dialog is shown).
 */
export const startupProjectPath = (opts: { tabPath?: string | null; crashRecoveryPath?: string | null; recentProjects: RecentProject[] }): string | null => {
  if (opts.tabPath) return opts.tabPath;
  if (opts.crashRecoveryPath) return opts.crashRecoveryPath;
  const latest = [...opts.recentProjects]
    // A network share is not opened unasked (it connects to the server at every launch): the dialog lists it.
    .filter((entry) => entry && typeof entry.path === 'string' && !isNetworkPath(entry.path))
    .filter((entry) => entry && typeof entry.path === 'string' && entry.path.trim())
    .sort((a, b) => (Date.parse(b.lastOpened) || 0) - (Date.parse(a.lastOpened) || 0))[0];
  return latest ? latest.path : null;
};

/** A UNC or network-style path (\\\\server\\share, //server/share). */
export const isNetworkPath = (path: string) => /^(\\\\|\/\/)/.test(path.trim());

/**
 * Why a folder can't take a new project (null when it can): it holds a project, or other files.
 * `probe` is what the server reports about the folder.
 */
export const newProjectFolderProblem = (folderPath: string, probe: { exists: boolean; folderExists?: boolean; empty?: boolean }) => {
  if (probe.exists) return `A project already exists in ${folderPath}. Open it, or choose another name.`;
  if (probe.folderExists && probe.empty === false) return `The folder ${folderPath} already exists and is not empty. Choose another name.`;
  return null;
};

/** Recent projects read from localStorage, ignoring anything malformed. */
export const parseRecentProjects = (raw: string | null): RecentProject[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry) => entry && typeof entry.path === 'string' && entry.path.trim()) : [];
  } catch {
    return [];
  }
};

/**
 * The cloud link a "Save as" copy starts with: none. The original's Drive/Dropbox ids would make the
 * copy publish over the original's cloud file; the copy can be linked again from its own settings.
 */
export const syncForSaveAsCopy = <T extends { provider?: unknown; rootPath?: string; autoSync?: boolean }>(sync: T) =>
  ({ provider: undefined, rootPath: '', autoSync: sync.autoSync !== false });
