// The files and folders an agent names in a tool call.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { decode, parseFileUrl, realPathOf } = require('./file-access');

const { realFolderOf } = require('./output-folders');

const MEDIA_PATH_KEY = /^(file|image|video|audio|sketch|mask|frame|startFrame|endFrame)Path$/;
const FOLDER_KEY = /^(folder|directory|projectFolder|outputFolder)(Path)?$/;
/** No system takes a path this long, and working one out takes seconds. */
const MAX_PATH = 32 * 1024;
const resolved = (value) => {
  if (value.length > MAX_PATH) throw new Error('This path is too long.');
  return path.resolve(value);
};
const expandHome = (value) => resolved(value.replace(/^~(?=$|\/)/, os.homedir()));

/** On macOS and Linux "\" is a letter of a name, but the page and the list of opened folders take it for the start of another folder. */
const assertNoBackslash = (value) => { if (path.sep === '/' && value.includes('\\')) throw new Error('This path cannot have a "\\".'); };

/** Local media files become file:// URLs the renderer can load (the page is a file:// one, or runs with webSecurity off in development); folders get ~ expanded. */
const resolveFileArgs = (args, guard) => {
  if (!args || typeof args !== 'object') return args || {};
  const out = Array.isArray(args) ? [...args] : { ...args };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && value && MEDIA_PATH_KEY.test(key) && !/^(https?|data|file|blob):/i.test(value)) {
      const absolute = expandHome(value);
      guard.assertReadable(absolute); // before the disk, or another computer, is touched
      if (!fs.existsSync(absolute)) throw new Error(`File not found: ${absolute}`);
      out[key] = pathToFileURL(absolute).href;
    } else if (typeof value === 'string' && value && FOLDER_KEY.test(key)) {
      assertNoBackslash(value);
      const folder = expandHome(value.trim());
      if (folder !== folder.trim()) throw new Error('A folder name cannot start or end with a space.'); // the page would take another one
      guard.assertKnownComputer(folder);
      out[key] = folder;
    } else if (value && typeof value === 'object') {
      out[key] = resolveFileArgs(value, guard);
    }
  }
  return out;
};

const MAX_NAMES = 10_000;

/** Without blank and control characters at the ends, like the page and the browser read it. */
const trimmed = (text) => {
  const clean = text.trim();
  let start = 0;
  let end = clean.length;
  while (start < end && clean.charCodeAt(start) <= 32) start += 1;
  while (end > start && clean.charCodeAt(end - 1) <= 32) end -= 1;
  return clean.slice(start, end).trim();
};

/** Without "." and "..", by their names. path.resolve does it too, but takes seconds with thousands of them. */
const withoutDots = (name) => {
  const { root } = path.parse(name);
  const parts = [];
  for (const part of name.slice(root.length).split(path.sep)) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return root + parts.join(path.sep);
};

