import type { CharacterAgeVariant, ReferenceItem, ShotPrompt } from '../types';
import { safeReferenceName } from './libraryImages.ts';
import { isKnownAdult, outfitPictureProblem, showsAdultGarment } from './characterAge.ts';

/**
 * The age a character has in one shot (#242). Everything a shot sends reads its cast through `referencesInShot`:
 * a character at another age is one with that picture, that age, and nothing that shows the main one.
 */
type WithAges = Pick<ShotPrompt, 'ageSelections'>;

const agesOf = ({ ageVariants }: ReferenceItem): CharacterAgeVariant[] => (Array.isArray(ageVariants) ? ageVariants : []);
/** A damaged project can have anything there, and it goes into the text. */
const isAge = (age: unknown): age is number => typeof age === 'number' && Number.isFinite(age) && age > 0 && age <= 150;
/** The age chosen in the shot. One that was removed, or has no picture yet, is none. */
export const ageInShot = (shot: WithAges, reference: ReferenceItem): CharacterAgeVariant | undefined => {
  const chosen = shot.ageSelections;
  if (!chosen || typeof chosen !== 'object' || !Object.hasOwn(chosen, reference.id)) return undefined;
  const id = chosen[reference.id];
  return typeof id === 'string' && id ? agesOf(reference).find((variant) => variant.id === id && Boolean(variant.imageUrl) && isAge(variant.age)) : undefined;
};

const isMinorAge = (age: unknown) => !(isAge(age) && age >= 18); // also an age that is none

const atAge = (reference: ReferenceItem, variant: CharacterAgeVariant): ReferenceItem => {
  const own = (text?: string) => (text?.trim() ? `${variant.age} years old in this shot. The rest describes the same person at another age, keep only what still fits: ${text}` : `${variant.age} years old`);
  const person: ReferenceItem = {
    ...reference,
    baseAge: variant.age,
    description: own(reference.description),
    prompt: own(reference.prompt),
    imageUrl: variant.imageUrl!,
    imageVersions: undefined,
    characterSheetUrl: undefined,
    characterSheetVersions: undefined,
    multiAngleUrls: undefined,
    multiAngleMeta: undefined,
    swimsuitBaseUrl: undefined,
  };
  return {
    ...person,
    // Their pictures show the person at the main age: the outfit is told in words.
    outfits: reference.outfits?.filter((outfit) => !outfitPictureProblem(person, outfit))
      .map((outfit) => ({ ...outfit, imageUrl: undefined, multiAngleUrls: undefined, multiAngleMeta: undefined, clothingReferenceUrls: undefined, garmentPieces: undefined })),
  };
};

/** At the main age too: no picture of an outfit with swimwear unless the character is known to be 18 or more. */
const hidesOutfits = (reference: ReferenceItem) => reference.type === 'character' && Array.isArray(reference.outfits) && !isKnownAdult(reference)
  && reference.outfits!.some((outfit) => outfitPictureProblem(reference, outfit));
const withoutHiddenOutfits = (reference: ReferenceItem): ReferenceItem => (hidesOutfits(reference)
  ? { ...reference, outfits: reference.outfits!.filter((outfit) => !outfitPictureProblem(reference, outfit)) } : reference);

/** The references as this shot shows them. The same list when no age is chosen. */
export const referencesInShot = (shot: WithAges, references: ReferenceItem[]): ReferenceItem[] => {
  const ages = new Map(references.flatMap((reference) => { const variant = ageInShot(shot, reference); return variant ? [[reference, variant] as const] : []; }));
  return ages.size ? references.map((reference) => { const variant = ages.get(reference); return variant ? atAge(reference, variant) : withoutHiddenOutfits(reference); })
    : references.some(hidesOutfits) ? references.map(withoutHiddenOutfits) : references;
};

/** Every picture of the character at the main age, and of its clothes. */
const picturesOf = (reference: ReferenceItem) => [
    reference.imageUrl, ...(reference.imageVersions || []), reference.characterSheetUrl, ...(reference.characterSheetVersions || []), reference.swimsuitBaseUrl,
    ...(reference.multiAngleUrls || []), ...(reference.multiAngleMeta || []).map(({ url }) => url),
    ...(reference.outfits || []).flatMap((outfit) => [outfit.imageUrl, ...(outfit.multiAngleUrls || []), ...(outfit.multiAngleMeta || []).map(({ url }) => url),
      ...(outfit.clothingReferenceUrls || []), ...(outfit.garmentPieces || []).flatMap((piece) => piece.referenceUrls || [])]),
];
const picturesOfAge = ({ imageUrl, imageVersions }: CharacterAgeVariant) => [imageUrl, ...(imageVersions || [])];

