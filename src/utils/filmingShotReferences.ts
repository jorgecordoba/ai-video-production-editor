import type { ShotContextReference } from '../types';

/**
 * The reference images a Filming shot sends to reference-capable models (cast, outfit, location,
 * props), each with a label the prompt can point at ("Image 2 = Mara"). Built automatically from
 * Concept and the shot's Context References, or edited per shot in the Advanced window.
 */

export type FilmingReferenceRole = 'character' | 'outfit' | 'environment' | 'prop' | 'other';

export type ShotFilmingReference = {
  id: string;
  url: string;
  label: string;
  role: FilmingReferenceRole;
  /** What the model should take from the image; defaults to the role's purpose. */
  purpose?: string;
  source: 'concept' | 'context' | 'burst' | 'library' | 'upload';
  /** Unticked references stay in the list but are not sent. */
  enabled?: boolean;
};

export const FILMING_REFERENCE_ROLES: Array<{ value: FilmingReferenceRole; label: string; purpose: string }> = [
  { value: 'character', label: 'Character', purpose: 'identity, face and wardrobe' },
  { value: 'outfit', label: 'Outfit', purpose: 'wardrobe' },
  { value: 'environment', label: 'Location', purpose: 'location, mood and lighting' },
  { value: 'prop', label: 'Prop / product', purpose: 'exact design of the object' },
  { value: 'other', label: 'Other', purpose: 'visual reference' },
];

export const purposeForReference = (ref: Pick<ShotFilmingReference, 'role' | 'purpose'>) =>
  (typeof ref.purpose === 'string' ? ref.purpose.trim() : '') || FILMING_REFERENCE_ROLES.find((role) => role.value === ref.role)?.purpose || 'visual reference';

const roleFromContextTag = (tag?: ShotContextReference['tag']): FilmingReferenceRole =>
  tag === 'wardrobe' ? 'character' : tag === 'lighting' ? 'environment' : tag === 'props' ? 'prop' : 'other';

/**
 * Automatic list: Concept images resolved for the shot first (character sheet or base image, the
 * selected outfit, the location view for the camera angle, props), then the shot's Context
 * References and Burst Frame references that add a new image. One entry per image URL.
 */
export const buildAutoShotReferences = (input: {
  concept: Array<{ url: string; label: string; kind: 'character' | 'outfit' | 'environment' | 'prop' }>;
  context?: ShotContextReference[];
  burst?: Array<{ id: string; name: string; imageUrl?: string; kind?: string }>;
}): ShotFilmingReference[] => {
  const list: ShotFilmingReference[] = [];
  const add = (ref: ShotFilmingReference) => {
    if (!ref.url || list.some((item) => item.url === ref.url)) return;
    list.push(ref);
  };
  input.concept.forEach((item, index) => add({ id: `concept-${index}-${item.kind}`, url: item.url, label: item.label, role: item.kind, source: 'concept' }));
  (input.context || []).forEach((ref) => {
    if (!ref.imageUrl) return;
    add({ id: `context-${ref.id}`, url: ref.imageUrl, label: ref.name || 'Reference', role: roleFromContextTag(ref.tag), purpose: ref.purpose || undefined, source: 'context' });
  });
  (input.burst || []).forEach((ref) => {
    if (!ref.imageUrl) return;
    add({ id: `burst-${ref.id}`, url: ref.imageUrl, label: ref.kind ? `${ref.name} (${ref.kind})` : ref.name, role: 'other', purpose: 'Burst Frame reference', source: 'burst' });
  });
  return list;
};

export type LabelledFilmingImage = { url: string; label: string; purpose: string; isStartFrame?: boolean; /** A location: PixVerse C1 takes it as a background. */ isPlace?: boolean };

/**
 * The images to send, in order, with their labels. With `startFrameFirst` the start frame is
 * Image 1 (composition and pose). `limit` caps the total, start frame included.
 */
export const selectFilmingReferenceImages = (input: {
  references: ShotFilmingReference[];
  startFrameUrl?: string;
  startFrameFirst: boolean;
  limit: number;
}): LabelledFilmingImage[] => {
  const images: LabelledFilmingImage[] = [];
  if (input.startFrameFirst && input.startFrameUrl) {
    images.push({ url: input.startFrameUrl, label: 'start frame', purpose: 'composition, pose and the opening moment', isStartFrame: true });
  }
  // One entry per URL, also when the same image is listed twice (checked as the list grows).
  input.references.forEach((ref) => {
    if (ref.enabled === false || !ref.url || images.some((image) => image.url === ref.url)) return;
    images.push({ url: ref.url, label: ref.label, purpose: purposeForReference(ref), ...(ref.role === 'environment' ? { isPlace: true } : {}) });
  });
  return images.slice(0, Math.max(0, input.limit));
};

export type NumberedFilmingImage = { id: string; label: string; purpose: string; isStartFrame?: boolean };

/**
 * The one numbering of the images a model receives: "Image 1" is the first image sent (the start
 * frame when it travels with the references). The prompt generator, the REFERENCE IMAGES line and
 * the request all read the same ordered list, so the ids cannot drift apart.
 */
