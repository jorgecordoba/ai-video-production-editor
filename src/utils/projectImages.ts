import type { AngleMetadata, CharacterAgeVariant, ExtraAsset, ReferenceItem, ShotPrompt, StoryBible } from '../types';

/** What the file of an image is named after. */
export type ProjectImagePlace = { folder: string; type: string; name: string; id: string; version: number };
/** The new address of an image; null drops it. */
type MapUrl = (url: string, place: ProjectImagePlace) => string | null;

const list = <T,>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []).filter((item) => Boolean(item) && typeof item === 'object');
const isRecord = (value: unknown) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const mapOne = (value: unknown, map: MapUrl, place: ProjectImagePlace) => (typeof value === 'string' && value ? map(value, place) ?? undefined : undefined);

/** Main image and versions of an asset or age variant. A dropped image leaves the last one that is left shown. */
const mapVersions = <T extends Pick<ExtraAsset, 'imageVersions' | 'selectedVersionIndex'> & { imageUrl?: string | null }>(item: T, map: MapUrl, place: ProjectImagePlace): T => {
  const saved = Array.isArray(item.imageVersions) ? item.imageVersions : undefined;
  const versions = saved?.map((url, index) => mapOne(url, map, { ...place, version: index + 1 })).filter((url): url is string => Boolean(url));
  const imageUrl = mapOne(item.imageUrl, map, { ...place, version: Math.max(1, saved?.length ?? 1) }) ?? (item.imageUrl ? versions?.at(-1) : undefined);
  const next = { ...item };
  if (item.imageUrl !== undefined) next.imageUrl = imageUrl;
  if (item.imageVersions !== undefined) next.imageVersions = versions;
  const dropped = saved && versions && (versions.length !== saved.length || (item.imageUrl && !mapOne(item.imageUrl, map, place)));
  if (dropped && item.selectedVersionIndex !== undefined) {
    const shown = versions.indexOf(imageUrl ?? '');
    next.selectedVersionIndex = shown >= 0 ? shown : undefined;
  }
  return next;
};

/**
 * The images a character, place or prop keeps besides its main image, angles and outfits (which
 * have their own fields in project.json). Saving, opening and the cloud copy all use this list, so
 * a new image field is added here once (#77).
 */
export const mapReferenceImages = <T extends Partial<Omit<ReferenceItem, 'outfits'>>>(reference: T, map: MapUrl): T => {
  const place = (type: string, version = 1, id = reference.id || ''): ProjectImagePlace => ({
    folder: `media/images/references/${type}`, type: `reference_${type}`, name: reference.name || 'reference', id, version,
  });
  const next: T = { ...reference };
  const set = <K extends keyof ReferenceItem>(key: K, build: (value: NonNullable<ReferenceItem[K]>) => ReferenceItem[K]) => {
    const value = (reference as Partial<ReferenceItem>)[key];
    if (value !== undefined && value !== null) (next as Partial<ReferenceItem>)[key] = build(value as NonNullable<ReferenceItem[K]>);
  };
  const items = (type: string) => (value: Array<{ id: string; label: string; url: string }>) =>
    list(value).map((item, index) => ({ ...item, url: mapOne(item.url, map, place(type, index + 1, item.id)) ?? '' }));

  set('characterSheetVersions', (value) => (Array.isArray(value) ? value : [])
    .map((url, index) => mapOne(url, map, place('sheet', index + 1))).filter((url): url is string => Boolean(url)));
  // A sheet in use that is dropped gives way to the last one left; none in use stays none.
  set('characterSheetUrl', (value) => mapOne(value, map, place('sheet')) ?? (value ? next.characterSheetVersions?.at(-1) : undefined));
  set('multiAngleMeta', (value) => mapAngleMeta(value, map, reference));
  set('scaleReferenceUrl', (value) => mapOne(value, map, place('scale')));
  set('expressionSet', items('expression'));
  set('materialSwatches', items('swatch'));
  set('turnaroundUrls', (value) => (!isRecord(value) ? undefined : {
    ...value,
    ...Object.fromEntries((['front', 'side', 'back'] as const).filter((view) => value[view]).map((view, index) => [view, mapOne(value[view], map, place('turnaround', index + 1))])),
  }));
  set('ageVariants', (value) => list(value).map((variant): CharacterAgeVariant => mapVersions(variant, map, place('age', 1, variant.id))));
  set('creature', (value) => {
    if (!isRecord(value)) return undefined;
    const creature = { ...value };
    (['clayUrl', 'claySheetUrl', 'faceUrl', 'finalUrl'] as const).forEach((key) => {
      if (value[key]) creature[key] = mapOne(value[key], map, place(`creature_${key.replace('Url', '').toLowerCase()}`));
    });
    if (value.materials) {
      creature.materials = list(value.materials).map((item, index) => (item.url ? { ...item, url: mapOne(item.url, map, place('creature_material', index + 1, item.id)) } : item));
    }
    return creature;
  });
  return next;
};

