/**
 * file:// URLs for paths on disk, built the way the server builds them
 * (Node's pathToFileURL), so both sides agree on the same file. encodeURI is not enough: it
 * leaves '#' and '?' alone, so a folder like "Ep #1" was cut at the '#' by new URL().
 */
const encodeSegment = (segment: string) => encodeURIComponent(segment)
  // pathToFileURL leaves these as they are...
  .replace(/%(3B|3D|2C|40|24|26|2B|3A)/gi, (match) => decodeURIComponent(match))
  // ...and encodes ~, which encodeURIComponent leaves.
  .replace(/~/g, '%7E');

/** Absolute path (Windows drive, UNC or POSIX; / or \) → file:// URL. */
export const filePathToUrl = (absolutePath: string): string => {
  const slashed = absolutePath.replace(/\\/g, '/');
  // UNC: //server/share/... → file://server/share/...
  const unc = /^\/\/([^/]+)(\/.*)?$/.exec(slashed);
  if (unc) {
    const rest = (unc[2] || '/').replace(/\/{2,}/g, '/');
    return `file://${unc[1].toLowerCase()}${rest.split('/').map(encodeSegment).join('/')}`;
  }
  const normalized = slashed.replace(/\/{2,}/g, '/');
  const drive = /^([a-zA-Z]:)(\/.*)?$/.exec(normalized);
  if (drive) return `file:///${drive[1]}${(drive[2] || '/').split('/').map(encodeSegment).join('/')}`;
  const posix = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `file://${posix.split('/').map(encodeSegment).join('/')}`;
};

/** The path of a file URL, without its query or fragment: every reader uses this one, so that it opens the file that was checked. */
export const fileUrlToPath = (url: string): string => {
  const { host, pathname } = new URL(url);
  const path = decodeURIComponent(pathname);
  // UNC share: file://server/share/x → //server/share/x
  if (host) return `//${host}${path}`;
  return /^\/[A-Za-z]:/.test(path) ? path.slice(1) : path;
};

/** A project folder without trailing slashes (a "C:/proj/" root broke the take-folder prefix match). */
export const trimFolderPath = (folderPath: string) => {
  const trimmed = folderPath.replace(/[\\/]+$/, '');
  return /^[a-zA-Z]:$/.test(trimmed) || trimmed === '' ? `${trimmed}/` : trimmed;
};

/**
 * A file inside a project folder as a file URL ('' = the folder itself). At a root ("C:/", "/")
 * the folder already ends in a slash: joining another one made "C://x", or "//x", which a file URL
 * reads as a network host.
 */
export const projectFileUrl = (folderPath: string, relativePath: string) => {
  const root = trimFolderPath(folderPath);
  if (!relativePath) return filePathToUrl(root);
  return filePathToUrl(root.endsWith('/') ? `${root}${relativePath}` : `${root}/${relativePath}`);
};

/** An absolute disk path ("C:\\x", "/x", "\\\\server\\x") rather than a URL. */
export const isPlainDiskPath = (value: string) => /^[a-z]:[\\/]/i.test(value) || value.startsWith('\\\\') || (value.startsWith('/') && !value.startsWith('//'));

/** A plain disk path, or the address a project file is played from, as a file URL; other URLs are returned as they are. */
export const asFileUrl = (value: string) => (isPlainDiskPath(value) ? filePathToUrl(value) : fileAddress(value));

/** "file:///c:/x" and "file:///C:/x" are the same file on Windows (review 5, R5-4). */
const withUpperDrive = (url: string) => url.replace(/^file:\/\/\/([a-z])(:|%3A)/i, (_match, drive: string, colon: string) => `file:///${drive.toUpperCase()}${colon}`);

/**
 * The project-relative path of a file inside the project folder, or null. `folderUrl` is the project folder as a file URL
 * without a trailing slash (what the save and load code build). The file may have its file URL or the address it is played from.
 */
