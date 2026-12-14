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
  ref.purpose?.trim() || FILMING_REFERENCE_ROLES.find((role) => role.value === ref.role)?.purpose || 'visual reference';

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

export type LabelledFilmingImage = { url: string; label: string; purpose: string; isStartFrame?: boolean };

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
  input.references
    .filter((ref) => ref.enabled !== false && ref.url && !images.some((image) => image.url === ref.url))
    .forEach((ref) => images.push({ url: ref.url, label: ref.label, purpose: purposeForReference(ref) }));
  return images.slice(0, Math.max(0, input.limit));
};

/** "REFERENCE IMAGES: Image 1 = start frame (composition …); Image 2 = Mara (identity …)." */
export const buildReferenceImagesLine = (images: Array<Pick<LabelledFilmingImage, 'label' | 'purpose'>>, offset = 0): string =>
  images.length === 0
    ? ''
    : `REFERENCE IMAGES: ${images.map((image, index) => `Image ${index + 1 + offset} = ${image.label} (${image.purpose})`).join('; ')}.`;

/**
 * The shot's ticked references that are not Concept images (Context, Burst, Library, uploads):
 * what Kling binds as extra continuity elements. Unticked entries in the Advanced window stay out.
 */
export const enabledExtraReferences = (list: ShotFilmingReference[]): ShotFilmingReference[] =>
  list.filter((ref) => ref.enabled !== false && ref.source !== 'concept' && Boolean(ref.url));
