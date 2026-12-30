// One moodboard (#244): the one of Script is joined to that of the side menu, with nothing lost, and each image says if it goes with Concept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boardOf, changeBoard, conceptImagesOf, imagesOf, withOneBoard, withoutItems } from './moodboards.ts';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { CategorizedMoodboard } from '../data/moodboardTypes.ts';

const layout = { x: 80, y: 80, width: 320, height: 240, zIndex: 1 };
const board = { categories: [{ id: 'light', label: 'Light' }, { id: 'uncategorized', label: 'All' }], items: [
  { id: 'a', kind: 'image', url: 'a.png', label: 'Fog', categoryId: 'light', layout }, { id: 'n', kind: 'note', text: 'Keep', categoryId: 'uncategorized', layout: { ...layout, y: 900 } },
], connectors: [{ id: 'k', from: 'a', to: 'n' }], extra: 1 } as unknown as CategorizedMoodboard;

test('the two boards become one: each image once, nothing lost, and only those of Script go with Concept', () => {
  const bible = { moodboard: [{ id: 'x', url: 'a.png', note: 'mine' }, { id: 'b', url: 'b.png', label: 'Sea' }, { id: 'n', url: 'c.png' }], categorizedMoodboard: board };
  const joined = withOneBoard(bible);
  assert.ok(!('moodboard' in joined));
  const { items, connectors } = joined.categorizedMoodboard;
  assert.deepEqual(items.map(({ url }) => url), ['a.png', undefined, 'b.png', 'c.png']);
  assert.deepEqual([(items[0] as any).note, items[0].label, items[0].categoryId, items[1].text, items[2].label], ['mine', 'Fog', 'light', 'Keep', 'Sea']);
  assert.equal(new Set(items.map(({ id }) => id)).size, 4, 'an image took the id of a note');
  assert.ok(items[2].layout!.y > 900 + 240, 'on top of what was there');
  assert.deepEqual([connectors, (joined.categorizedMoodboard as any).extra], [board.connectors, 1]);
  assert.deepEqual(conceptImagesOf(joined.categorizedMoodboard).map(({ url }) => url), ['a.png', 'b.png', 'c.png']);
  assert.deepEqual(conceptImagesOf(boardOf({ categorizedMoodboard: board })), [], 'an image of the side menu began to be sent');
  assert.equal(withOneBoard(joined), joined);
});

test('damaged boards open with what can be read', () => {
  for (const odd of [undefined, null, 'x', [], {}, { items: 'x' }, { categories: [], items: [] }]) {
    const { items, categories } = boardOf({ categorizedMoodboard: odd as never, moodboard: [null, 'x', { id: 'b', url: 'b.png' }] as never });
    assert.deepEqual([items.map(({ url }) => url), categories.some(({ id }) => id === items[0].categoryId)], [['b.png'], true]);
  }
  const holes = boardOf({ categorizedMoodboard: { ...board, items: [null, ...board.items, 7] } as never });
  assert.equal(imagesOf(holes).length, 1);
  assert.deepEqual(withOneBoard({ moodboard: 'x' as never }), {});
});

test('a big or damaged board is joined fast, and the new images have a place', () => {
  const many = Array.from({ length: 150_000 }, (_, index) => ({ id: `i${index}`, kind: 'image', url: `${index}.png`, categoryId: 'uncategorized', layout: index % 2 ? {} : { ...layout, y: 'x' } }));
  const start = performance.now();
  const { items } = boardOf({ categorizedMoodboard: { ...board, items: many } as never, moodboard: Array.from({ length: 20_000 }, (_, index) => ({ id: `m${index}`, url: `m${index}.png` })) });
  assert.ok(performance.now() - start < 3000, `${performance.now() - start} ms`);
  assert.equal(items.length, 170_000);
  assert.ok(Number.isFinite(items.at(-1)!.layout!.y));
  const odd = boardOf({ categorizedMoodboard: { ...board, connectors: [null, { id: 'k', from: 'a', to: 'n' }], items: [...board.items, { id: 'z', kind: 'image', url: 7 }] } as never });
  assert.equal(withoutItems(odd, new Set(['q'])).connectors!.length, 1);
  assert.equal(imagesOf(odd).length, 1);
  assert.ok(Array.isArray(boardOf({ categorizedMoodboard: { ...board, connectors: 'bad' } as never }).connectors));
});

test('an image of a category that was lost goes to the first one', () => {
  for (const categories of [null, [], [null, { id: 'left', name: 'Left' }]]) {
    const now = boardOf({ categorizedMoodboard: { ...board, categories, items: [{ id: 'a', kind: 'image', url: 'a.png', categoryId: 'gone' }] } as never });
    assert.deepEqual(now.items.map(({ id, categoryId }) => [id, categoryId]), [['a', now.categories[0].id]]);
  }
});

test('the first change keeps the images of the other board; removing one takes its lines', () => {
  const changed = changeBoard({ moodboard: [{ id: 'b', url: 'b.png' }] } as never, (now: CategorizedMoodboard) => ({ ...now, selectedCategoryId: 'x' })) as any;
  assert.deepEqual(changed.categorizedMoodboard.items.map(({ url }: any) => url), ['b.png']);
  assert.deepEqual(withoutItems(board, new Set(['a'])).connectors, []);
});

test('only the ticked images go with Concept; what the model does not take is said', async () => {
  const app = await startHeadlessApp({ session: 'project/session.ts', state: 'hub/state.ts', moodboard: 'hub/moodboard.ts', context: 'app/assistantContext.ts' });
  const { moodboard } = app;
  const bible = () => app.session.projectStore.now().storyBible;
  app.session.setStoryBible((prev: object) => ({ ...prev, moodboard: ['b', 'c', 'd'].map((id) => ({ id, url: `${id}.png` })), categorizedMoodboard: board }));
  const sent = () => moodboard.getMoodboardItems().map(({ id }: { id: string }) => id);
  assert.deepEqual(sent(), ['b', 'c', 'd']);
  moodboard.setMoodboardWithConcept(['b'], false);
  moodboard.setMoodboardWithConcept(['a'], true);
  assert.deepEqual(sent(), ['a', 'c', 'd']);
  assert.equal(moodboard.getMoodboardImages().length, 4);
  assert.equal(bible().moodboard, undefined);
  moodboard.handleMoodboardRemove('c');
  assert.deepEqual(sent(), ['a', 'd']);
  assert.equal(app.context.addMoodboardResearchItems([{ url: 'https://a.com/new.png', label: 'New' }], 'uncategorized', 'fog'), 1);
  assert.deepEqual(sent(), ['a', 'd'], 'an image that an agent found is sent without a tick');
  for (const [model, says] of [['nano', /^$/], ['z-image', /takes none/], ['flux-klein', /takes one image/]] as const) {
    app.state.setReferenceImageModel(model);
    assert.match(moodboard.getMoodboardLimit(), says, model);
  }
  app.state.setReferenceImageModel('nano');
  app.session.setStoryBible((prev: object) => ({ ...prev, moodboard: Array.from({ length: 15 }, (_, index) => ({ id: `x${index}`, url: `x${index}.png` })) }));
  assert.match(moodboard.getMoodboardLimit(), /up to 14 images: untick/);
});
