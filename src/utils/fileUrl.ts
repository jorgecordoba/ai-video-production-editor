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
