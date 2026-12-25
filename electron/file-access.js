/**
 * What a project file may make the app read (#20). project.json can come from someone else, and its
 * addresses are loaded as soon as it opens:
 * - other computers (a network share, an address on the local network): Windows sends the user's sign-in
 *   to a share, so the user is asked once per computer before the project is returned;
 * - private files on this computer (keys, browser and agent sign-ins): never read by address.
 * The request filter in main.js covers every image, video, style and fetch of the page.
 */
const nodeFs = require('fs');
const { posix, win32 } = require('path');

const LOCAL_HOSTS = new Set(['', 'localhost']);
const isLoopback = (host) => host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]' || host === '0.0.0.0';
const isPrivateHost = (host) => /^(10|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  || host.startsWith('[') || !host.includes('.') || /\.(local|localdomain|internal|intranet|private|lan|home|corp|arpa)$/.test(host);

/** The computer of a network path (\\server\share, //server/share, \\?\UNC\server\share), or ''. */
const hostOfPath = (value) => {
  const slashed = String(value).replace(/\\/g, '/');
  // server@SSL is WebDAV; wsl$ is the old name of wsl.localhost.
  const name = (host) => host.toLowerCase().replace(/@.*$/, '').replace(/^wsl\$$/, 'wsl.localhost');
  const long = /^\/\/[?.]\/(?:UNC\/+([^/]+))?/i.exec(slashed);
  if (long) return long[1] ? name(long[1]) : (/^\/\/[?.]\/[a-z]:\//i.test(slashed) ? '' : '.'); // "." is a device
  const match = /^\/\/+([^/]+)/.exec(slashed);
  return match ? name(match[1]) : '';
};

/** Decodes each valid %XX run, like Chromium: one bad "%" does not leave the others hidden. */
const decode = (text) => text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
  try { return decodeURIComponent(run); } catch { return run.replace(/%([0-9a-f]{2})/gi, (_match, hex) => String.fromCharCode(parseInt(hex, 16))); }
});

/** A file address as { host, path }, or null when it is not one. */
const parseFileUrl = (value) => {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'file:') return null;
  const path = decode(url.pathname);
  return { host: hostOfPath(path) || hostOfPath(`//${url.hostname}`), path: path.replace(/^\/([a-z]:)/i, '$1') };
};