/** A label or purpose as prompt text: one line, no invisible format characters, capped. */
const promptField = (value: unknown, max: number) => {
  // Semicolons separate entries in the REFERENCE IMAGES line.
  const flat = (typeof value === 'string' ? value : '').normalize('NFC').replace(/;/g, ',').replace(/\p{Cf}/gu, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

export const PIXVERSE_C1_REFERENCE = 'pixverse-c1-reference-fal';
/** The name that the request gives PixVerse C1's image at `index`; the text says it with an @. */
export const pixverseImageName = (index: number) => `image_${index + 1}`;

/** The name a model gives the image at `index`: "Image N" for most, "@image_N" for PixVerse C1 Reference, which takes them by name. */
export const filmingImageId = (index: number, model?: string) => (model === PIXVERSE_C1_REFERENCE ? `@${pixverseImageName(index)}` : `Image ${index + 1}`);

/** A text written with "Image N" (or the names of earlier versions, background_N) as PixVerse C1 reads it. Numbers without an image stay as they are. */
export const withPixverseNames = (text: string, count: number): string => text
  .replace(/@?\bbackground_(\d)\b/g, (match, digits: string) => (Number(digits) < count ? `@${pixverseImageName(Number(digits))}` : match))
  .replace(/\bimage\s+(\d{1,2})\b/gi, (match, digits: string) => (Number(digits) >= 1 && Number(digits) <= count ? `@${pixverseImageName(Number(digits) - 1)}` : match));

/** The same, with the images that the text does not name at its end: one without its name is not followed. */
export const nameEveryPixverseImage = (text: string, count: number): string => {
  const named = withPixverseNames(text, count);
  const missing = Array.from({ length: count }, (_, index) => `@${pixverseImageName(index)}`).filter((name) => !new RegExp(`${name}\\b`).test(named));
  return missing.length ? `${named}\n\nReferences: ${missing.join(', ')}.` : named;
};

export const numberFilmingImages = (images: Array<Pick<LabelledFilmingImage, 'label' | 'purpose' | 'isStartFrame'>>, offset = 0, model?: string): NumberedFilmingImage[] =>
  images.map((image, index) => ({
    id: filmingImageId(index + offset, model),
    label: promptField(image.label, 120) || 'Reference',
    purpose: promptField(image.purpose, 200),
    ...(image.isStartFrame ? { isStartFrame: true } : {}),
  }));

/**
 * The ordered images a reference-capable model receives for a shot. The start frame is Image 1
 * when it travels with the references; when the model sends frames beside them (`besideFrames`
 * is a number, Kling 4.0 / O3 on Runway) it stays out and the first reference is Image 1.
 */
export const orderShotFilmingImages = (input: {
  references: ShotFilmingReference[];
  startFrameUrl?: string;
  limit: number;
  /** Reference slots left beside separately sent frames, or null when the frames are not separate. */
  besideFrames: number | null;
}): LabelledFilmingImage[] => {
  if (input.limit <= 0) return [];
  if (input.besideFrames !== null) {
    return selectFilmingReferenceImages({
      references: input.references.filter((ref) => ref.url !== input.startFrameUrl),
      startFrameFirst: false,
      limit: Math.min(input.limit, input.besideFrames),
    });
  }
  return selectFilmingReferenceImages({ references: input.references, startFrameUrl: input.startFrameUrl, startFrameFirst: true, limit: input.limit });
};

/**
 * Rewrites "Image N" in a prompt body written for one image list (`written`) so it points at the
 * same images in the list actually sent (`sent`) in one filming run: after unticking a reference in
 * the review or a duplicate dropped. An image that is no longer sent is named by its label instead.
 * Numbers outside the written list are left as they are.
 */
export const renumberImageMentions = (text: string, written: Array<{ url: string; label: string }>, sent: Array<{ url: string }>): string => {
  if (!text || written.length === 0) return text;
  if (written.length === sent.length && written.every((image, index) => image.url === sent[index].url)) return text;
  return text.replace(/(\b(?:Image|image|IMAGE)\s+|@image_)(\d{1,2})\b/g, (match, word: string, digits: string) => {
    const image = written[Number(digits) - 1];
    if (!image) return match;
    const index = sent.findIndex((item) => item.url === image.url);
    return index >= 0 ? `${word}${index + 1}` : promptField(image.label, 120) || 'the reference';
  });
};

/**
 * Drops images whose content repeats an earlier one (two URLs, same picture), with their payloads.
 * `seen` holds content already sent apart (a start frame sent beside the references).
 */
export const withoutDuplicateContent = <T, P>(items: T[], payloads: P[], keyOf: (payload: P) => string | undefined, seenKeys: Array<string | undefined> = []) => {
  const seen = new Set<string>(seenKeys.filter((key): key is string => Boolean(key)));
  const keep = payloads.map((payload) => {
    const key = keyOf(payload);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { items: items.filter((_, index) => keep[index]), payloads: payloads.filter((_, index) => keep[index]) };
};

/** "REFERENCE IMAGES: Image 1 = start frame (composition …); Image 2 = Mara (identity …)." */
export const buildReferenceImagesLine = (images: Array<Pick<LabelledFilmingImage, 'label' | 'purpose' | 'isStartFrame'>>, offset = 0, model?: string): string =>
  images.length === 0
    ? ''
    : `REFERENCE IMAGES: ${numberFilmingImages(images, offset, model).map((image) => `${image.id} = ${image.label} (${image.purpose})`).join('; ')}.`;

/**
 * The shot's ticked references that are not Concept images (Context, Burst, Library, uploads):
 * what Kling binds as extra continuity elements. Unticked entries in the Advanced window stay out.
 */
export const enabledExtraReferences = (list: ShotFilmingReference[]): ShotFilmingReference[] =>
  list.filter((ref) => ref.enabled !== false && ref.source !== 'concept' && Boolean(ref.url));
