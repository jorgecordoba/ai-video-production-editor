import { showable } from './showable.ts';

/**
 * A project edited by hand, or made by another program, can name a file by a path outside its folder ("/home/me/a.png",
 * "../a.png"). Such a file is not opened (#20), and its text was lost with the next save (#181). Now it goes along with its
 * item, in `unopenedPaths`, and a save puts it back where it was.
 */
const TAG = 'unopenedPaths';
type Item = Record<string, unknown>;
const isItem = (value: unknown): value is Item => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
/** From the top of a disk, of a drive or of another computer, or out of the folder. */
const isUnopened = (value: unknown): value is string => typeof value === 'string' && /^(?:[\\/]|[a-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(value) && !/^(?:https?|data|file|blob):/i.test(value);
/** Fields that hold where a file is. Those that end in "url" and "Versions" are paths in the file of a project. */
const PLACE = /^(?:path|url|\w+(?:Paths?|Urls?|Versions))$/;
/** Lists whose items are left out when their file is not opened: the whole item is kept. */
const DROPPED = /^(?:filmingAudioReferences|styleReferences|multiAngleMeta)$/;
/** Undefined too when its other address can be opened: then it is not only such a path. */
const placeOf = (entry: unknown): unknown => {
  const places = isItem(entry) ? [entry.path, entry.url].filter(Boolean) : [];
  return places.every(isUnopened) ? places[0] : undefined;
};
/** What of a field is kept: only such paths, also of what a file says that was kept before. */
const keptOf = (key: string, value: unknown): string | unknown[] | undefined => {
  if (DROPPED.test(key)) { const left = Array.isArray(value) ? value.filter(placeOf) : []; return left.length ? left : undefined; }
  if (!PLACE.test(key)) return undefined;
  if (!Array.isArray(value)) return isUnopened(value) ? value : undefined;
  const left = value.filter(isUnopened);
  return left.length ? left : undefined;
};

/** Every item of `value`, however deep. A list, not a recursion: the file may be nested as deep as it says. */
const visitItems = (value: unknown, visit: (item: Item) => void) => {
  const pending = [value];
  while (pending.length) {
    const next = pending.pop();
    if (Array.isArray(next)) for (const child of next) pending.push(child);
    else if (isItem(next)) {
      visit(next);
      for (const [key, child] of Object.entries(next)) if (key !== TAG && child && typeof child === 'object') pending.push(child);
    }
  }
};

/** Marks the items of a project as it was read. Gives back the paths that are not opened. */
export const markUnopenedPaths = (...parts: unknown[]): string[] => {
  const found = new Set<string>();
  visitItems(parts, (item) => {
    const before = isItem(item[TAG]) ? item[TAG] : {};
    delete item[TAG];
    const kept: Item = {};
    for (const [key, value] of Object.entries(before)) { const left = keptOf(key, value); if (left) kept[key] = left; }
    for (const [key, value] of Object.entries(item)) {
      const left = keptOf(key, value);
      if (!left) continue;
      for (const entry of [left].flat()) found.add((isItem(entry) ? placeOf(entry) : entry) as string);
      kept[key] = left;
    }
    if (Object.keys(kept).length) item[TAG] = kept;
  });
  return [...found];
};

export const hasUnopenedPath = (item: unknown) => isItem(item) && isItem(item[TAG]);

/** No item of a project is so deep: a file that is must still be saved. */
const DEEPEST = 100;
/**
 * What a save writes, with the texts put back. Only what changes is copied: it may be an object of the app itself. Where
 * another file took the place, the text stays in `unopenedPaths`.
 */
export const restoreUnopenedPaths = <T>(value: T, depth = 0): T => {
  if (depth > DEEPEST) return value;
  if (Array.isArray(value)) {
    const next = value.map((entry) => restoreUnopenedPaths(entry, depth + 1));
    return (next.some((entry, at) => entry !== value[at]) ? next : value) as T;
  }
  if (!isItem(value)) return value;
  const { [TAG]: kept, ...item } = value as Item;
  const left: Item = {};
  for (const [key, value] of Object.entries(isItem(kept) ? kept : {})) {
    const text = keptOf(key, value);
    if (!text) continue;
    const now = item[key];
    // An entry that found its file in another place is still in the list, with its text.
    const isThere = (entry: unknown) => Array.isArray(now) && now.some((other) => other === entry || (isItem(entry) && isItem(other) && isItem(other[TAG]) && placeOf(other[TAG]) === placeOf(entry)));
    if (Array.isArray(text)) item[key] = [...(Array.isArray(now) ? now : []), ...text.filter((entry) => !isThere(entry))];
    else if (!now) item[key] = text;
    else if (now !== text) left[key] = text;
  }
  if (Object.keys(left).length) item[TAG] = left;
  let isChanged = TAG in value;
  for (const [key, child] of Object.entries(item)) {
    if (key === TAG || !child || typeof child !== 'object') continue;
    const next = restoreUnopenedPaths(child, depth + 1);
    if (next !== child) { item[key] = next; isChanged = true; }
  }
  return (isChanged ? item : value) as T;
};

/** What the user reads when a project with such paths opens. */
export const unopenedMessage = (paths: string[]) => [
  `${paths.length === 1 ? 'Its path points' : 'Their paths point'} outside the project folder: ${paths.slice(0, 3).map((path) => showable(path).slice(0, 120)).join(', ')}${paths.length > 3 ? ` and ${paths.length - 3} more` : ''}.`,
  `${paths.length === 1 ? 'The path stays' : 'The paths stay'} in the project when you save. To use ${paths.length === 1 ? 'the file' : 'the files'}, add ${paths.length === 1 ? 'it' : 'them'} again from the app.`,
].join(' ');
