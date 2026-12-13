/**
 * Paths for the project:* file IPC. The renderer names a project folder and a path inside it; a
 * relative path that leaves the folder ("../", an absolute path, a NUL byte) is refused, so a
 * renderer bug or injected script cannot write, read or delete files elsewhere through these
 * handlers. (The folder itself is still the renderer's choice.)
 */
const path = require('path');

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

module.exports = { resolveProjectTarget };
