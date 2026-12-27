/**
 * file:// URLs for paths on disk, built the way Electron's main process builds them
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

/** A plain disk path as a file URL; URLs are returned as they are. */
export const asFileUrl = (value: string) => (isPlainDiskPath(value) ? filePathToUrl(value) : value);

/** A file URL written by another program, written as here: the same file has one address. One we cannot read stays as it is. */
export const sameFileUrl = (url: string) => {
  const parts = /^file:\/\/(?:localhost(?=\/))?([^/?#]*)(\/[^?#]*)$/i.exec(url);
  if (!parts) return url;
  try {
    const path = decodeURIComponent(parts[2]);
    return filePathToUrl(parts[1] ? `//${parts[1]}${path}` : path.replace(/^\/(?=[a-z]:)/i, ''));
  } catch { return url; }
};