/** The disk path of a file address, or null. "#" and "?" belong to the name: older projects did not encode them. */
const filePathOfUrl = (value, platform = process.platform) => {
  if (typeof value !== 'string' || !/^file:\/\//i.test(value)) return null;
  const file = parseFileUrl(value.replace(/[#?]/g, encodeURIComponent));
  if (!file || file.path.includes('\0')) return null;
  if (!file.host || file.host === 'localhost' || hostOfPath(file.path)) return file.path;
  return platform === 'win32' ? `\\\\${file.host}${file.path.replace(/\//g, '\\')}` : null;
};

/** Another computer this text points to, or ''. Only text that is an address from its first character. */
const otherComputer = (text, platform) => {
  // Browsers drop control characters and spaces before an address, and tabs and line breaks inside it.
  const start = text.replace(/^[\0-\x20]+/, '');
  if (/^data:/i.test(start)) return '';
  const address = start.replace(/[\t\r\n]/g, '');
  let host = '';
  if (/^https?:/i.test(address)) {
    try {
      const name = new URL(address).hostname.toLowerCase().replace(/\.+$/, '');
      return !isLoopback(name) && isPrivateHost(name) ? name : '';
    } catch { return ''; }
  }
  if (platform !== 'win32') return '';
  // An address the parser refuses may still be opened as a path, so its computer is read from the text.
  if (/^file:/i.test(address)) host = (parseFileUrl(address) || { host: hostOfPath(`//${decode(address.slice(5)).replace(/^[\\/]+/, '')}`) }).host;
  else if (/^[\\/]{2}[^\\/]+[\\/]+[^\\/]/.test(address) || /^[\\/]{2}[?.][\\/]/.test(address)) host = hostOfPath(address);
  // Not a computer name ("// TODO: fix the light", "\\;LanmanRedirector"): nothing to ask, and it is refused when read.
  return LOCAL_HOSTS.has(host) || !/^(\[[\da-f:.]+\]|[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,254})$/u.test(host) ? '' : host;
};

const NOT_A_COMPUTER = /^[.;]/; // a device (\\.\pipe) or a redirector that hides the computer (\\;LanmanRedirector\server)

const PRIVATE_FOLDERS = /\/(\.(ssh|aws|gnupg|kube|docker|azure|config|claude|codex|gemini|antigravity|mozilla|thunderbird|password-store|ai-video-production-editor|local|gcloud|cargo|m2|gradle|nuget|npm|cursor|vscode|terraform\.d|huggingface|kaggle|composer)|library\/(preferences|cookies|safari|accounts|mail|messages|containers|group containers)|keychains|keyrings|appdata|application data|local settings|application support)\//i;
const PRIVATE_NAMES = /^\.|\.(pem|key|ppk|p12|pfx|kdbx|keystore|jks|gpg|asc|env|sqlite3?|db|ldb|log|rdp|ovpn|pst|ost|binarycookies)$|^(login data|cookies|web data)(-journal|-wal|-shm)?$|^(ntuser\.dat.*|studio-connect\.json|known-computers\.json)$/i;
// CODEX~1, VAULT~1.KDB: another name of the same folder or file. Not media (take~1.mp4), which is requested on every seek.
const SHORT_NAME = /\/[^/.]{1,6}~\d{1,6}(\.(?!(mp4|mov|m4v|mkv|avi|mxf|mts|mp3|wav|m4a|aac|ogg|aif|png|jpg|gif|bmp|tif|exr|hdr)$)[^/.]{0,3})?(\/|$)/;
/** Letters some disks take for another one (ſ for s). */
const fold = (path) => path.normalize('NFKC').replace(/ı/g, 'i');

/** One spelling per file: /c:/folder/name or //server/share/name, with "..", "." and what Windows ignores resolved. */
const canonicalPath = (value, platform) => {
  const slashed = String(value).replace(/\\/g, '/');
  const host = hostOfPath(slashed);
  const rest = /^\/\/[?.]\//.test(slashed) ? slashed.replace(/^\/\/[?.]\/(UNC\/+[^/]+)?/i, '/') : slashed.replace(/^\/\/+[^/]+/, '');
  const parts = [];
  for (const raw of rest.split('/')) {
    let part = raw;
    if (platform === 'win32' && !(parts.length === 0 && /^[a-z]:$/i.test(part))) {
      part = part.replace(/:.*$/, '').replace(/ +$/, ''); // name:stream
      if (part !== '..') part = part.replace(/[. ]+$/, '');
    }
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  const path = `${host ? `//${host}` : ''}/${parts.join('/')}`;
  return platform === 'win32' || platform === 'darwin' ? path.toLowerCase() : path;
};

/** `roots`: canonical folders the user opened or picked, and the app's own. Only what is below one is judged. */
const isPrivatePath = (path, roots) => {
  let root = '';
  for (const folder of roots) if (folder.length > root.length && path.startsWith(`${folder}/`)) root = folder;
  const below = path.slice(root.length);
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (PRIVATE_NAMES.test(fold(name)) || PRIVATE_FOLDERS.test(fold(below))) return true;
  // No extension (id_rsa, hosts, Cookies): only media in a folder the user works in.
  return !name.includes('.') && (!root || PRIVATE_FOLDERS.test(fold(path)));
};

const createFileAccess = ({ storePath, openRoots = [], fs = nodeFs, platform = process.platform }) => {
  const trusted = new Set();
  const roots = new Set();
  try { for (const host of JSON.parse(fs.readFileSync(storePath, 'utf8'))) if (typeof host === 'string' && !NOT_A_COMPUTER.test(host)) trusted.add(host); } catch { /* none yet */ }

  const realPath = (path) => { try { return fs.realpathSync.native(path); } catch { return ''; } };
  const addRoot = (folder) => { const root = canonicalPath(folder, platform); if (root !== '/') roots.add(root); };
  for (const folder of openRoots) { addRoot(folder); const real = realPath(folder); if (real) addRoot(real); }

  const trust = (hosts) => {
    const added = hosts.filter((host) => host && !NOT_A_COMPUTER.test(host) && !LOCAL_HOSTS.has(host) && !trusted.has(host));
    if (!added.length) return;
    added.forEach((host) => trusted.add(host));
    try { fs.writeFileSync(storePath, JSON.stringify([...trusted], null, 2)); } catch { /* asked again next time */ }
  };
  const isTrusted = (host) => LOCAL_HOSTS.has(host) || trusted.has(host);
  const assertKnownComputer = (path) => {
    const host = hostOfPath(path);
    if (!isTrusted(host)) throw new Error(`The app has no permission to use files on "${host}". Open that folder in the app first.`);
  };
  const isPrivate = (path) => {
    const clean = canonicalPath(path, platform);
    if (isPrivatePath(clean, roots)) return true;
    if (platform !== 'win32' || !SHORT_NAME.test(clean) || [...roots].some((root) => clean.startsWith(`${root}/`) && !SHORT_NAME.test(clean.slice(root.length)))) return false;
    const real = realPath(path);
    return !real || isPrivatePath(canonicalPath(real, platform), roots);
  };

  return {
    /** Computers a project points to that the user has not allowed. A loop, not recursion: the file can nest deeply. */
    unknownComputers: (project) => {
      const found = new Set();
      const queue = [project];
      while (queue.length) {
        const value = queue.pop();
        if (typeof value === 'string') { const host = otherComputer(value, platform); if (host && !isTrusted(host)) found.add(host); }
        else if (value && typeof value === 'object') for (const key of Object.keys(value)) queue.push(value[key]);
      }
      return [...found].sort();
    },
    /** The computer of a folder, in a list, when the user has not allowed it. */
    unknownComputerOf: (folder) => {
      const host = hostOfPath(folder);
      if (NOT_A_COMPUTER.test(host)) throw new Error('This kind of address cannot be opened.');
      return isTrusted(host) ? [] : [host];
    },
    trust,
    /** A folder the user picked or opened: its computer is known, and its files may be read. */
    allowFolder: (folder) => { if (typeof folder === 'string' && folder) { addRoot(folder); trust([hostOfPath(folder)]); } },
    /** For the request filter: true for anything that is not a file. */
    requestAllowed: (url) => {
      if (!/^file:/i.test(url)) return true;
      const file = parseFileUrl(url);
      if (!file || !isTrusted(file.host)) return false;
      return !isPrivate(file.host && file.host !== 'localhost' && !hostOfPath(file.path) ? `//${file.host}${file.path}` : file.path);
    },
    /** For a folder: throws when it is on a computer the user has not allowed. */
    assertKnownComputer,
    assertReadable: (path) => {
      if (typeof path !== 'string' || !path || path.includes('\0')) throw new Error('A file path is required.');
      if (!(platform === 'win32' ? win32 : posix).isAbsolute(path)) throw new Error('A full file path is required.');
      assertKnownComputer(path);
      if (isPrivate(path)) throw new Error('This file may hold keys or sign-in data, so the app does not read it.');
    },
  };
};

module.exports = { createFileAccess, filePathOfUrl, hostOfPath };
