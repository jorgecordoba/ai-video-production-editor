import assert from 'node:assert/strict';
import test from 'node:test';
import { markUnopenedPaths, restoreUnopenedPaths } from './unopenedPaths.ts';
import { mapReferenceImages, mapStoryBibleImages } from './projectImages.ts';

test('every field that names a file keeps its text, also where the whole entry is left out (#181)', () => {
  const file = () => ({
    reference: { id: 'r', name: 'Maya', characterSheetUrl: '/s/sheet.png', characterSheetVersions: ['media/a.png', '/s/sheet.png'], ageVariants: [{ id: 'a', imageUrl: '../old.png', imageVersions: ['../old.png'] }], creature: { clayUrl: 'C:\\clay.png' }, multiAngleMeta: [{ label: 'left', url: '/s/left.png' }, { label: 'right', url: 'media/right.png' }] },
    bible: { styleReferences: [{ id: 's', label: 'Noir', url: '/s/noir.png' }, { id: 't', label: 'Dawn', url: 'media/dawn.png' }], extraAssets: { assets: [{ id: 'x', name: 'Poster', imageUrl: '/s/poster.png' }] } },
  });
  const project = file();
  const found = markUnopenedPaths(project);
  assert.deepEqual(new Set(found), new Set(['/s/sheet.png', '../old.png', 'C:\\clay.png', '/s/left.png', '/s/noir.png', '/s/poster.png']));
  // What opening does: a path that leaves the folder is no image.
  const open = (url: string) => (found.includes(url) ? null : url);
  const opened = { reference: mapReferenceImages(project.reference as never, open), bible: mapStoryBibleImages(project.bible as never, open) };
  const saved = restoreUnopenedPaths(opened) as unknown as ReturnType<typeof file>;
  const urls = (list: Array<{ url: string }>) => list.map(({ url }) => url).sort();
  assert.deepEqual(urls(saved.reference.multiAngleMeta), ['/s/left.png', 'media/right.png']);
  assert.deepEqual(urls(saved.bible.styleReferences), ['/s/noir.png', 'media/dawn.png']);
  assert.deepEqual([saved.reference.characterSheetVersions, saved.reference.ageVariants[0].imageUrl, saved.reference.creature.clayUrl, saved.bible.extraAssets.assets[0].imageUrl], [['media/a.png', '/s/sheet.png'], '../old.png', 'C:\\clay.png', '/s/poster.png']);
});

test('an entry that found its file in another place is not there twice', () => {
  const item = { multiAngleMeta: [{ label: 'left', url: '/s/left.png' }] };
  markUnopenedPaths(item);
  const opened = { ...item, multiAngleMeta: item.multiAngleMeta.map((entry) => ({ ...entry, url: 'media/left.png' })) };
  assert.equal((restoreUnopenedPaths(opened) as typeof item).multiAngleMeta.length, 1);
});

test('a project cannot hide anything else in what was kept', () => {
  const item = JSON.parse('{"id":"s","unopenedPaths":{"filmingReferences":[{"id":"x","url":"https://example.com/a.png"}],"prompt":"hidden","path":"HTTPS://example.com/../a.png","styleReferences":[{"url":"https://example.com/b.png"},{"path":"/x","url":"https://example.com/c.png"}],"__proto__":["x"],"imagePath":"/real.png"}}');
  assert.deepEqual(markUnopenedPaths(item), []);
  assert.deepEqual(restoreUnopenedPaths(item), { id: 's', imagePath: '/real.png' });
  const unmarked = JSON.parse('{"id":"s","unopenedPaths":{"__proto__":["x"],"shotPrompts":[1]}}');
  const saved = restoreUnopenedPaths(unmarked);
  assert.deepEqual([Object.getPrototypeOf(saved), Object.keys(saved)], [Object.prototype, ['id']]);
});
