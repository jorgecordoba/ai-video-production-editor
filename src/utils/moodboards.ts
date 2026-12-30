import { createDefaultCategorizedMoodboard, type CategorizedMoodboard, type MoodboardItem } from '../data/moodboardTypes.ts';
import type { StoryBible } from '../types';
import { isRecord } from './savedLists.ts';

/**
 * One moodboard (#244): that of the side menu, `categorizedMoodboard`. Before there was another one in Script, `moodboard`,
 * and only its images went with those of Concept. Now each image says it: `withConcept`.
 */
const UNSORTED = 'uncategorized';

const isImage = (item: MoodboardItem) => (item.kind ?? 'image') === 'image' && typeof item.url === 'string' && item.url !== '';

const wholeBoard = (saved: CategorizedMoodboard | undefined): CategorizedMoodboard => {
  const areRecords = (list: unknown) => Array.isArray(list) && list.every(isRecord);
  if (saved && areRecords(saved.categories) && saved.categories.length && areRecords(saved.items) && (saved.connectors === undefined || areRecords(saved.connectors))) return saved;
  const empty = createDefaultCategorizedMoodboard();
  if (!isRecord(saved)) return empty;
  const records = <T,>(list: T[]): T[] => (Array.isArray(list) ? list.filter(isRecord) as T[] : []);
  const kept = records(saved.categories);
  const categories = kept.length ? kept : empty.categories;
  const known = new Set(categories.map(({ id }) => id));
  // An image of a category that was lost would be in the file and in no tab.
  const items = records(saved.items).map((item) => (known.has(item.categoryId) ? item : { ...item, categoryId: categories[0].id }));
  return { ...saved, categories, items, ...(saved.connectors === undefined ? {} : { connectors: records(saved.connectors) }) };
};

/** The board, with the images of the one of before in it: each once, below what is there, and going with Concept as they did. */
export const boardOf = (bible: Pick<StoryBible, 'moodboard' | 'categorizedMoodboard'>): CategorizedMoodboard => {
  const board = wholeBoard(bible.categorizedMoodboard);
  const before = Array.isArray(bible.moodboard) ? bible.moodboard.filter(isRecord as (entry: unknown) => boolean) : [];
  if (before.length === 0) return board;
  const items = [...board.items];
  const category = board.categories.some(({ id }) => id === UNSORTED) ? UNSORTED : board.categories[0].id;
  const byUrl = new Map<string, number>();
  const byId = new Map<string, number>();
  const ids = new Set(items.map(({ id }) => id));
  let top = 80;
  let onTop = 0;
  let inCategory = 0;
  items.forEach((item, index) => {
    if (isImage(item)) { byUrl.set(item.url!, index); byId.set(item.id, index); }
    if (item.categoryId !== category) return;
    const { y, height, zIndex } = item.layout ?? { y: 80 + Math.floor(inCategory / 5) * 300, height: 240, zIndex: 0 };
    if (Number.isFinite(y) && Number.isFinite(height)) top = Math.max(top, y + height + 60);
    if (Number.isFinite(zIndex)) onTop = Math.max(onTop, zIndex);
    inCategory += 1;
  });
  let added = 0;
  for (const image of before) {
    // The side menu took its first images from the other board, with the same id: that is the same image.
    const at = (image.url ? byUrl.get(image.url) : undefined) ?? (image.id ? byId.get(image.id) : undefined);
    if (at !== undefined) {
      items[at] = { ...image, ...items[at], withConcept: true };
      continue;
    }
    const id = image.id && !ids.has(image.id) ? image.id : `mood-before-${items.length}-${added}`;
    ids.add(id);
    if (image.url) byUrl.set(image.url, items.length);
    items.push({
      ...image,
      id,
      kind: 'image',
      categoryId: category,
      withConcept: true,
      layout: { x: 80 + (added % 5) * 360, y: top + Math.floor(added / 5) * 300, width: 320, height: 240, zIndex: onTop + added + 1 },
    });
    added += 1;
  }
  return { ...board, items };
};

/** The story with one board. The same one when it had no other. */
export const withOneBoard = <T extends Pick<StoryBible, 'moodboard' | 'categorizedMoodboard'>>(bible: T): T => {
  if (bible.moodboard === undefined) return bible;
  const { moodboard, ...rest } = bible;
  return (Array.isArray(moodboard) && moodboard.length ? { ...rest, categorizedMoodboard: boardOf(bible) } : rest) as T;
};

/** The only way to change it. */
export const changeBoard = <T extends Pick<StoryBible, 'moodboard' | 'categorizedMoodboard'>>(bible: T, change: (board: CategorizedMoodboard) => CategorizedMoodboard): T =>
  ({ ...withOneBoard(bible), categorizedMoodboard: change(boardOf(bible)) });

/** Without these items, nor the lines that joined them. */
export const withoutItems = (board: CategorizedMoodboard, ids: ReadonlySet<string>): CategorizedMoodboard => ({
  ...board,
  items: board.items.filter((item) => !ids.has(item.id)),
  connectors: (board.connectors || []).filter((line) => !ids.has(line.from) && !ids.has(line.to)),
});

type BoardImage = MoodboardItem & { url: string };
export const imagesOf = (board: CategorizedMoodboard) => board.items.filter(isImage) as BoardImage[];
/** Those that go with the images of Concept, each once. */
export const conceptImagesOf = (board: CategorizedMoodboard) => [...new Map(imagesOf(board).filter(({ withConcept }) => withConcept === true).map((item) => [item.url, item])).values()];
