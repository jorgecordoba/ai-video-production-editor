import type { AngleMetadata } from '../types';
import { fileAddress } from './fileUrl.ts';

/** Most views sent per character (#66). */
export const MAX_VIEWS_PER_CHARACTER = 6;

/**
 * Only image URLs the app itself writes for project media (#66, defence in depth: a project file
 * can say anything): a local file without a host or "..", a blob, a raster data image, or https.
 */
export const isSendableViewUrl = (url: string): boolean => {
  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(url)) return true;
  if (url.startsWith('blob:')) return true;
  if (/^https:\/\//i.test(url)) return true;
  const file = fileAddress(url);
  if (/^file:\/\/\//i.test(file)) {
    let path = file.slice('file://'.length);
    try { path = decodeURIComponent(path); } catch { return false; }
    return !path.split(/[\\/]/).includes('..') && !path.includes('\0');
  }
  return false;
};

/** A name or label as prompt text: one line, no invisible characters, no ";" (it separates entries), capped. */
export const viewText = (value: unknown, max: number) =>
  (typeof value === 'string' ? value : '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/;/g, ',').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * A character's views from Concept (#66), each with a readable label ("side", "back", "view 2").
 * Only `multiAngleUrls` is used: it is the copy saved in the project and resolved on load (the
 * metadata URL is often a provider's temporary link, or anything a project file says). Labels come
 * from the metadata only while both lists line up (the loader drops missing paths). The main image,
 * empty or unsafe entries are left out; one entry per URL, at most MAX_VIEWS_PER_CHARACTER.
 */
export const characterAngleViews = (
  reference: { imageUrl?: string | null; multiAngleUrls?: string[]; multiAngleMeta?: AngleMetadata[]; multiAngleStale?: boolean },
  /** The caller's stricter rule (Project Hub: inside the saved project's folder, see isOfferableLibraryUrl). */
  allowUrl: (url: string) => boolean = isSendableViewUrl,
): Array<{ url: string; label: string }> => {
  // Views made before a newer main image show an older look: not sent with it.
  if (reference.multiAngleStale) return [];
  const urls = Array.isArray(reference.multiAngleUrls) ? reference.multiAngleUrls : [];
  const meta = Array.isArray(reference.multiAngleMeta) ? reference.multiAngleMeta : [];
  const aligned = meta.length === urls.length;
  const seen = new Set<string>();
  const views: Array<{ url: string; label: string }> = [];
  urls.forEach((url, index) => {
    if (views.length >= MAX_VIEWS_PER_CHARACTER) return;
    if (typeof url !== 'string' || !url || url === reference.imageUrl || seen.has(url) || !isSendableViewUrl(url) || !allowUrl(url)) return;
    seen.add(url);
    const label = (aligned ? viewText(meta[index]?.label, 40) : '') || `view ${index + 1}`;
    views.push({ url, label: label.toLowerCase() });
  });
  return views;
};