export const projectRelativePath = (url: string, folderUrl: string): string | null => {
  if (!folderUrl) return null;
  // A folder at a root ("file:///C:/", "file:///") already ends in a slash. The drive letter's
  // case does not count: a folder opened as "c:\\…" and saved as "C:\\…" is the same folder.
  const folder = withUpperDrive(folderUrl);
  const prefix = folder.endsWith('/') ? folder : `${folder}/`;
  url = withUpperDrive(fileAddress(url));
  // A browser and the server drop these from an address, so ".<tab>." would be a way out of the folder (#268).
  if (!url.startsWith('file:') || /[\t\r\n]/.test(url)) return null;
  // Windows paths (a drive or a UNC share) ignore letter case: "C:/Users/Me/Film" and
  // "C:/users/me/film" are one folder, and its files must not be copied again (review 6, L4).
  const caseInsensitive = /^file:\/\/\/[A-Z](:|%3A)/i.test(prefix) || /^file:\/\/[^/]/.test(prefix);
  const head = url.slice(0, prefix.length);
  if (caseInsensitive ? head.toLowerCase() !== prefix.toLowerCase() : head !== prefix) return null;
  try {
    // Per segment: decodeURI would leave %23 (#) and %3F (?) encoded.
    const relative = url.slice(prefix.length).split(/[?#]/)[0].split('/').map(decodeURIComponent).join('/');
    return relative && !relative.split(/[\\/]/).includes('..') ? relative : null;
  } catch {
    return null;
  }
};

/*
 * A file of a project is its folder and its path in it (#111). What a picture or a player loads is only an address for
 * that: one of the local server, which is another one after each start. The app
 * state holds the address that plays; what is saved, compared or measured goes through `fileAddress` first.
 */
const servedFolders = new Map<string, string>(); // address of the files of a project → its folder, as a file URL
const servedAt = new Map<string, string>(); // folder → the address it has now
const SERVED = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/api\/v1\/projects\/[^/?#]+\/files\//i;

/** From now on the files of this folder are played from `${root}/<projectId>/files/…`. */
export const serveFolder = (folderUrl: string, root: string, projectId: string) => {
  const base = `${root.replace(/\/+$/, '')}/${projectId}/files/`;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(projectId) || SERVED.exec(base)?.[0] !== base) throw new Error('Project files are only played from this computer.');
  servedFolders.set(base, folderUrl);
  servedAt.set(folderUrl, base);
};
export const isAnyFolderServed = () => servedFolders.size > 0;

/**
 * An address of the app's own server, however it is written, also of an earlier start. A file of a project is never
 * downloaded from there: it is read from its folder, or it is not one of an open project. Without a computer in front
 * ("/api/v1/…"), the browser asks this same server (#262).
 */
export const isServedAddress = (text: string) => {
  const url = text.trim(); // as the tools do: it takes away more spaces than a browser
  const isWhole = URL.canParse(url);
  if (!isWhole && !URL.canParse(url, 'http://localhost/')) return false;
  const { protocol, hostname, pathname } = isWhole ? new URL(url) : new URL(url, 'http://localhost/');
  return /^https?:$/.test(protocol) && /^(127\.\d+\.\d+\.\d+|(.+\.)?localhost\.?|0\.0\.0\.0|\[::1?\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]+\])$/i.test(hostname) && /^\/+api\/v1\//i.test(pathname);
};

/** The file URL of a project file, whatever it is played from. Any other address stays as it is. */
export const fileAddress = (url: string): string => {
  const base = SERVED.exec(url)?.[0];
  const folder = base && servedFolders.get(base);
  if (!folder) return url;
  const [, path, rest] = /^([^?#]*)(.*)$/s.exec(url.slice(base.length))!;
  try {
    const names = path.split('/').map(decodeURIComponent);
    if (names.some((name) => name === '' || name === '.' || name === '..' || /[\\/\0]/.test(name))) return url;
    return `${folder.endsWith('/') ? folder : `${folder}/`}${names.map(encodeSegment).join('/')}${rest}`;
  } catch { return url; }
};

/** What to play a file from: its address on the server when its project is served, or else the same one. */
export const playbackAddress = (url: string): string => {
  if (!servedAt.size || !/^file:/i.test(url)) return url;
  const inside = [...servedAt].filter(([folder]) => projectRelativePath(url, folder)).sort(([one], [other]) => other.length - one.length); // the nearest folder first
  for (const [folder, base] of inside) {
    const played = `${base}${projectRelativePath(url, folder)!.split('/').map(encodeSegment).join('/')}${/[?#].*$/s.exec(url)?.[0] ?? ''}`;
    // It must come back letter by letter: the lists of files outside a project compare it (Windows ignores the case of a folder).
    if (fileAddress(played) === url) return played;
  }
  return url;
};

/** Far more than a project has: deeper than this there is only what a crafted file holds, and it stays as it is. */
const DEEPEST = 400;
/** A copy of plain data with every text, names of fields included, passed through `change`. What does not change is not copied. */
export const mapAddresses = <T,>(value: T, change: (text: string) => string, depth = 0): T => {
  if (typeof value === 'string') return change(value) as T;
  if (depth > DEEPEST) return value;
  if (Array.isArray(value)) {
    const next = value.map((entry) => mapAddresses(entry, change, depth + 1));
    return next.some((entry, index) => entry !== value[index]) ? next as T : value;
  }
  const kind = value && typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (kind !== Object.prototype && kind !== null) return value; // a function, a Blob, bytes…
  let changed = false;
  const taken = new Set(Object.keys(value as object));
  const next = Object.entries(value as object).map(([name, entry]) => {
    // Two addresses can be one file: the second record keeps its name, so that none is lost.
    let named = change(name);
    if (named !== name && taken.has(named)) named = name;
    taken.add(named);
    const made: [string, unknown] = [named, mapAddresses(entry, change, depth + 1)];
    changed ||= made[0] !== name || made[1] !== entry;
    return made;
  });
  return changed ? (kind ? Object.fromEntries(next) : Object.assign(Object.create(null), Object.fromEntries(next))) as T : value;
};

/** A file URL written by another program, written as here: the same file has one address. One we cannot read stays as it is. */
export const sameFileUrl = (url: string) => {
  const parts = /^file:\/\/(?:localhost(?=\/))?([^/?#]*)(\/[^?#]*)$/i.exec(url);
  if (!parts) return url;
  try {
    const path = decodeURIComponent(parts[2]);
    return filePathToUrl(parts[1] ? `//${parts[1]}${path}` : path.replace(/^\/(?=[a-z]:)/i, ''));
  } catch { return url; }
};

/** The name and the kind of media of an address, by its extension or, in a data URL, its type. */
export const mediaOfUrl = (url: string): { name: string; kind: 'video' | 'image' | 'audio' | null } => {
  const type = /^data:(video|image|audio)\//i.exec(url)?.[1].toLowerCase();
  if (type || /^data:/i.test(url)) return { name: 'Imported file', kind: (type as 'video' | 'image' | 'audio') ?? null };
  const last = url.split(/[?#]/)[0].split('/').pop() ?? '';
  let name = last;
  try { name = decodeURIComponent(last); } catch { /* as it is */ }
  const kind = /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(name) ? 'video' : /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name) ? 'image' : /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(name) ? 'audio' : null;
  return { name: name || 'Imported file', kind };
};
