/**
 * Questions about what the app is asked to start or contact (#20). The page, a project or an agent can fill in
 * a command or an address, so the user decides in a native dialog, which none of them can answer.
 */
const nodeFs = require('fs');
const { dirname } = require('path');

/** One question at a time: ten at once would be answered without reading. */
const oneByOne = () => {
  let last = Promise.resolve();
  return (task) => { const next = last.then(task); last = next.catch(() => undefined); return next; };
};

/** Text that could look different from what it does: line breaks, control, reversed or blank letters, and gaps that push the end out of sight. */
const UNSHOWABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|[^\S ]| {3}/u;
const MAX_SHOWN = 600;

const showable = (text, ending = 'so it was not started') => {
  if (UNSHOWABLE.test(text)) throw new Error(`It has line breaks, long gaps or invisible characters, ${ending}.`);
  if (text.length > MAX_SHOWN) throw new Error(`It is longer than ${MAX_SHOWN} characters, ${ending}.`);
  return text;
};

/** The same text with those letters written as codes: macOS puts a special space in the names of its screenshots. */
const escaped = (text) => text.replace(new RegExp(UNSHOWABLE, 'gu'), (found) => [...found].map((letter) => `\\u{${letter.codePointAt(0).toString(16)}}`).join(''));

/** Files, or folders, in one question. */
const MAX_LISTED = 15;
/** After this many refusals nothing else is asked until the app restarts, so a page or an agent cannot insist. */
const MAX_REFUSED = 5;

/**
 * What the user allowed to run, exactly as it was shown: any change asks again.
 * `ask({ kind, lines }, context)` answers true or false.
 */
const createProgramConsent = ({ storePath, ask, fs = nodeFs }) => {
  const allowed = new Set();
  const pending = new Map();
  const queue = oneByOne();
  let refusals = 0;
  try { for (const key of JSON.parse(fs.readFileSync(storePath, 'utf8'))) if (typeof key === 'string') allowed.add(key); } catch { /* none yet */ }
  return async (kind, values, context) => {
    const lines = values.map(([label, value]) => [label, showable(String(value))]);
    const key = JSON.stringify([kind, ...lines]);
    if (allowed.has(key)) return;
    if (!pending.has(key)) {
      pending.set(key, queue(() => {
        if (refusals >= MAX_REFUSED) throw new Error('Not started: several programs were refused. Restart the app to be asked again.');
        return ask({ kind, lines }, context);
      }).then((yes) => {
        if (!yes) { refusals += 1; return false; }
        allowed.add(key);
        try { fs.writeFileSync(storePath, JSON.stringify([...allowed], null, 2)); } catch { /* asked again next time */ }
        return true;
      }).finally(() => pending.delete(key)));
    }
    if (!(await pending.get(key))) throw new Error('Not started: you did not allow it.');
  };
};

/**
 * Requests to other computers on the local network: one question per computer. A refusal lasts until the app restarts.
 * Returns true, false or a promise of one of them. `unknownHost(url)` is '' when there is nothing to ask.
 */
const createNetworkGate = ({ unknownHost, trust, ask }) => {
  const refused = new Set();
  const pending = new Map();
  const queue = oneByOne();
  return (url, context) => {
    const host = unknownHost(url);
    if (!host) return true;
    if (refused.has(host)) return false;
    if (!pending.has(host)) {
      pending.set(host, queue(async () => {
        if (!unknownHost(url)) return true; // allowed while another question was open
        if (refused.size >= MAX_REFUSED) return false;
        const yes = await ask(host, context);
        if (yes) trust([host]); else refused.add(host);
        return Boolean(yes);
      }).catch(() => false).finally(() => pending.delete(host)));
    }
    return pending.get(host);
  };
};

