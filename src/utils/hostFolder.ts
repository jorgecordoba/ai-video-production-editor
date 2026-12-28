/**
 * The projects as the computer around a container sees them (#122): `/projects/My film` in it is `D:\Films\My film` there.
 * `here` is the folder of the projects in the server, and `there` the same one outside (`STUDIO_HOST_PROJECTS_ROOT`).
 */
import { isPlainDiskPath } from './fileUrl.ts';

export type HostFolder = { here: string; there: string };

/** Throws with the reason when `there` cannot be a folder. */
export const hostFolderOf = (here: string, there: string): HostFolder => {
  // eslint-disable-next-line no-control-regex
  if (!isPlainDiskPath(there) || there.length > 1000 || there.split(/[\\/]/).includes('..') || /[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(there)) throw new Error('STUDIO_HOST_PROJECTS_ROOT must be a full path, such as D:\\Films or /home/ann/Films.');
  return { here: here.replace(/\/+$/, ''), there: there.replace(/[\\/]+$/, '') };
};

const isOnWindows = ({ there }: HostFolder) => /^([a-z]:|\\\\)/i.test(there); // the root of the others is ""
/** Out of the folder again: "\\" counts too, as Windows reads it. */
const climbs = (path: string) => path.split(/[\\/]/).includes('..');

/** A path of the server as it is outside, or null when it is not below that folder. */
export const onHost = (host: HostFolder | null | undefined, path: string | null | undefined): string | null => {
  if (!host || !path || !(path === host.here || path.startsWith(`${host.here}/`))) return null;
  const rest = path.slice(host.here.length);
  if (climbs(rest)) return null;
  if (!isOnWindows(host)) return `${host.there}${rest}` || '/';
  return `${host.there}${rest.replaceAll('/', '\\') || (host.there.length === 2 ? '\\' : '')}`; // "D:" alone is not a folder
};

/** The other way: a path of the computer around the container as the server has it, or null when it is not in the folder of the projects. */
export const fromHost = (host: HostFolder, path: string): string | null => {
  const isWindows = isOnWindows(host);
  const plain = (text: string) => (isWindows ? text.replaceAll('\\', '/').toLowerCase() : text);
  const [there, wanted] = [plain(host.there), plain(path)];
  if (wanted !== there && !wanted.startsWith(`${there}/`)) return null;
  const rest = path.slice(host.there.length).replace(isWindows ? /[\\/]+$/ : /\/+$/, '');
  if (climbs(rest)) return null;
  return `${host.here}${isWindows ? rest.replaceAll('\\', '/') : rest}`;
};
