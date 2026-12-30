import type { ReferenceItem, ShotContextReference, ShotPrompt } from '../types';
import { findCharacterReference, normalizeCastName } from './shotCast.ts';

const getContextTag = (reference: ReferenceItem): NonNullable<ShotContextReference['tag']> => {
  if (reference.type === 'character') return 'wardrobe';
  if (reference.type === 'environment') return 'lighting';
  if (reference.type === 'product' || reference.type === 'prop') return 'props';
  return 'other';
};

const getContextPurpose = (reference: ReferenceItem) => {
  if (reference.type === 'character') {
    return 'Integrate this character identity, face, wardrobe, and performance continuity.';
  }
  if (reference.type === 'environment') {
    return 'Match location, mood, lighting, spatial continuity, and production design.';
  }
  if (reference.type === 'product') {
    return 'Preserve product form, logo, branding, and material details.';
  }
  if (reference.type === 'prop') {
    return 'Preserve prop shape, material, scale, and story function.';
  }
  return 'Shot-specific visual continuity reference.';
};

export const buildShotContextReferenceFromConcept = (
  reference: ReferenceItem,
  shotNumber: number,
): ShotContextReference => {
  const tag = getContextTag(reference);
  return {
    id: `ctx-${shotNumber}-${reference.id}-${tag}`,
    name: reference.name?.trim() || 'Reference',
    purpose: getContextPurpose(reference),
    tag,
    // The picture of a 3D world of an older version (#106) serves when there is no other.
    imageUrl: reference.imageUrl || reference.worldThumbnailUrl || reference.worldPanoramaUrl || undefined,
    sourceKind: 'reference',
    generatedBy: reference.generatedBy,
  };
};

export const appendConceptReferenceToShotContext = (
  shot: ShotPrompt,
  reference: ReferenceItem,
): ShotPrompt => {
  const nextContext = buildShotContextReferenceFromConcept(reference, shot.shot);
  const existing = shot.contextReferences || [];
  const exists = existing.some((entry) => (
    entry.id === nextContext.id ||
    (
      entry.name.trim().toLowerCase() === nextContext.name.trim().toLowerCase() &&
      (entry.tag || 'other') === (nextContext.tag || 'other')
    )
  ));
  // Adding a character by hand puts them in the shot's cast, so Filming sends them too.
  const castWithReference = reference.type === 'character' ? castWith(shot.characters, reference.name) : null;
  if (exists && !castWithReference) return shot;
  return {
    ...shot,
    ...(castWithReference ? { characters: castWithReference } : {}),
    contextReferences: exists
      // Already listed but not in the cast: mark the listed entry, so Remove undoes the cast change.
      ? existing.map((entry) => (castWithReference && (entry.id === nextContext.id || normalizeCastName(entry.name) === normalizeCastName(nextContext.name))
        ? { ...entry, addedToCast: reference.name.trim() } : entry))
      : [...existing, castWithReference ? { ...nextContext, addedToCast: reference.name.trim() } : nextContext],
  };
};

/** The cast with `name` added, or null when it is empty or already there. */
const castWith = (characters: string[] | undefined, name: string | undefined): string[] | null => {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const list = characters || [];
  return list.some((entry) => normalizeCastName(entry) === normalizeCastName(trimmed)) ? null : [...list, trimmed];
};

/**
 * Adds a picked image (Library picker) to the shot's context. A Concept character's image
 * ("Mara · Raincoat") also puts that character in the cast.
 */
export const appendPickedImageToShotContext = (
  shot: ShotPrompt,
  image: { url: string; label: string },
  references: ReferenceItem[],
  id: string,
): ShotPrompt => {
  if ((shot.contextReferences || []).some((ctx) => ctx.imageUrl === image.url)) return shot;
  const owner = referenceForImageUrl(references, image.url);
  const character = owner?.type === 'character' ? owner : undefined;
  const cast = character ? castWith(shot.characters, character.name) : null;
  return {
    ...shot,
    ...(cast ? { characters: cast } : {}),
    contextReferences: [
      ...(shot.contextReferences || []),
      { id, name: image.label, purpose: '', tag: character ? 'wardrobe' : 'other', imageUrl: image.url, ...(cast && character ? { addedToCast: character.name } : {}) },
    ],
  };
};

/** The Concept reference an image belongs to (base image, sheet, outfit, angle or world view). */
export const referenceForImageUrl = (references: ReferenceItem[], url: string | undefined): ReferenceItem | undefined =>
  url ? references.find((ref) => ref.imageUrl === url || ref.characterSheetUrl === url
    || (ref.outfits || []).some((outfit) => outfit.imageUrl === url)
    || (ref.multiAngleUrls || []).includes(url)
    || (ref.ageVariants || []).some((variant) => variant.imageUrl === url)
    || ref.worldThumbnailUrl === url || ref.worldPanoramaUrl === url) : undefined;

/**
 * Removes a context reference; a character it put in the cast leaves the cast again, unless another
 * listed reference shows the same character (that one then carries the flag). Labels may have been
 * edited, so the character is the one recorded when it was added, or the owner of the image.
 */
export const removeShotContextReference = (shot: ShotPrompt, refId: string, references: ReferenceItem[]): ShotPrompt => {
  const removed = (shot.contextReferences || []).find((ctx) => ctx.id === refId);
  if (!removed) return shot;
  const contextReferences = (shot.contextReferences || []).filter((ctx) => ctx.id !== refId);
  if (!removed.addedToCast) return { ...shot, contextReferences };
  const castName = removed.addedToCast;
  const showsCharacter = (ctx: ShotContextReference) => {
    if (ctx.addedToCast && normalizeCastName(ctx.addedToCast) === normalizeCastName(castName)) return true;
    const owner = referenceForImageUrl(references, ctx.imageUrl) || findCharacterReference(references, ctx.name);
    return owner?.type === 'character' && normalizeCastName(owner.name) === normalizeCastName(castName);
  };
  const sameCharacter = contextReferences.findIndex(showsCharacter);
  if (sameCharacter >= 0) {
    return { ...shot, contextReferences: contextReferences.map((ctx, index) => (index === sameCharacter ? { ...ctx, addedToCast: castName } : ctx)) };
  }
  return {
    ...shot,
    contextReferences,
    characters: (shot.characters || []).filter((name) => normalizeCastName(name) !== normalizeCastName(castName)),
  };
};