/** Every picture of the character that does not show the age chosen in the shot. */
const picturesOfOtherAges = (reference: ReferenceItem, chosen: CharacterAgeVariant): string[] => {
  const pictures = [...picturesOf(reference), ...agesOf(reference).filter((variant) => variant !== chosen).flatMap(picturesOfAge)];
  return pictures.filter((url): url is string => Boolean(url) && url !== chosen.imageUrl);
};

/** Those of the whole cast: they are not sent with this shot, whoever put them in its lists. */
export const otherAgePictures = (shot: WithAges, references: ReferenceItem[]): Set<string> =>
  new Set(references.flatMap((reference) => { const chosen = ageInShot(shot, reference); return chosen ? picturesOfOtherAges(reference, chosen) : []; }));

/** Another shot shows somebody of this one at another age: it is no picture to continue from. */
export const showsOtherAge = (other: WithAges, shot: WithAges, references: ReferenceItem[]): boolean =>
  references.some((reference) => (other.ageSelections || shot.ageSelections) && ageInShot(other, reference)?.id !== ageInShot(shot, reference)?.id);

/** "Mara is 12 years old in this shot": the picture alone does not win over a text about an adult. */
export const agesText = (shot: WithAges, cast: ReferenceItem[]): string => cast.flatMap((reference) => {
  const chosen = ageInShot(shot, reference);
  return chosen ? [`${safeReferenceName(reference.name)} is ${chosen.age} years old in this shot${isMinorAge(chosen.age) ? ', fully dressed in clothes for that age' : ''}.`] : [];
}).join(' ');

type WithFrames = Pick<ShotPrompt, 'ageSelections' | 'frameAges' | 'edgeAges' | 'imageUrl' | 'imageRecords' | 'startFrameUrl' | 'endFrameUrl'>;
/** The ages the frame shows, when it is known. */
export const agesOfFrame = ({ frameAges, imageUrl, imageRecords }: WithFrames): Record<string, string> | undefined => {
  if (frameAges) return frameAges;
  const record = imageUrl && imageRecords && Object.hasOwn(imageRecords, imageUrl) ? imageRecords[imageUrl] : undefined;
  return record && (record.ages ?? {});
};
/** Its own frames that were there before the ages of now were chosen: they may show others. */
export const framesOfOtherAge = (shot: WithFrames, references: ReferenceItem[]): string[] => {
  const differs = (ages: Record<string, string> | undefined) => Boolean(ages) && showsOtherAge({ ageSelections: ages }, shot, references);
  return [...(differs(agesOfFrame(shot)) ? [shot.imageUrl] : []), ...(differs(shot.edgeAges) ? [shot.startFrameUrl, shot.endFrameUrl] : [])].filter((url): url is string => Boolean(url));
};

const at = (shot: WithAges, reference: ReferenceItem) => { const chosen = ageInShot(shot, reference); return chosen ? atAge(reference, chosen) : reference; };

/** Every picture of a character at an age that is not known to be 18 or more. */
const notAdultPictures = (reference: ReferenceItem): string[] => [
  ...(isKnownAdult(reference) ? [] : picturesOf(reference)),
  ...agesOf(reference).filter(({ age }) => isMinorAge(age)).flatMap(picturesOfAge),
].filter((url): url is string => Boolean(url));

/**
 * Why this is not sent, or '': the text shows swimwear or underwear, and the shot has somebody who is not known to be 18 or more,
 * in its cast at the age it has here, or in one of the pictures.
 */
export const minorInShotProblem = (shot: WithAges, cast: ReferenceItem[], references: ReferenceItem[], text: string, pictures: readonly string[] = []): string => {
  if (!showsAdultGarment([text])) return '';
  const inCast = cast.find((reference) => !isKnownAdult(at(shot, reference)));
  const sent = new Set(pictures);
  const found = inCast ?? references.find((reference) => reference.type === 'character' && notAdultPictures(reference).some((url) => sent.has(url)));
  if (!found) return '';
  const name = found.name || 'a character';
  return inCast && !ageInShot(shot, inCast)
    ? `Nothing was sent: the text mentions swimwear or underwear, which needs ${name} to have an age of 18 or more (Concept, Portrait & Prompt). Set it, or take it out of the text.`
    : `Nothing was sent: the text mentions swimwear or underwear, and this shot shows ${name} under 18 or with no age. Take it out of the text, or choose another age or picture.`;
};
