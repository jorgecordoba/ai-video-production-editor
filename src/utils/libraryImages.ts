import { isPublicHttpsUrl } from './audioReferences.ts';
import { fileAddress, projectFileUrl } from './fileUrl.ts';
import { isProjectRelativePath } from './filmingReview.ts';
import { staysOutsideProject } from './outsideFiles.ts';
import type { ShotFilmingReference } from './filmingShotReferences.ts';

/**
 * Images offered by the "Library" pickers next to an image slot (start/end frame, references):
 * one list of `{ url, label, group }`, de-duplicated by URL, grouped in the order given.
 */
export type LibraryImage = { url: string; label: string; group: string };

/** The fields of hooks/useLibraryAssets' LibraryAsset this file needs. */
export type LibraryAssetLike = {
  name: string;
  kind: string;
  url?: string | null;
  projectName: string;
  origin: 'current' | 'recent';
  projectPath?: string | null;
  detail?: string;
};

/** A path for comparison: forward slashes, no trailing slash, drive letters lower-cased. */
const comparablePath = (path: string): string => {
  let clean = path.replace(/\\/g, '/').replace(/\/+$/, '');
  if (/^\/[A-Za-z]:\//.test(clean)) clean = clean.slice(1);
  return /^[A-Za-z]:\//.test(clean) ? clean.toLowerCase() : clean;
};

/**
 * Whether a Library image may be offered (and later read and sent to a provider). Project files
 * come from project.json, which a shared or copied project folder controls, so:
 * - raster `data:image/(png|jpeg|webp|gif|avif)` and `blob:` are fine (no SVG);
 * - `file:` only as a local path (no host/UNC, no `..`); for a recent project only inside its own
 *   folder (the open project's imports may be linked in place anywhere);
 * - `https:` only for the current project (results not collected into the folder yet);
 * - anything else is left out.
 */
export const isOfferableLibraryUrl = (url: string, origin: 'current' | 'recent', projectPath?: string | null): boolean => {
  if (/^data:image\/(png|jpe?g|webp|gif|avif)[;,]/i.test(url) || url.startsWith('blob:')) return true;
  if (url.startsWith('data:')) return false; // SVG and anything else
  let parsed: URL;
  try { parsed = new URL(fileAddress(url)); } catch { return false; }
  if (parsed.protocol === 'https:') return origin === 'current';
  if (parsed.protocol !== 'file:' || (parsed.hostname !== '' && parsed.hostname !== 'localhost')) return false;
  let path: string;
  try { path = decodeURIComponent(parsed.pathname); } catch { return false; }
  if (/^[\\/]{2}/.test(path) || /^\/[\\/]/.test(path)) return false;
  if (path.replace(/\\/g, '/').split('/').some((segment) => segment === '..')) return false;
  // The open project's own media may be linked in place anywhere on this computer (imports).
  if (origin === 'current') return true;
  if (!projectPath) return false;
  const root = comparablePath(projectPath);
  const target = comparablePath(path);
  return root.length > 0 && target.startsWith(`${root}/`);
};

/** A file of a project opened from a network share (\\\\server\\share\\project): that folder only. */
const isInSharedProjectFolder = (url: string, projectPath?: string | null): boolean => {
  url = fileAddress(url);
  if (!projectPath || !/^file:/i.test(url) || /%2f|%5c/i.test(url)) return false;
  try {
    const root = new URL(projectFileUrl(projectPath, ''));
    // URL resolves any ".." before the comparison.
    return root.hostname !== '' && new URL(url).href.toLowerCase().startsWith(`${root.href.replace(/\/+$/, '').toLowerCase()}/`);
  } catch { return false; }
};

/**
 * May a shot's reference image be read and sent (#71)? The open project's Library rule, and https only
 * on a public host. Any other address (http, network paths, a scheme hidden behind a space) is refused, and so is a
 * file that the user left outside the project.
 */
export const isSendableReferenceImageUrl = (url: string, projectPath?: string | null): boolean =>
  typeof url === 'string' && !staysOutsideProject(url) && (isPublicHttpsUrl(url) || (/^(data|blob|file):/i.test(fileAddress(url)) && isOfferableLibraryUrl(url, 'current', projectPath)) || isInSharedProjectFolder(url, projectPath));

/** The same for a clip that a take follows. */
export const isSendableVideoUrl = (url: string, projectPath?: string | null): boolean =>
  typeof url === 'string' && (/^data:/i.test(url) ? /^data:video\/[\w.+-]+(;[\w.+-]+=[\w.+-]+)*;base64,/i.test(url) : isSendableReferenceImageUrl(url, projectPath));

/**
 * A shot's edited reference list read from a project file (#71). Saving copies every reference into the
 * project folder, so one that points anywhere else (another file on this computer, a local network
 * address) comes back unticked: it is not sent unless the user ticks it. Broken entries are dropped.
 */
export const filmingReferencesFromSave = (list: unknown, resolve: (path: string) => string | null | undefined, folder?: string | null): ShotFilmingReference[] | undefined => {
  if (!Array.isArray(list)) return undefined;
  return list.flatMap((entry): ShotFilmingReference[] => {
    if (!entry || typeof entry !== 'object') return [];
    const { path, url, ...ref } = entry as Record<string, unknown>;
    const saved = typeof path === 'string' && path ? resolve(path) : null;
    const address = saved || (typeof url === 'string' ? url : '');
    const own = (Boolean(saved) && isProjectRelativePath(path as string))
      || isPublicHttpsUrl(address) || (/^(data|blob|file):/i.test(address) && isOfferableLibraryUrl(address, 'recent', folder));
    return [{
      ...(ref as Omit<ShotFilmingReference, 'url'>),
      label: typeof ref.label === 'string' ? ref.label : 'Reference',
      url: address,
      ...(address && !own ? { enabled: false } : {}),
    }];
  });
};

/** The same rules for an audio file (#58): an inline audio clip instead of an inline image. */
export const isOfferableLibraryAudioUrl = (url: string, origin: 'current' | 'recent', projectPath?: string | null): boolean =>
  /^data:audio\/[\w.+-]+(;[\w.+-]+=[\w.+-]+)*;base64,/i.test(url) || (!url.startsWith('data:') && isOfferableLibraryUrl(url, origin, projectPath));

/** Images and Concept references of the Library (isOfferableLibraryUrl), the current project first, then recent ones by project. */
export const libraryImagesFromAssets = (assets: readonly LibraryAssetLike[]): LibraryImage[] => {
  const seen = new Set<string>();
  const list: LibraryImage[] = [];
  const ordered = [...assets.filter((asset) => asset.origin === 'current'), ...assets.filter((asset) => asset.origin !== 'current')];
  for (const asset of ordered) {
    if (!asset.url || (asset.kind !== 'image' && asset.kind !== 'reference') || seen.has(asset.url)) continue;
    if (!isOfferableLibraryUrl(asset.url, asset.origin, asset.projectPath)) continue;
    seen.add(asset.url);
    const group = asset.origin === 'current' ? `This project${asset.projectName ? ` · ${asset.projectName}` : ''}` : `Recent · ${asset.projectName || 'Untitled project'}`;
    list.push({ url: asset.url, label: asset.detail && asset.kind === 'reference' ? `${asset.name} · ${asset.detail}` : asset.name, group });
  }
  return list;
};

/** Images whose label or group contains every word of `query` (case-insensitive). */
export const filterLibraryImages = (images: readonly LibraryImage[], query: string): LibraryImage[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...images];
  return images.filter((image) => {
    const text = `${image.label} ${image.group}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
};

/** The groups in first-seen order, each with its images. */
export const groupLibraryImages = (images: readonly LibraryImage[]): { group: string; images: LibraryImage[] }[] => {
  const groups = new Map<string, LibraryImage[]>();
  for (const image of images) {
    const list = groups.get(image.group);
    if (list) list.push(image);
    else groups.set(image.group, [image]);
  }
  return [...groups.entries()].map(([group, list]) => ({ group, images: list }));
};

/**
 * Adds images to a reference list: an image already in it (same URL) is skipped, and nothing is
 * added past `cap`. Returns the same array when nothing changed.
 */
export const addReferenceImages = <T extends { url: string }>(list: readonly T[], added: readonly T[], cap: number): readonly T[] => {
  const next = [...list];
  for (const item of added) {
    if (next.length >= cap) break;
    if (!item.url || next.some((entry) => entry.url === item.url)) continue;
    next.push(item);
  }
  return next.length === list.length ? list : next;
};

/** A name for a prompt or a state dump: no control/BiDi characters, one line, at most `max` characters. */
export const safeReferenceName = (name: string, max = 60): string => {
  const clean = name.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/** A URL for an automation state dump: local data/blob URLs are not dumped (they can be megabytes). */
export const urlForState = (url: string): string => (/^(data|blob):/i.test(url) ? 'local file' : url);

/** Larger uploads are refused: they are read into memory and sent base64 to the provider. */
export const MAX_REFERENCE_UPLOAD_BYTES = 20 * 1024 * 1024;

/** Why a picked file cannot be a reference image or a frame, or ''. */
export const imageUploadProblem = (file: { name: string; type: string; size: number }): string => {
  if (!file.type.startsWith('image/')) return `${file.name} is not an image`;
  if (file.type.startsWith('image/svg')) return `${file.name} is an SVG: use a PNG, JPEG or WebP image`;
  return file.size > MAX_REFERENCE_UPLOAD_BYTES ? `${file.name} is over 20 MB` : '';
};

/** A media address set by an agent: the rule of the shots' references, or an error it can read. Empty clears it. */
export const agentMediaUrl = (value: unknown, projectPath?: string | null, kind: 'image' | 'video' | 'audio' = 'image'): string | null => {
  const url = typeof value === 'string' ? value.trim() : '';
  if (!url) return null;
  const allowed = kind !== 'image' && /^data:/i.test(url) ? new RegExp(`^data:${kind}/[\\w.+-]+[;,]`, 'i').test(url) : isSendableReferenceImageUrl(url, projectPath);
  if (!allowed) throw new Error(`This ${kind} address is not allowed: use a public https address, ${kind === 'video' ? 'a' : 'an'} ${kind} data URL or a file on this computer.`);
  return url;
};
