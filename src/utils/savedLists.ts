// Reading a project.json that may be damaged: a list with a hole, a text where a group of fields goes (#80).

import { showsAdultGarment } from './characterAge.ts';

export const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const recordOr = <T,>(value: T | null | undefined, fallback: T): T => (isRecord(value) ? value : fallback);
/** The entries of a saved list that can be used. */
export const listOf = <T,>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value.filter(isRecord as (entry: T) => boolean) : []);

const isText = (value: unknown) => typeof value === 'string';
/** Lists of texts, and of groups of fields, that shots, references and outfits have. Many screens go through them without looking. */
const TEXT_LISTS = ['imageVersionPaths', 'videoVersionPaths', 'imageVersions', 'videoVersions', 'visualTriggers', 'analysisNotes', 'multiAnglePaths', 'multiAngleUrls', 'anglePresetIds', 'tags', 'consistencyLocks', 'environmentCoverageZones', 'characterSheetVersions', 'clothingReferencePaths', 'clothingReferenceUrls', 'referencePaths', 'referenceUrls'];
const RECORD_LISTS = ['pendingVideoVersions', 'contextReferences', 'filmingReferences', 'filmingAudioReferences', 'runwayDrafts', 'runwayPendingTasks', 'videoReviews', 'multiAngleMeta', 'customAnglePresets', 'outfits', 'ageVariants', 'garmentPieces'];
/** The record with those lists put right: what is not a list is an empty one, and out go its entries of another type. The same one when all is well. */
export const withLists = <T extends object>(record: T, depth = 0): T => {
  const fixed: Record<string, unknown> = {};
  for (const [names, isEntry] of [[TEXT_LISTS, isText], [RECORD_LISTS, isRecord]] as const) for (const name of names) {
    const value = (record as Record<string, unknown>)[name];
    if (value === undefined) continue;
    if (!Array.isArray(value)) fixed[name] = [];
    else if (!value.every(isEntry)) fixed[name] = value.filter(isEntry);
  }
  for (const name of depth < 3 ? ['outfits', 'garmentPieces'] : []) { // a reference has outfits, and those have pieces
    const inside = (name in fixed ? fixed[name] : (record as Record<string, unknown>)[name]) as object[] | null | undefined;
    const next = inside?.map((entry) => withLists(entry, depth + 1));
    if (next?.some((entry, index) => entry !== inside![index])) fixed[name] = next;
  }
  return Object.keys(fixed).length ? { ...record, ...fixed } : record;
};

/** Texts of a reference that are drawn or searched without looking. */
const REFERENCE_TEXTS = ['name', 'description', 'prompt', 'generatedBy', 'consistencyNotes', 'personalityNotes', 'voiceNotes', 'speechStyle', 'gestureNotes', 'doDontRules', 'backstory', 'characterGoals', 'characterArc', 'designNotes'];
const LABELLED_LISTS = ['multiAngleMeta', 'customAnglePresets', 'outfits', 'ageVariants'];
/** The "Additional look references" of before #241: no generator read them, so they are left out when a project opens. */
const REMOVED_FIELDS = ['turnaroundUrls', 'expressionSet', 'materialSwatches', 'scaleReferenceUrl', 'scaleReferenceNote'];
const withoutRemoved = <T extends object>(entry: T): T => (REMOVED_FIELDS.some((name) => name in entry) ? Object.fromEntries(Object.entries(entry).filter(([name]) => !REMOVED_FIELDS.includes(name))) as T : entry);
const saysSwimwear = ({ name, description, prompt }: Record<string, unknown>) => showsAdultGarment([name, description, prompt] as string[]);
const PART_TEXTS = ['label', 'name', 'description', 'prompt'];
const textsFixed = (record: Record<string, unknown>, names: string[]): Record<string, unknown> => Object.fromEntries(names.filter((name) => record[name] != null && typeof record[name] !== 'string').map((name) => [name, typeof record[name] === 'number' ? String(record[name]) : '']));