/**
 * Files an agent names outside the project and the folders the user opened (#80), as { path, real, isFolder }. A
 * yes counts for those files until the app closes or, when the user ticks it, for the other files of the same
 * folders (not of the ones inside). A folder is asked about alone, before an agent sees what is in it. What
 * counts is where a link leads, and the question shows it.
 * `ask({ lines, total, folders, isFolder }, context)` answers false, true or 'checked'. `isDeep`: a folder counts with all that is inside.
 */
const createFileConsent = ({ isOpened, ask, isDeep = false }) => {
  const files = new Set();
  const folders = new Set();
  /** Parts of a whole project that the user said no to: an agent that tries again gets the same answer without a question (#83). */
  const refusedParts = new Set();
  const queue = oneByOne();
  let refusals = 0;
  const folderOf = ({ real, isFolder }) => (isFolder ? real : dirname(real));
  /** Whether the user said yes to this file or folder. */
  const allows = (entry) => {
    if (files.has(entry.real) || folders.has(folderOf(entry))) return true;
    if (isDeep) for (let folder = folderOf(entry); dirname(folder) !== folder; folder = dirname(folder)) if (folders.has(folder)) return true;
    return false;
  };
  const missing = (entries) => {
    const byReal = new Map(entries.map((entry) => [entry.real, entry]));
    return [...byReal.values()].filter((entry) => !allows(entry) && !isOpened(entry));
  };
  const askAbout = async (wanted, inFolders, context) => {
    const part = context?.inParts ? JSON.stringify(wanted.map((entry) => entry.real).sort()) : '';
    if (part && refusedParts.has(part)) throw Object.assign(new Error('The user already said no to these files. They can copy them into the project with the notice in the app, or start it again to be asked again.'), { refused: true });
    if (refusals >= MAX_REFUSED) throw new Error('The user refused several files in a row, so the app does not ask any more until it is restarted. They can pick the files in the app.');
    const lines = (wanted.length <= MAX_LISTED
      ? wanted.map(({ path, real }) => (path === real ? path : `${path} (leads to ${real})`))
      : inFolders.map(([folder, inside]) => `${folder} (${inside.length} file${inside.length === 1 ? '' : 's'})`)).map(escaped);
    lines.forEach((line) => showable(line, 'so the file was not used'));
    const isFolder = wanted.some((entry) => entry.isFolder);
    const answer = await ask({ lines, total: wanted.length, folders: inFolders.length, isFolder }, context);
    if (!answer) {
      refusals += 1;
      if (part) refusedParts.add(part);
      throw Object.assign(new Error(`The user did not allow this: ${wanted.length === 1 ? wanted[0].path : `${wanted.length} files`} outside the project and the folders they opened. Do not try again unless they ask.`), { refused: true });
    }
    refusals = 0;
    wanted.forEach((entry) => (entry.isFolder ? folders : files).add(entry.real));
    if (answer === 'checked') inFolders.forEach(([folder]) => folders.add(folder));
  };
  /** `context.inParts`: more folders than one question can show go in several (those of a whole project, which an agent cannot shorten). */
  const consent = async (entries, context) => {
    if (!missing(entries).length) return;
    await queue(async () => {
      const byFolder = new Map(); // some may have been allowed while another question was open
      for (const entry of missing(entries)) {
        const folder = folderOf(entry);
        if (!byFolder.has(folder)) byFolder.set(folder, []);
        byFolder.get(folder).push(entry);
      }
      const inFolders = [...byFolder];
      if (inFolders.length > MAX_LISTED && !context?.inParts) throw new Error(`These files are in ${inFolders.length} folders the user has not opened. Name fewer at a time.`);
      for (let at = 0; at < inFolders.length; at += MAX_LISTED) {
        const part = inFolders.slice(at, at + MAX_LISTED);
        await askAbout(part.flatMap(([, inside]) => inside), part, context);
      }
    });
  };
  return Object.assign(consent, { allows, /** The next time it is asked about again. */ forget: (real) => { files.delete(real); folders.delete(real); } });
};

module.exports = { oneByOne, showable, escaped, createProgramConsent, createNetworkGate, createFileConsent };
