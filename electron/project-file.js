// project.json on disk: atomic writes and the backup used when project.json cannot be read.
const path = require('path');
const fsPromises = require('fs/promises');
const { replaceLink } = require('./project-paths');

const PROJECT_FILE_NAME = 'project.json';
const PROJECT_FILE_BACKUP_NAME = 'project.backup.json';
const PROJECT_FILE_TEMP_NAME = 'project.json.tmp';

const projectFilePath = (rootPath) => path.join(rootPath, PROJECT_FILE_NAME);
const projectBackupFilePath = (rootPath) => path.join(rootPath, PROJECT_FILE_BACKUP_NAME);
const projectTempFilePath = (rootPath) => path.join(rootPath, PROJECT_FILE_TEMP_NAME);

const stripBom = (value) => (value && value.charCodeAt(0) === 0xfeff ? value.slice(1) : value);

const parseProjectJson = (raw, sourceLabel = PROJECT_FILE_NAME) => {
  try {
    return JSON.parse(stripBom(raw));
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
    previous = await fs.readFile(primaryPath, 'utf8');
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
  writeProjectJsonAtomic,
};
