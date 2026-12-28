// Reading a project.json that may be damaged: a list with a hole, a text where a group of fields goes (#80).

export const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const recordOr = <T,>(value: T | null | undefined, fallback: T): T => (isRecord(value) ? value : fallback);
/** The entries of a saved list that can be used. */
export const listOf = <T,>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value.filter(isRecord as (entry: T) => boolean) : []);

const isText = (value: unknown) => typeof value === 'string';
/** Lists of texts, and of groups of fields, that shots, references and outfits have. Many screens go through them without looking. */
const TEXT_LISTS = ['imageVersionPaths', 'videoVersionPaths', 'imageVersions', 'videoVersions', 'visualTriggers', 'analysisNotes', 'multiAnglePaths', 'multiAngleUrls', 'anglePresetIds', 'tags', 'consistencyLocks', 'environmentCoverageZones', 'characterSheetVersions', 'clothingReferencePaths', 'clothingReferenceUrls', 'referencePaths', 'referenceUrls'];
const RECORD_LISTS = ['pendingVideoVersions', 'contextReferences', 'filmingReferences', 'filmingAudioReferences', 'runwayDrafts', 'runwayPendingTasks', 'videoReviews', 'multiAngleMeta', 'customAnglePresets', 'expressionSet', 'materialSwatches', 'outfits', 'ageVariants', 'garmentPieces'];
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