/** Every file the page could reach with a text: as an address, or as a path. */
const pathsOf = (text, pageFolder) => {
  if (/^\s*data:/i.test(text)) return [];
  const whole = trimmed(text);
  const page = `${pathToFileURL(pageFolder).href}/`;
  const found = new Set();
  // Browsers drop tabs and line breaks inside an address.
  for (const clean of new Set([whole, whole.replace(/[\t\r\n]/g, '')])) {
    const isPath = !/^[a-z][a-z0-9+.-]+:/i.test(clean); // (C:\ is a path)
    if (!isPath && !/^file:/i.test(clean)) continue;
    // Next to the page there are only files of the app: a word, or a whole script, names nothing else.
    if (!clean || (isPath && !/^([\\/]|[a-z][:|])/i.test(clean) && !/\.\.|%2e/i.test(clean))) continue;
    // "#" and "?" may end the name or be part of it.
    const names = [clean.replace(/[#?].*$/s, ''), clean.replace(/[#?]/g, encodeURIComponent)];
    for (const name of names) {
      if (!URL.canParse(name, page)) continue;
      const file = parseFileUrl(new URL(name, page).href);
      if (file) found.add(!file.host || file.host === 'localhost' || /^[\\/]{2}/.test(file.path) ? file.path : `//${file.host}${file.path}`);
    }
    if (!isPath) continue;
    for (const name of [clean, decode(clean)]) {
      // The Media page writes "\\" and repeated slashes as one.
      const plain = name.replace(/[\\/]+/g, path.sep).replace(/^[\\/]?([a-z])[:|]/i, '$1:'); // "C|" is an old way to write "C:"
      if (path.isAbsolute(plain)) { found.add(name); found.add(plain); } else found.add(`${pageFolder}${path.sep}${plain}`);
    }
  }
  return [...found];
};

/**
 * The files of this computer named anywhere in a tool call, as { path, real }. One the app never reads is left
 * out: it is refused when it is read.
 */
const filesNamedIn = async (args, guard, { pageFolder = path.join(__dirname, '..', 'dist') } = {}) => {
  const texts = new Set();
  const pending = [args];
  const seen = new Set(); // what the page sends can contain itself
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string') {
      if (texts.has(value)) continue;
      texts.add(value);
      // A whole composition can come as JSON in a text.
      if (/^\s*[[{]/.test(value)) try { pending.push(JSON.parse(value)); } catch { /* just text */ }
    } else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      for (const child of Object.values(value)) pending.push(child);
    }
  }
  const names = new Set();
  for (const text of texts) {
    for (const name of pathsOf(text, pageFolder)) names.add(name);
    if (names.size > MAX_NAMES) throw new Error('This call names too many files. Name fewer at a time.');
  }
  const files = new Map();
  for (const name of names) {
    // As it is written too: after a link, ".." leads somewhere else on disk than by its name.
    for (const file of new Set([withoutDots(name), name])) {
      if (file.length > MAX_PATH) continue; // only the short one can be opened
      try {
        guard.assertReadable(file); // before the disk, or another computer, is touched
        if (!(await fs.promises.stat(file)).isFile()) continue;
        const real = await realPathOf(file);
        if (!files.has(real)) files.set(real, { path: file, real });
      } catch { /* not a file, or not one the app reads */ }
    }
  }
  return [...files.values()];
};

/** The folder the page is about to list for an agent, taken like media-browse.js does. */
const folderToList = async (folder, guard) => {
  if (typeof folder !== 'string' || !folder) throw new Error('A folder path is required.');
  const full = resolved(folder);
  // Of a computer the user has not allowed, nothing is touched before they answer.
  try { guard.assertKnownComputer(full); } catch { return { path: full, real: full, isFolder: true }; }
  const real = await realPathOf(full).catch(() => full);
  for (const name of [full, real]) guard.assertReadable(path.join(name, 'any.txt')); // a folder with keys is not even asked about
  return { path: full, real, isFolder: true };
};

/** The argument with which a tool chooses where files are written, and whether it names the file instead of the folder. A new tool that writes where an agent says goes here (#81). */
const OUTPUT_ARGS = {
  upscale_ai_set_output_folder: { key: 'path' },
  export_settings_set: { key: 'outputDirectory' },
  vr_spherical_metadata: { key: 'outputPath', isFile: true, readsOnly: 'inspectOnly' },
  // A project's folder counts as opened by the user from then on, so files are saved there too (#85).
  ...Object.fromEntries(['project_new', 'project_save', 'project_save_as', 'project_open'].map((tool) => [tool, { key: 'folderPath', isProject: true }])),
};
/** Every folder of it is looked up on disk, one by one. */
const MAX_OUTPUT_PATH = 4096;

/** Whether both names are one file: by its name in other letters (A.mp4 and a.mp4), or through a link. */
const isSameFile = async (first, second, guard) => {
  try {
    for (const name of [first, second]) guard.assertReadable(name);
    const [a, b] = await Promise.all([first, second].map((name) => fs.promises.stat(name, { bigint: true })));
    return a.dev === b.dev && a.ino === b.ino;
  } catch { return false; } // one of them does not exist, or is not read
};

/** For a tool that chooses where files are written: its arguments with the full path, that folder, and the arguments that name files to read. */
const outputOf = async (tool, args, guard) => {
  const output = Object.hasOwn(OUTPUT_ARGS, tool) ? OUTPUT_ARGS[tool] : null;
  if (!output || !args || (output.readsOnly && args[output.readsOnly])) return { args, reads: args, folder: null };
  const out = { ...args };
  const fullPath = (value) => {
    const text = value.trim();
    if (!path.isAbsolute(text) && !/^~(?=$|\/)/.test(text)) throw new Error('Pass a full path, not a relative one.');
    assertNoBackslash(text);
    if (text.length > MAX_OUTPUT_PATH) throw new Error('This path is too long.');
    const full = expandHome(text);
    if (full !== full.trim()) throw new Error('A folder name cannot start or end with a space.');
    return full;
  };
  const input = output.isFile && typeof out.inputPath === 'string' && out.inputPath.trim() ? fullPath(out.inputPath) : null;
  if (input) out.inputPath = input; // the page reads the one that is compared here
  let target = out[output.key];
  const { [output.key]: _output, ...reads } = out;
  if (typeof target === 'string' && target.trim()) target = out[output.key] = fullPath(target);
  else if (input) target = input; // written next to it
  else return { args: out, reads: out, folder: null }; // back to the project
  if (input && target === out[output.key] && await isSameFile(target, input, guard)) throw new Error('The output must be another file than the input.');
  const folder = output.isFile ? path.dirname(target) : target;
  // A private folder, or name, is not even asked about.
  guard.assertWritable(output.isFile && target !== input ? target : path.join(folder, 'any.mp4'));
  return { args: out, reads, folder: { path: folder, real: await realFolderOf(folder), isFolder: true }, isProject: Boolean(output.isProject), isFile: Boolean(output.isFile) };
};

const FOLDER_NOTES = new Set(['.DS_Store', '.localized', 'desktop.ini', 'Thumbs.db']);
/** Tools that open a project, or write one: into an empty folder, or the files already there would count as the user's choice (#80). */
const assertProjectFolder = (tool, folder) => {
  if (!['project_save', 'project_save_as', 'project_new', 'project_open'].includes(tool) || !folder) return;
  if (/\.json[\\/]*$/i.test(folder)) throw new Error('Pass a folder, not a .json file.'); // the page would take the folder it is in
  let names = null;
  try { names = fs.readdirSync(folder); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (tool === 'project_open') {
    // By the list of names: following a link there can contact another computer (#85).
    if (!names?.includes('project.json')) throw new Error(`No project.json in ${folder}.`);
    return;
  }
  if (!names) return;
  if (names.includes('project.json')) throw new Error(`${folder} already contains a project. Pick a new folder.`);
  if (names.some((name) => !FOLDER_NOTES.has(name))) throw new Error(`${folder} is not empty. Pick a new folder.`);
};

module.exports = { resolveFileArgs, filesNamedIn, folderToList, outputOf, assertProjectFolder };