/** The references of a saved project: their lists, and the texts that every page writes and searches without looking. */
export const referencesOf = <T extends object>(saved: T[] | null | undefined): T[] => listOf(saved).map((entry) => {
  const item = withLists(withoutRemoved(entry)) as Record<string, unknown>;
  const fixed = textsFixed(item, REFERENCE_TEXTS);
  // "Character" is a character: read as of no kind, it would be in no list and out of the rule of its age.
  const kind = typeof item.type === 'string' ? item.type.trim().toLowerCase() : '';
  if (kind !== item.type && ['character', 'environment', 'prop', 'product'].includes(kind)) fixed.type = kind;
  // An age saved as a text is one: without it a child would be read as of no age.
  if (item.baseAge != null && typeof item.baseAge !== 'number') {
    const age = typeof item.baseAge === 'string' ? Number(item.baseAge) : NaN;
    fixed.baseAge = Number.isFinite(age) && age > 0 ? age : undefined;
  }
  const variants = item.ageVariants as { age?: unknown }[] | undefined;
  if (variants?.some(({ age }) => typeof age !== 'number')) fixed.ageVariants = variants.map((variant) => (typeof variant.age === 'number' ? variant : { ...variant, age: typeof variant.age === 'string' && Number(variant.age) > 0 && Number.isFinite(Number(variant.age)) ? Number(variant.age) : 0 }));
  for (const name of LABELLED_LISTS) {
    const list = (fixed[name] ?? item[name]) as Record<string, unknown>[] | undefined;
    const next = list?.map((part) => {
      const texts = textsFixed(part, PART_TEXTS);
      const pieces = part.garmentPieces as Record<string, unknown>[] | undefined;
      // Pictures of before the mark: what the text says now is all that is known of them.
      const nextPieces = pieces?.map((piece) => {
        const own = textsFixed(piece, PART_TEXTS);
        if (!piece.hasSwimwearPicture && (piece.referencePaths as unknown[] | undefined)?.length && saysSwimwear({ ...piece, ...own })) own.hasSwimwearPicture = true;
        return Object.keys(own).length ? { ...piece, ...own } : piece;
      });
      if (name === 'outfits' && !part.hasSwimwearPicture && part.imagePath && saysSwimwear({ ...part, ...texts })) texts.hasSwimwearPicture = true;
      if (nextPieces?.some((piece, index) => piece !== pieces![index])) texts.garmentPieces = nextPieces;
      return Object.keys(texts).length ? { ...part, ...texts } : part;
    });
    if (next?.some((part, index) => part !== list![index])) fixed[name] = next;
  }
  return (Object.keys(fixed).length ? { ...item, ...fixed } : item) as T;
});

const MEDIA_TYPES = new Set(['video', 'image', 'audio']);
/** Texts of a Library item that the pages write, search and sort without looking. */
const MEDIA_TEXTS = ['source', 'generatedBy', 'prompt', 'sourceUrl', 'originUrl', 'path'];
/**
 * The Library items of a saved project that the pages can use (#176). One without an id of its own or of an unknown
 * type is left out, as an empty entry is. A text of another type is no text, and a length that is not a number of seconds is no length.
 */
export const mediaOf = <T extends object>(saved: T[] | null | undefined): T[] => listOf(saved).flatMap((entry) => {
  const item = withLists(entry) as Record<string, unknown>;
  if (typeof item.id !== 'string' || !item.id || !MEDIA_TYPES.has(item.type as string)) return [];
  const fixed: Record<string, unknown> = {};
  if (typeof item.name !== 'string') fixed.name = '';
  for (const name of MEDIA_TEXTS) if (item[name] != null && typeof item[name] !== 'string') fixed[name] = undefined;
  const length = item.duration;
  if (length != null && !(typeof length === 'number' && Number.isFinite(length) && length >= 0)) fixed.duration = undefined;
  return [(Object.keys(fixed).length ? { ...item, ...fixed } : item) as T];
});

/** Numbers by position (a waveform), or data only its own page understands: a hole there may mean something. */
const KEPT_AS_SAVED = new Set(['waveformCache', 'moduleExtras']);

/** Groups of fields that are read one by one while a project opens. */
const GROUPS = new Set(['storyBible', 'projectHub', 'reviewData', 'collaboration', 'sync']);

/** Takes the empty entries out of the lists of a project.json and of the lists one level down, and what is not a group where one goes. */
export const dropEmptyEntries = <T extends object>(project: T): T => {
  // A list of texts or numbers is not one the app reads by record: a hole there keeps the place of the others (#95).
  const clean = (value: unknown) => (Array.isArray(value) && value.some((entry) => entry === null) && value.every((entry) => entry === null || typeof entry === 'object') ? value.filter((entry) => entry !== null) : value);
  return Object.fromEntries(Object.entries(project).map(([key, value]) => {
    if (KEPT_AS_SAVED.has(key)) return [key, value];
    if (GROUPS.has(key) && !isRecord(value)) return [key, undefined];
    return [key, isRecord(value) ? Object.fromEntries(Object.entries(value).map(([name, child]) => [name, clean(child)])) : clean(value)];
  })) as T;
};
