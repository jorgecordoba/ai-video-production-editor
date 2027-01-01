// project.json on disk: atomic writes and the backup used when project.json cannot be read.
const path = require('path');
const { randomUUID } = require('crypto');
const { constants, realpathSync } = require('fs');
const fsPromises = require('fs/promises');
const { openPlainFile, replaceLink, resolveProjectTarget } = require('./project-paths');
const { fold, realPathOf, resolveLink } = require('./file-access');
const { messageOfError } = require('./disk-errors');

const PROJECT_FILE_NAME = 'project.json';
const PROJECT_FILE_BACKUP_NAME = 'project.backup.json';
const PROJECT_FILE_TEMP_NAME = 'project.json.tmp';
/** The project as it was before its first save in format 3: written once and never replaced (#96). */
const PRE_V3_BACKUP_NAME = 'project.pre-v3.backup.json';
/** The format this app reads and writes. The page has the same number in src/utils/projectVersion.ts. */
const SUPPORTED_PROJECT_VERSION = 3;

/** More than the longest text the app could read. */
const MAX_OWN_FILE = 512 * 1024 * 1024;

const projectFilePath = (rootPath) => path.join(rootPath, PROJECT_FILE_NAME);
const projectBackupFilePath = (rootPath) => path.join(rootPath, PROJECT_FILE_BACKUP_NAME);
const projectTempFilePath = (rootPath) => path.join(rootPath, PROJECT_FILE_TEMP_NAME);

const stripBom = (value) => (value && value.charCodeAt(0) === 0xfeff ? value.slice(1) : value);

