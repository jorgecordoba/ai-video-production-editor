/**
 * A tool can name a file by the id of the media, or of the clip that shows it. In a project from
 * someone else that media can be any file of this computer, so its address needs the same question
 * as a path in the call (#80).
 */
import type { StudioState } from './toolModules.ts';

export const mediaAddressesIn = (args: unknown, { mediaItems, timelineClips }: Pick<StudioState, 'mediaItems' | 'timelineClips'>): string[] => {
  const texts = new Set<string>();
  const pending = [args]; // from JSON, so it cannot contain itself
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string') texts.add(value.trim().replace(/^(project:|current-media-)/, '')); // as the Media page and the Library name it
    else if (value && typeof value === 'object') for (const child of Object.values(value)) pending.push(child);
  }
  for (const clip of timelineClips) if (texts.has(clip.id)) texts.add(clip.mediaId);
  return mediaItems.filter((item) => texts.has(item.id)).flatMap((item) => [item.url, item.sourceUrl]).filter((url): url is string => Boolean(url));
};
