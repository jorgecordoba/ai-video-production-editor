/**
 * What a project file may make the app read (#20). project.json can come from someone else, and its
 * addresses are loaded as soon as it opens:
 * - other computers (a network share, an address on the local network): Windows sends the user's sign-in
 *   to a share, so the user is asked once per computer before the project is returned;
 * - private files on this computer (keys, browser and agent sign-ins): never read by address.
 * Every file the page shows (media.ts) or a service opens goes through it.
 */
const nodeFs = require('fs');
const { posix, win32 } = require('path');
const { promisify } = require('util');

/** Where a path leads. Some Windows drives (RAM disks, mounted images) refuse the system's own answer: then link by link. */
const realPathOf = (path, fs = nodeFs) => fs.promises.realpath(path).catch((error) => {
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw error;
  return promisify(fs.realpath)(path);
});

const LOCAL_HOSTS = new Set(['', 'localhost']);
const isLoopback = (host) => host === 'localhost' || host.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(host) || ['[::1]', '[::]', '0.0.0.0'].includes(host);
/** A name such as 10.a.com is of the internet. */
const isPrivateHost = (host) => (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && /^(10|0|22[4-9]|2[345]\d)\.|^192\.168\.|^198\.1[89]\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host))
  || (host.startsWith('[') && !/^\[[23][0-9a-f]{3}:/.test(host)) || (!host.startsWith('[') && !host.includes('.')) || /\.(local|localdomain|internal|intranet|private|lan|home|corp|arpa)$/.test(host);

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

/**
 * The text of a link, as an address. Windows keeps some as "\??\GLOBALROOT\Device\Mup\server\share", which would read as
 * a folder of this disk, and leads to another computer (#264). The other names are too the first ones of Windows' own objects.
 */
const linkTarget = (text) => String(text).replace(/^[\\/]\?\?(?:[\\/]|$)/, '\\\\?\\').replace(/^[\\/](?=(?:global\?\?|device|dosdevices|sessions|basenamedobjects|silos?|systemroot|arcname)(?:[\\/]|$))/i, '\\\\?\\GLOBALROOT\\');
/**
 * Where a link in `folder` says it leads, without following it. What starts with two bars is read here by its names: Node
 * takes "\\server" without a share, or with one bar more, for a folder of this disk, and Windows goes to that computer (#258).
 */
const resolveLink = (folder, text, platform = process.platform) => {
  if (platform !== 'win32') return posix.resolve(folder, text);
  const target = linkTarget(text);
  if (!/^[\\/]{2}/.test(target)) return win32.resolve(folder, target);
  let names = target.split(/[\\/]+/).filter(Boolean);
  if (/^[?.]$/.test(names[0])) {
    // Windows can take ".." up to the bars: \\.\C:\..\UNC\server\share is on that computer.
    const kind = names.some((name, at) => at && /^\.[. ]*$/.test(name)) ? '' : names[1] ?? '';
    const rest = names.slice(2).join('\\');
    if (/^[a-z]:$/i.test(kind)) return win32.resolve(`${kind}\\${rest}`);
    if (/^Volume\{[0-9a-f-]+\}$/i.test(kind)) return `\\\\?\\${kind}\\${rest}`; // a disk of this computer
    names = /^UNC$/i.test(kind) ? names.slice(2) : [];
  }
  if (!names.length || /^[?.]$/.test(names[0])) return '\\\\.\\'; // a device, which is refused
  // The first two names are the computer and its share: ".." does not go above them.
  return names.length === 1 ? `\\\\${names[0]}` : win32.resolve(`\\\\${names.join('\\')}`);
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

/** One spelling per computer: [::ffff:c0a8:114] is 192.168.1.20. */
const hostNameOf = (address) => new URL(address).hostname.toLowerCase().replace(/\.+$/, '')
  .replace(/^\[::ffff:([\da-f]+):([\da-f]+)\]$/, (_match, high, low) => [parseInt(high, 16) >> 8, parseInt(high, 16) & 255, parseInt(low, 16) >> 8, parseInt(low, 16) & 255].join('.'));
/** http(s) on this computer or its network: what the local AI bridge may reach. */
const isLocalWebUrl = (address) => {
  try { return /^https?:$/.test(new URL(address).protocol) && (isLoopback(hostNameOf(address)) || Boolean(networkHost(address))); } catch { return false; }
};

/** The computer of a web address when it is on the local network, or ''. A public name that leads there is not seen. */
const networkHost = (address) => {
  try {
    if (!/^(https?|wss?):$/.test(new URL(address).protocol)) return '';
    const name = hostNameOf(address);
    return !isLoopback(name) && isPrivateHost(name) ? name : '';
  } catch { return ''; }
};

/** Another computer this text points to, or ''. Only text that is an address from its first character. */
const otherComputer = (text, platform) => {
  // Browsers drop control characters and spaces before an address, and tabs and line breaks inside it.
  const start = text.replace(/^[\0-\x20]+/, '');
  if (/^data:/i.test(start)) return '';
  const address = start.replace(/[\t\r\n]/g, '');
  let host = '';
  if (/^(https?|wss?):/i.test(address)) return networkHost(address);
  if (platform !== 'win32') return '';
  // An address the parser refuses may still be opened as a path, so its computer is read from the text.
  if (/^file:/i.test(address)) host = (parseFileUrl(address) || { host: hostOfPath(`//${decode(address.slice(5)).replace(/^[\\/]+/, '')}`) }).host;
  else if (/^[\\/]{2}[^\\/]+[\\/]+[^\\/]/.test(address) || /^[\\/]{2}[?.][\\/]/.test(address)) host = hostOfPath(address);
  // Not a computer name ("// TODO: fix the light", "\\;LanmanRedirector"): nothing to ask, and it is refused when read.
  return LOCAL_HOSTS.has(host) || !/^(\[[\da-f:.]+\]|[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,254})$/u.test(host) ? '' : host;
};

const NOT_A_COMPUTER = /^[.;?]/; // a device (\\.\pipe) or a redirector that hides the computer (\\;LanmanRedirector\server)

const PRIVATE_FOLDERS = /\/(\.(ssh|aws|gnupg|kube|docker|azure|config|claude|codex|gemini|antigravity|mozilla|thunderbird|password-store|ai-video-production-editor|local|gcloud|cargo|m2|gradle|nuget|npm|cursor|vscode|terraform\.d|huggingface|kaggle|composer)|library\/(preferences|cookies|safari|accounts|mail|messages|containers|group containers)|keychains|keyrings|appdata|application data|local settings|application support|launchagents|launchdaemons|(windows)?powershell)\//i;
const SYSTEM_FOLDERS = /^\/(private\/)?(proc|sys|dev|etc)\//;
const PRIVATE_NAMES = /^\.|\.(pem|key|ppk|p12|pfx|kdbx|keystore|jks|gpg|asc|env|sqlite3?|db|ldb|log|rdp|ovpn|pst|ost|binarycookies)$|^(login data|cookies|web data)(-journal|-wal|-shm)?$|^(ntuser\.dat.*|studio-connect\.json|known-computers\.json|allowed-programs\.json|output-folders\.json|provider-keys\.json.*)$/i;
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

/** Only `opened` counts as the user's choice: the app may read its own folders and the temporary one, but nobody picked what is in them. */
const isBelow = (path, folders) => [...folders].some((folder) => path.startsWith(`${folder}/`));

/** `roots`: canonical folders the user opened or picked, and the app's own. Only what is below one is judged. */
const isPrivatePath = (path, roots) => {
  let root = '';
  for (const folder of roots) if (folder.length > root.length && path.startsWith(`${folder}/`)) root = folder;
  const below = path.slice(root.length);
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (PRIVATE_NAMES.test(fold(name)) || PRIVATE_FOLDERS.test(fold(below)) || (!root && SYSTEM_FOLDERS.test(path))) return true;
  // No extension (id_rsa, hosts, Cookies): only media in a folder the user works in.
  return !name.includes('.') && (!root || PRIVATE_FOLDERS.test(fold(path)));
};

/** Windows opens "a.mp4::$DATA", "a.mp4." and "a.mp4 " as a.mp4, but cannot tell where they lead. */
const isOddWindowsName = (path) => /:|[^\\/. ][. ]+([\\/]|$)/.test(path.replace(/^[\\/]{2}[?.][\\/]/, '').replace(/^[\\/]?[a-z]:/i, ''));
/** Who has the project open, in its folder. */
const LOCK_FILE = '.aivp-lock.json';
/** Files with these names are the app's own: that one, the note that stops an export, and a render in progress. */
const OWN_FILE = /^\.(cancel-[^/]*|tmp-base-[^/]*|aivp-lock\.json)$/;
const WEB = 'web:';

/** `openRoots`: folders the app reads by itself. `ownFolders`: the ones of them that hold only what the app made. */
const createFileAccess = ({ storePath, openRoots = [], ownFolders = [], fs = nodeFs, platform = process.platform }) => {
  const nativePath = platform === 'win32' ? win32 : posix;
  const trusted = new Set();
  const roots = new Set();
  const opened = new Set();
  /** The same as they are written on disk. A Mac disk can hold both "Project" and "project" (#85). */
  const openedAsWritten = new Set();
  try { for (const host of JSON.parse(fs.readFileSync(storePath, 'utf8'))) if (typeof host === 'string' && !NOT_A_COMPUTER.test(host)) trusted.add(host); } catch { /* none yet */ }

  const realPath = (path) => {
    try { return fs.realpathSync.native(path); } catch { /* missing, or a drive that cannot tell */ }
    try { return fs.realpathSync(path); } catch { return ''; }
  };
  /** On macOS and Linux "\" is a letter of a name: read as "/", like canonicalPath does, it would be another folder. */
  const hasOddLetter = (path) => platform !== 'win32' && path.includes('\\');
  const addRoot = (folder, isOpened, real = realPath(folder)) => {
    for (const path of [folder, real]) {
      const root = path ? canonicalPath(path, platform) : '/';
      if (root === '/' || hasOddLetter(path)) continue;
      roots.add(root);
      if (isOpened) { opened.add(root); openedAsWritten.add(canonicalPath(path, 'linux')); }
    }
  };
  for (const folder of openRoots) addRoot(folder, false);
  for (const folder of ownFolders) addRoot(folder, true);

  /** `web`: only for web requests. A yes to a ComfyUI server does not open the shared folders of that computer. */
  const trust = (hosts, { web = false } = {}) => {
    const added = hosts.filter((host) => host && !NOT_A_COMPUTER.test(host) && !LOCAL_HOSTS.has(host)).map((host) => (web ? WEB + host : host)).filter((entry) => !trusted.has(entry));
    if (!added.length) return;
    added.forEach((entry) => trusted.add(entry));
    try { fs.writeFileSync(storePath, JSON.stringify([...trusted], null, 2)); } catch { /* asked again next time */ }
  };
  const isTrusted = (host) => LOCAL_HOSTS.has(host) || trusted.has(host);
  const isTrustedForWeb = (host) => isTrusted(host) || trusted.has(WEB + host);
  /**
   * Windows contacts a computer by following a link to it. So each folder of the path is looked at first, from the top
   * and without following it. The computer of the first link to one that the user has not allowed, or ''.
   */
  const unknownOnTheWay = (path) => {
    if (platform !== 'win32' || typeof path !== 'string' || !nativePath.isAbsolute(path)) return '';
    const seen = new Set();
    for (let left = nativePath.resolve(path); left && !seen.has(left);) {
      if (seen.size > 40) return '.'; // links that make the path longer each time
      seen.add(left);
      const names = left.slice(nativePath.parse(left).root.length).split('\\').filter(Boolean);
      let at = nativePath.parse(left).root;
      left = '';
      for (const [index, name] of names.entries()) {
        at = nativePath.join(at, name);
        let target;
        try { target = fs.readlinkSync(at); } catch { continue; } // not a link, or not there
        if (/^\\\\\?\\Volume\{[0-9a-f-]+\}\\?$/i.test(linkTarget(target))) continue; // a disk of this computer, mounted in a folder
        const next = resolveLink(nativePath.dirname(at), target, platform);
        const host = hostOfPath(next);
        if (!isTrusted(host)) return host;
        left = nativePath.join(next, ...names.slice(index + 1));
        break;
      }
    }
    return '';
  };
  const unknownHostOf = (path) => { const host = hostOfPath(path); return isTrusted(host) ? unknownOnTheWay(path) : host; };
  const assertKnownComputer = (path) => {
    const host = unknownHostOf(path);
    if (host) throw new Error(`The app has no permission to use files on "${host}". Open that folder in the app first.`);
  };
  /** Where a link leads. A project copied from someone else can hold one named clip.mp4 that opens a key. */
  const leadsToPrivate = (path, real) => {
    const clean = canonicalPath(real, platform);
    return clean !== canonicalPath(path, platform) && isPrivatePath(clean, roots);
  };
  const isPrivate = (path) => {
    if (platform === 'win32' && isOddWindowsName(path)) return true;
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
        if (typeof value === 'string') { const host = otherComputer(value, platform); if (host && !(networkHost(value) === host ? isTrustedForWeb(host) : isTrusted(host))) found.add(host); }
        else if (value && typeof value === 'object') for (const key of Object.keys(value)) queue.push(value[key]);
      }
      return [...found].sort();
    },
    /** The computer of a folder, in a list, when the user has not allowed it. */
    unknownComputerOf: (folder) => {
      const host = unknownHostOf(folder);
      if (NOT_A_COMPUTER.test(host)) throw new Error('This kind of address cannot be opened.');
      return host ? [host] : [];
    },
    trust,
    /** A folder the user picked or opened: its computer is known, and its files may be read. `real`: where it led when it was checked, as its links can have changed since (#272). */
    allowFolder: (folder, real) => {
      if (typeof folder !== 'string' || !folder) return;
      trust([hostOfPath(folder)]);
      addRoot(folder, true, typeof real === 'string' && real ? real : undefined);
    },
    /** A folder the user picked only as a place (where a new project goes): its computer is known, and nothing in it is opened to agents (#257). */
    knowFolder: (folder) => {
      if (typeof folder !== 'string' || !folder) return;
      trust([hostOfPath(folder)]);
    },
    /** The computer that a link on this path leads to, when the user has not allowed it, or ''. No link is followed. */
    unknownLinkOf: unknownOnTheWay,
    /** A file of a folder the user opened or picked, also after following its links (#80). */
    isOpened: (path, { isFolder = false } = {}) => {
      const isInside = (name) => !hasOddLetter(name) && isBelow(`${canonicalPath(name, platform)}${isFolder ? '/' : ''}`, opened);
      if (!isInside(path)) return false; // before the disk, or another computer, is touched
      const real = realPath(path);
      if (platform === 'darwin' && !isBelow(`${canonicalPath(real || path, 'linux')}${isFolder ? '/' : ''}`, openedAsWritten)) return false;
      return !real || isInside(real);
    },
    /** The computer of a web request when it is on the local network and the user has not allowed it, or ''. */
    unknownNetworkHost: (url) => { const host = networkHost(url); return isTrustedForWeb(host) ? '' : host; },
    /** For a folder: throws when it is on a computer the user has not allowed. */
    assertKnownComputer,
    assertReadable: (path) => {
      if (typeof path !== 'string' || !path || path.includes('\0')) throw new Error('A file path is required.');
      if (!nativePath.isAbsolute(path)) throw new Error('A full file path is required.');
      assertKnownComputer(path);
      const judged = (file) => (nativePath.basename(file) === LOCK_FILE ? nativePath.join(nativePath.dirname(file), 'lock.json') : file);
      const real = realPath(path);
      if (isPrivate(judged(path)) || (real && leadsToPrivate(judged(path), judged(real)))) throw new Error('This file may hold keys or sign-in data, so the app does not read it.');
    },
    /** Before a write or a delete: never in a private folder, by its own path or through a linked folder. */
    assertWritable: (path) => {
      if (typeof path !== 'string' || !nativePath.isAbsolute(path) || path.includes('\0')) throw new Error('A full file path is required.');
      assertKnownComputer(path);
      let folder = nativePath.dirname(path);
      let real = realPath(folder);
      while (!real && nativePath.dirname(folder) !== folder) { folder = nativePath.dirname(folder); real = realPath(folder); }
      const own = OWN_FILE.test(nativePath.basename(path));
      const targets = [path, ...(real ? [nativePath.join(real, nativePath.relative(folder, path))] : [])].map((target) => (own ? nativePath.join(nativePath.dirname(target), 'own.tmp') : target));
      if (targets.some((target) => isPrivatePath(canonicalPath(target, platform), roots) || (platform === 'win32' && isOddWindowsName(target)))) throw new Error('This is a private folder or file, or a link to one, so the app does not write there.');
    },
  };
};

module.exports = { createFileAccess, linkTarget, resolveLink, fold, realPathOf, decode, parseFileUrl, filePathOfUrl, hostOfPath, isLocalWebUrl, isLoopback, hostNameOf };