/** Marketing assets and style references (#77). */
export const mapStoryBibleImages = <T extends Partial<StoryBible>>(storyBible: T, map: MapUrl): T => {
  const next: T = { ...storyBible };
  if (isRecord(storyBible.extraAssets) && storyBible.extraAssets) {
    next.extraAssets = {
      ...storyBible.extraAssets,
      assets: list(storyBible.extraAssets.assets).map((asset) => mapVersions(asset, map, {
        folder: 'media/images/marketing', type: 'marketing', name: asset.name || 'asset', id: asset.id, version: 1,
      })),
    };
  }
  if (storyBible.styleReferences) {
    next.styleReferences = list(storyBible.styleReferences).flatMap((entry, index) => {
      const url = mapOne(entry.url, map, { folder: 'media/images/style', type: 'style', name: entry.label || 'style', id: entry.id, version: index + 1 });
      return url ? [{ ...entry, url }] : [];
    });
  }
  return next;
};

/** The reference images of a Burst Frame shot. */
export const mapShotImages = <T extends Pick<Partial<ShotPrompt>, 'burstFrame' | 'shot'>>(shot: T, map: MapUrl): T => {
  if (!isRecord(shot.burstFrame) || !shot.burstFrame?.references) return shot;
  const references = list(shot.burstFrame.references).map((entry, index) => ({
    ...entry,
    imageUrl: mapOne(entry.imageUrl, map, { folder: 'media/images/references/burst', type: 'burst_reference', name: entry.name || 'burst', id: `shot_${shot.shot ?? ''}`, version: index + 1 }) ?? '',
  }));
  return { ...shot, burstFrame: { ...shot.burstFrame, references } };
};

/** Angle views name their image a second time, next to the list of angle images. */
export const mapAngleMeta = (meta: AngleMetadata[], map: MapUrl, owner: { name?: string; id?: string }): AngleMetadata[] => list(meta).flatMap((item, index) => {
  const url = mapOne(item.url, map, { folder: 'media/images/references/angles', type: 'reference_angle', name: owner.name || 'angle', id: owner.id || '', version: index + 1 });
  return url ? [{ ...item, url }] : [];
});

/**
 * What kind of image a file really is (null: none), whatever its name or server says: a project
 * must not copy in another file of this computer, or a web page, as an image.
 */
export const imageMime = (buffer: ArrayBuffer): string | null => {
  const head = String.fromCharCode(...new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 1024)));
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xFF\xD8\xFF')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(head)) return 'image/gif';
  if (/^RIFF[^]{4}WEBP/.test(head)) return 'image/webp';
  if (/^[^]{4}ftypavi[fs]/.test(head)) return 'image/avif';
  if (/^[^]{4}ftyp(heic|heix|mif1|msf1)/.test(head)) return 'image/heic';
  if (/^BM[^]{4}\0{4}/.test(head)) return 'image/bmp';
  if (/^(II\*\0|MM\0\*)/.test(head)) return 'image/tiff';
  // An SVG may start with a long comment (the decoder drops the byte order mark).
  const markup = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16_384))).replace(/<\?xml[^>]*>|<!--[^]*?-->|<!DOCTYPE svg[^>]*>/gi, '').trimStart();
  return /^<svg[\s>/]/i.test(markup) ? 'image/svg+xml' : null;
};
