// project.json on disk: atomic writes and the backup used when project.json cannot be read.
const path = require('path');
const fsPromises = require('fs/promises');
const { replaceLink, resolveProjectTarget } = require('./project-paths');
const { realPathOf } = require('./file-access');

const PROJECT_FILE_NAME = 'project.json';
const PROJECT_FILE_BACKUP_NAME = 'project.backup.json';
const PROJECT_FILE_TEMP_NAME = 'project.json.tmp';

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

/** By the text of the links, before following any: on Windows following one can contact another computer (#82). */
const assertLinksStay = async (rootPath, filePath) => {
  let current = filePath;
  for (let hops = 0; hops < 40; hops += 1) {
    const target = await fsPromises.readlink(current).catch(() => null);
    if (target === null) return; // not a link, or missing
    current = path.resolve(path.dirname(current), target);
    const folder = path.dirname(current);
    if (folder !== path.resolve(rootPath) && folder !== await realPathOf(rootPath)) break;
  }
  throw new Error(`${path.basename(filePath)} is a link to a file outside the project folder.`);
};

/**
 * A file the app keeps in the project folder. In a folder from someone else it can be a link to a key: its text would
 * reach the page, or be copied into the backup (#20).
 */
const readOwnFile = async (rootPath, name, fs = fsPromises) => {
  const filePath = path.join(rootPath, name);
  await assertLinksStay(rootPath, filePath);
  const [folder, real] = await Promise.all([realPathOf(rootPath), realPathOf(filePath)]);
  if (path.dirname(real) !== folder) throw new Error(`${name} is a link to a file outside the project folder.`);
  // Reading a pipe never ends.
  if (!(await fs.stat(real)).isFile()) throw new Error(`${name} is not a file.`);
  return fs.readFile(real);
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
const readProjectFile = async (rootPath, relativePath, fs = fsPromises) => {
  const real = await ownFilePath(rootPath, relativePath, fs);
  return real === null ? null : fs.readFile(real);
};

/** Bytes are for media: JSON is only written as checked text. In any folder, as one may be a link back to the project (#78). */
const assertBinaryTarget = (normalizedPath) => {
  if (/\.json[. ]*(::?\$.*)?$/i.test(path.posix.basename(normalizedPath))) throw new Error(`Refusing to write ${normalizedPath} as binary data.`);
};

/**
 * Replace project.json through a temp file and rename. The backup holds the PREVIOUS project.json
 * (review 4, L8): it used to be written with the new content, so it could never bring back what a
 * save replaced. An unreadable previous file is not copied over a good backup; the first save of a
 * folder writes the backup with the new content, so a torn first write still has a copy.
 */
const writeProjectJsonAtomic = async (rootPath, project, fs = fsPromises) => {
  const payload = JSON.stringify(project, null, 2);
  const tempPath = projectTempFilePath(rootPath);
  const primaryPath = projectFilePath(rootPath);
  const backupPath = projectBackupFilePath(rootPath);
  let previous = null;
  try {
    previous = (await readOwnFile(rootPath, PROJECT_FILE_NAME, fs)).toString('utf8');
    parseProjectJson(previous);
  } catch {
    previous = null;
  }
  await replaceLink(backupPath, fs);
  await replaceLink(tempPath, fs);
  const hadBackup = await fs.access(backupPath).then(() => true, () => false);
  if (previous !== null) await fs.writeFile(backupPath, previous, 'utf8');
  try {
    await fs.writeFile(tempPath, payload, 'utf8');
    await fs.rename(tempPath, primaryPath);
  } finally {
    await safeUnlink(tempPath, fs).catch(() => undefined);
  }
  if (previous === null && !hadBackup) await fs.writeFile(backupPath, payload, 'utf8');
  return payload;
};

module.exports = {
  PROJECT_FILE_NAME,
  PROJECT_FILE_BACKUP_NAME,
  projectFilePath,
  projectBackupFilePath,
  parseProjectJson,
  readOwnFile,
  ownFilePath,
  readProjectFile,
  assertBinaryTarget,
  writeProjectJsonAtomic,
};