const parseProjectJson = (raw, sourceLabel = PROJECT_FILE_NAME) => {
  try {
    const project = JSON.parse(stripBom(raw));
    if (!project || typeof project !== 'object' || Array.isArray(project)) throw new Error('it is not a project'); // the backup may be one (#80)
    return project;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in ${sourceLabel}: ${reason}`);
  }
};

const safeUnlink = async (targetPath, fs = fsPromises) => {
  try {
    await fs.unlink(targetPath);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      throw error;
    }
  }
};

/**
 * Whole or not at all, also when the power goes (#155): written aside, waited for until its bytes are on the disk, and
 * only then put in the place of the other. `temp` is in the same folder.
 */
const replaceFile = async (target, temp, data, fs = fsPromises) => {
  await safeUnlink(temp, fs); // left by a crash
  try {
    await fs.writeFile(temp, data, { flag: 'wx', flush: true });
    await fs.rename(temp, target);
  } catch (error) { await safeUnlink(temp, fs).catch(() => undefined); throw error; }
  // The new name too. Windows does not open folders, and writes the names down by itself.
  const folder = await fsPromises.open(path.dirname(target)).catch(() => null);
  await folder?.sync().catch(() => undefined);
  await folder?.close();
};

/** A file of the project: a disk that gets full leaves nothing cut short with its name (#158). */
const writeWhole = (target, data, fs = fsPromises) => replaceFile(target, path.join(path.dirname(target), `.${randomUUID()}.part`), data, fs);

/**
 * Runs `write` in a folder whose links were followed and checked before: who shares it could change it for a link
 * meanwhile (#163, #276). Linux writes through the open folder; elsewhere its name is looked at again, also before each
 * file takes its name: `write` uses the `rename` and `link` it gets.
 */
const inCheckedFolder = async (folder, write) => {
  const assertSame = async (name) => { if (await realPathOf(name) !== folder) throw new Error('This folder was changed while the file was written. Try again.'); };
  if (process.platform !== 'linux') {
    await assertSame(folder);
    const checked = (step) => async (from, to) => { await assertSame(folder); await fsPromises[step](from, to); };
    return write(folder, { ...fsPromises, rename: checked('rename'), link: checked('link') });
  }
  const open = await fsPromises.open(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  const held = `/proc/self/fd/${open.fd}`;
  try {
    await assertSame(held);
    return await write(held, fsPromises);
  } catch (error) {
    if (error?.path?.startsWith?.(held)) { error.path = folder + error.path.slice(held.length); delete error.dest; }
    throw error;
  } finally { await open.close(); }
};
/** A file whole or not at all in such a folder. */
const writeInCheckedFolder = async (real, data, { isNew = false, assertAsShown = async () => undefined } = {}) => {
  const folder = path.dirname(real);
  /** A new file never takes the place of one that came meanwhile. */
  const place = ({ rename, link }) => (!isNew ? async (from, to) => { await assertAsShown(); await rename(from, to); } : async (from, to) => {
    try { await link(from, to); } catch (error) {
      const isThere = error.code === 'EEXIST' || await fsPromises.lstat(to).then(() => true, () => false);
      if (isThere) throw new Error('Another program made this file meanwhile, so it was not replaced.');
      await rename(from, to); // a disk without links, such as a memory card
      return;
    }
    await fsPromises.unlink(from);
  });
  await inCheckedFolder(folder, (held, fsHere) => writeWhole(path.join(held, path.basename(real)), data, { ...fsHere, rename: place(fsHere) }));
};

/** By the text of the links, before following any: on Windows following one can contact another computer (#82). */
const assertLinksStay = async (rootPath, filePath) => {
  let current = filePath;
  for (let hops = 0; hops < 40; hops += 1) {
    const target = await fsPromises.readlink(current).catch(() => null);
    if (target === null) return; // not a link, or missing
    current = resolveLink(path.dirname(current), target);
    const folder = path.dirname(current);
    if (folder !== path.resolve(rootPath) && folder !== await realPathOf(rootPath)) break;
  }
  throw new Error(`${path.basename(filePath)} is a link to a file outside the project folder.`);
};

/**
 * The bytes of a file whose links were followed and checked, all from one open file: what has that name can be changed for a
 * link at any moment by whoever shares the folder (#259).
 */
const readChecked = async (real, name, { most = Infinity, fs = fsPromises } = {}) => {
  // Reading a pipe never ends.
  const { file, stats } = await openPlainFile(real, { notAFile: `${name} is not a file.` });
  try {
    if (stats.size > most) throw Object.assign(new Error(`${name} is too large.`), { code: 'too large' });
    return await fs.readFile(file);
  } finally { await file.close(); }
};

/**
 * A file the app keeps in the project folder. In a folder from someone else it can be a link to a key: its text would
 * reach the page, or be copied into the backup (#20).
 */
const readOwnFile = (rootPath, name, fs = fsPromises) => untilStill(() => readOwnFileOnce(rootPath, name, fs));
/** Another window that saves puts a new file with this name: that is not a file that is missing. */
const untilStill = async (read) => {
  for (let time = 1; ; time += 1) {
    try { return await read(); } catch (error) { if (error?.code !== 'CHANGED' || time === 5) throw error; }
  }
};
const readOwnFileOnce = async (rootPath, name, fs) => {
  const filePath = path.join(rootPath, name);
  await assertLinksStay(rootPath, filePath);
  const [folder, real] = await Promise.all([realPathOf(rootPath), realPathOf(filePath)]);
  if (path.dirname(real) !== folder) throw new Error(`${name} is a link to a file outside the project folder.`);
  return readChecked(real, name, { most: MAX_OWN_FILE, fs });
};

/**
 * Where a file of the project really is, or null when it is missing. One reached through a link that leaves the folder is refused, also
 * through a linked folder: its content would go to the cloud copy (#78). Writes still follow linked folders (#20).
 */
const ownFilePath = async (rootPath, relativePath, fs = fsPromises) => {
  const { target } = resolveProjectTarget(rootPath, relativePath);
  try {
    const [folder, real] = await Promise.all([realPathOf(rootPath), realPathOf(target)]);
    if (!real.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep)) throw new Error(`${relativePath} is a link to a file outside the project folder.`);
    // Reading a pipe never ends.
    if (!(await fs.stat(real)).isFile()) throw new Error(`${relativePath} is not a file.`);
    return real;
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
};

/** Any file of the project, or null when it is missing. */
const readProjectFile = (rootPath, relativePath, fs = fsPromises) => untilStill(async () => {
  const real = await ownFilePath(rootPath, relativePath, fs);
  return real === null ? null : readChecked(real, relativePath, { fs });
});

/** Bytes are for media: JSON is only written as checked text. In any folder, as one may be a link back to the project (#78). */
const assertBinaryTarget = (normalizedPath) => {
  if (/\.json[. ]*(::?\$.*)?$/i.test(path.posix.basename(normalizedPath))) throw new Error(`Refusing to write ${normalizedPath} as binary data.`);
};

/** 0 for a project without a version: older than all. A text ("4.1") counts by its first number. */
const projectVersionOf = (project) => {
  const version = typeof project?.version === 'string' ? Number.parseFloat(project.version) : project?.version;
  return typeof version === 'number' && version > 0 ? version : 0;
};

/**
 * A project file of the folder: its bytes, and its content or null when it is damaged. Null when it is missing, or leads
 * out of the folder. A disk that does not answer now is an error: the file may be fine, and must not be replaced.
 */
const readSaved = async (rootPath, name = PROJECT_FILE_NAME, fs = fsPromises) => {
  let raw;
  try {
    raw = await readOwnFile(rootPath, name, fs);
  } catch (error) {
    if (error?.code && error.code !== 'ENOENT' && error.code !== 'ELOOP') throw new Error(`${name} cannot be read now (${error.code}). Nothing was changed.`);
    return null;
  }
  try {
    return { raw, project: parseProjectJson(raw.toString('utf8'), name) };
  } catch {
    return { raw, project: null };
  }
};

/** The same, only when it is good. */
const readCurrentProject = async (rootPath, name = PROJECT_FILE_NAME, fs = fsPromises) => {
  const saved = await readSaved(rootPath, name, fs);
  return saved?.project ? saved : null;
};

const assertSupported = (project, what) => {
  const version = projectVersionOf(project);
  if (version > SUPPORTED_PROJECT_VERSION) throw new Error(`${what} was saved by a newer version of this app (project format ${version}; this one writes ${SUPPORTED_PROJECT_VERSION}). Nothing was written. Update the app to change it.`);
};

/**
 * Refuses to write over a project of a newer format, or to write one: this app would drop or misread what it does not
 * know (#96). Without `project`, only the one in the folder is looked at. When project.json is damaged or missing, its
 * backup tells the format. `known` is the one of the two that can be read.
 */
const assertMayReplaceProject = async (rootPath, project, fs = fsPromises) => {
  assertSupported(project, 'This project');
  const current = await readCurrentProject(rootPath, PROJECT_FILE_NAME, fs);
  const known = current ?? await readCurrentProject(rootPath, PROJECT_FILE_BACKUP_NAME, fs);
  if (known) assertSupported(known.project, 'The project in this folder');
  return { current, known };
};

/** The same for a single file of the folder. Imports write many: project.json is read again only when it changed. */
const checkedFiles = new Map();
const assertFolderNotNewer = async (rootPath) => {
  const stats = await fsPromises.stat(projectFilePath(rootPath)).catch(() => null);
  const state = stats && `${stats.ino} ${stats.mtimeMs} ${stats.size}`;
  if (state && checkedFiles.get(rootPath) === state) return;
  await assertMayReplaceProject(rootPath);
  if (state) checkedFiles.set(rootPath, state);
};

/** What the app keeps next to project.json. */
const UNREADABLE_NAME = 'project.unreadable.json';
const PENDING_TASKS_NAME = 'pending-tasks.json';
const KEPT_NAMES = [PROJECT_FILE_BACKUP_NAME, PROJECT_FILE_TEMP_NAME, PRE_V3_BACKUP_NAME, `${PRE_V3_BACKUP_NAME}.tmp`, UNREADABLE_NAME];

const plainName = (name) => fold(name).toLowerCase().replace(/[. ]*(::?\$.*)?$/, '');
/** For a program that writes files by itself: project.json, the lists of paid work, the lock and the copies are the app's (#163). */
const isFileOfApp = (fileName) => {
  const name = plainName(fileName);
  return [PROJECT_FILE_NAME, ...KEPT_NAMES].includes(name) || /^(pending|runway)-tasks\.json/.test(name) || /~\d+\.jso$/.test(name) || /^\.(cancel-|tmp-base-|aivp-lock\.json$)/.test(name);
};

/**
 * The page, and the agents through it, write project.json and the pending tasks by their own name, and never the copies
 * the app keeps. In any folder, as one may be a link back to the project; Windows ignores dots and spaces at the end of
 * a name, and has a short one for each file (PROJEC~1.JSO).
 */
const assertOwnName = (normalizedPath) => {
  const name = plainName(path.posix.basename(normalizedPath));
  const isOwn = name === PROJECT_FILE_NAME || name === PENDING_TASKS_NAME;
  if (KEPT_NAMES.includes(name) || /~\d+\.jso$/.test(name) || (isOwn && normalizedPath !== name)) throw new Error(`${normalizedPath} is a file of the app and is not written or deleted this way.`);
};

/**
 * Keeps the bytes of a project of an older format, once, before anything of a save is written. A failure stops the save.
 * `known`: from assertMayReplaceProject; it can be the backup, when that is all there is.
 */
const keepPreV3Backup = async (rootPath, known, fs = fsPromises) => {
  if (!known || projectVersionOf(known.project) >= 3) return;
  const target = path.join(rootPath, PRE_V3_BACKUP_NAME);
  // A link would follow the file it leads to. One with several names on the disk (a copy of the folder) stays.
  const stats = await fs.lstat(target).catch((error) => { if (error?.code === 'ENOENT') return null; throw error; });
  if (stats?.isSymbolicLink()) await fs.unlink(target);
  else if (stats) {
    const kept = (await readCurrentProject(rootPath, PRE_V3_BACKUP_NAME, fs))?.project;
    if (kept && Object.keys(kept).length && projectVersionOf(kept) < 3) return;
  }
  // Missing, damaged, or no such copy: written aside first, so that a half-written copy never counts as the backup.
  try { await replaceFile(target, `${target}.tmp`, known.raw, fs); } catch (error) {
    throw new Error(`The copy of the project before the new format (${PRE_V3_BACKUP_NAME}) could not be written, so nothing was saved: ${messageOfError(error)}`);
  }
};

/** One save of a folder at a time: its files and its project.json belong together. Not inside another turn: it would wait for itself. */
const turns = new Map();
const inTurn = async (rootPath, write) => {
  let key = path.resolve(rootPath);
  try { key = realpathSync(key); } catch { /* a new folder */ } // the same project through a link is the same turn
  const turn = (turns.get(key) ?? Promise.resolve()).then(write, write);
  turns.set(key, turn);
  try { return await turn; } finally { if (turns.get(key) === turn) turns.delete(key); }
};

/** Before the files of a save or a pull: whether it may go on, and the copy from before format 3. */
const prepareProjectSave = async (rootPath, project) => keepPreV3Backup(rootPath, (await assertMayReplaceProject(rootPath, project)).known);

/**
 * Replace project.json through a temp file and rename. The backup holds the PREVIOUS project.json
 * (review 4, L8): it used to be written with the new content, so it could never bring back what a
 * save replaced. An unreadable previous file is not copied over a good backup; the first save of a
 * folder writes the backup with the new content, so a torn first write still has a copy.
 */
const writeProjectJsonNow = async (rootPath, project, fs = fsPromises) => {
  const { current, known } = await assertMayReplaceProject(rootPath, project, fs);
  // An older copy (one pulled from the cloud) does not take the format back.
  const version = projectVersionOf(known?.project);
  const payload = JSON.stringify(version > projectVersionOf(project) ? { ...project, version } : project, null, 2);
  const tempPath = projectTempFilePath(rootPath);
  const primaryPath = projectFilePath(rootPath);
  const backupPath = projectBackupFilePath(rootPath);
  const previous = current ? current.raw.toString('utf8') : null;
  await keepPreV3Backup(rootPath, known, fs);
  await replaceLink(backupPath, fs);
  const hadBackup = await fs.access(backupPath).then(() => true, () => false);
  if (previous !== null) await replaceFile(backupPath, tempPath, previous, fs);
  await replaceFile(primaryPath, tempPath, payload, fs);
  // The project is already saved: without this copy the next save writes it.
  if (previous === null && !hadBackup) await replaceFile(backupPath, tempPath, payload, fs).catch(() => undefined);
  return payload;
};
/** For whoever has no turn yet. */
const writeProjectJsonAtomic = (rootPath, project, fs) => inTurn(rootPath, () => writeProjectJsonNow(rootPath, project, fs));

/**
 * The project of a folder, or its previous save (`recovered`) when project.json is damaged or missing. Writes nothing:
 * the Library and the update check open projects too, and the user would then find it repaired and never know (#84).
 */
const openProjectFile = async (folderPath) => {
  const current = await readSaved(folderPath);
  if (current?.project) return { project: current.project, recovered: null };
  const damaged = current?.raw ?? null;
  // Not the words of the parser: they quote the file, which can come from someone else.
  const reason = damaged ? 'it is damaged' : 'it is missing, or a link out of the project folder';
  const backup = await readCurrentProject(folderPath, PROJECT_FILE_BACKUP_NAME);
  if (!backup) throw new Error(`Failed to load project JSON: ${PROJECT_FILE_NAME} cannot be used (${reason}), and there is no good ${PROJECT_FILE_BACKUP_NAME}.`);
  return { project: backup.project, recovered: { reason, damaged } };
};

/**
 * The user opened a project from its backup: the damaged file is kept next to it, and the previous save takes its place
 * (review 6, L2). True when the damaged file was kept. One of a newer format is only read, so it stays as it is.
 */
const repairProjectFile = (folderPath, { project, recovered }) => inTurn(folderPath, async () => {
  if (projectVersionOf(project) > SUPPORTED_PROJECT_VERSION) return false;
  // The questions before opening take their time, and on a shared folder somebody may have put it right.
  const now = (await readSaved(folderPath))?.raw;
  if (now ? !recovered.damaged?.equals(now) : recovered.damaged) throw new Error('The project changed while it was being opened. Open it again.');
  if (recovered.damaged) {
    const target = path.join(folderPath, UNREADABLE_NAME);
    try {
      await replaceLink(target);
      await replaceFile(target, `${target}.tmp`, recovered.damaged);
    } catch {
      return false; // without its copy, the damaged file stays where it is
    }
  }
  await writeProjectJsonNow(folderPath, project).catch(() => undefined);
  return Boolean(recovered.damaged);
});

/**
 * Puts a finished file of the app (`source`, in a private folder) in a folder that others may write to: under a name that nothing
 * has, and in that same folder, although it is changed for a link meanwhile (#263). `copyName`: the name while it is copied from
 * another disk; `onCopy` hears its path before. Gives back the path, or null when the name is taken.
 */
const placeInFolder = async (source, realFolder, name, { copyName, onCopy = (_path) => undefined } = {}) => {
  const isLinux = process.platform === 'linux';
  const open = isLinux ? await fsPromises.open(realFolder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW) : null;
  const folder = open ? `/proc/self/fd/${open.fd}` : realFolder;
  const assertSame = async () => { if (await realPathOf(folder) !== realFolder) throw new Error('This folder was changed while the file was written. Try again.'); };
  const target = path.join(folder, name);
  const isTaken = () => fsPromises.lstat(target).then(() => true, () => false);
  try {
    await assertSame();
    if (await isTaken()) return null; // before a long copy
    try {
      await fsPromises.link(source, target);
      return path.join(realFolder, name);
    } catch (error) {
      if (error.code === 'EEXIST') return null; // else another disk, or one without links
    }
    const copy = path.join(folder, copyName);
    onCopy(path.join(realFolder, copyName));
    await assertSame();
    await fsPromises.copyFile(source, copy, constants.COPYFILE_EXCL); // never through a link
    try {
      await assertSame();
      try { await fsPromises.link(copy, target); } catch (error) {
        if (error.code === 'EEXIST') return null;
        // A disk without links, such as a memory card.
        if (await isTaken()) return null;
        await fsPromises.rename(copy, target);
      }
      return path.join(realFolder, name);
    } finally { await fsPromises.rm(copy, { force: true }); }
  } finally { await open?.close(); }
};

module.exports = {
  placeInFolder, isFileOfApp, writeInCheckedFolder, inCheckedFolder,
  PROJECT_FILE_NAME,
  PROJECT_FILE_BACKUP_NAME,
  PRE_V3_BACKUP_NAME,
  SUPPORTED_PROJECT_VERSION,
  PENDING_TASKS_NAME,
  assertMayReplaceProject,
  assertOwnName,
  assertFolderNotNewer,
  writeWhole,
  prepareProjectSave,
  inTurn,
  writeProjectJsonNow,
  openProjectFile,
  repairProjectFile,
  projectFilePath,
  projectBackupFilePath,
  parseProjectJson,
  readOwnFile,
  ownFilePath,
  readProjectFile,
  assertBinaryTarget,
  writeProjectJsonAtomic,
};
