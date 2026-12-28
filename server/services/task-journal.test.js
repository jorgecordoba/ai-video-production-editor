const test = require('node:test');
const assert = require('node:assert/strict');
const { joinTaskJournals, writeOver } = require('./task-journal');

const task = (taskId) => ({ taskId, kind: 'video' });
const media = (id) => ({ id, type: 'image', url: `file:///${id}.png` });

test('what another window wrote stays, and what this one took off goes (#127)', () => {
  const mine = { version: 1, shots: [{ shot: 1, tasks: [task('a')] }], video: [] };
  const written = { version: 1, shots: [{ shot: 1, tasks: [task('a'), task('theirs')] }, { shot: 2, tasks: [task('ended here')] }], video: [task('v')], delivered: [{ shot: 1, urls: ['x', 'y'] }, { shot: 1, urls: ['saved'] }], media: [media('m'), media('old')] };
  const joined = joinTaskJournals(mine, written, new Set(['task a', 'task ended here', 'take 1 saved', 'media old']));
  assert.deepEqual(joined, { version: 1, shots: [{ shot: 1, tasks: [task('a'), task('theirs')] }], video: [task('v')], delivered: [{ shot: 1, urls: ['x', 'y'] }], media: [media('m')] });
  assert.deepEqual(mine.shots[0].tasks, [task('a')], 'it is not changed');
});

test('each entry is there once, and a file that makes no sense stops nothing', () => {
  assert.deepEqual(joinTaskJournals({ version: 1, shots: [], video: [task('a')] }, { shots: [{ shot: 3, tasks: [task('a')] }], video: [task('b'), task('b'), null, 7] }), { version: 1, shots: [], video: [task('a'), task('b')] });
  for (const odd of [null, [], 'x', { shots: 'x', video: { a: 1 }, media: [null], delivered: 3 }]) assert.deepEqual(joinTaskJournals({ version: 1, shots: [], video: [] }, odd), { version: 1, shots: [], video: [] });
});

test('what another window took off does not come back from one that still has it', () => {
  const list = (...ids) => ({ version: 1, shots: [{ shot: 2, tasks: ids.map(task) }], video: [], media: ids.map(media) });
  const over = (written) => writeOver(list('taken there', 'mine', 'new'), written, { known: ['task taken there', 'media taken there', 'task mine', 'media mine', 'task gone', 'media gone'], taken: ['task gone', 'media gone'] });
  const left = over(list('mine', 'gone', 'theirs'));
  assert.deepEqual(left.shots, list('mine', 'new', 'theirs').shots);
  assert.deepEqual(left.media.map(({ id }) => id), ['taken there', 'mine', 'new', 'theirs'], 'a result that was not saved may be nowhere else');
  assert.deepEqual(over(null), list('taken there', 'mine', 'new'), 'without a file nobody took anything off');
});

test('odd entries of a file from someone else are left out, and a long one is quick (#127)', () => {
  const odd = { toString: null, valueOf: null };
  const hostile = {
    shots: [{ shot: odd, tasks: [task('x')] }, { shot: 1, tasks: [{ taskId: odd, kind: 'video' }, { taskId: 'no kind' }, task('good')] }],
    video: [{ taskId: odd, kind: 'video' }], delivered: [{ shot: 1, urls: [odd, [[odd]]] }, { shot: odd, urls: ['x'] }], media: [{ id: odd, url: odd, type: 'image' }, { id: 'js', type: 'image', url: ' javascript:x' }],
  };
  assert.deepEqual(writeOver({ version: 1, shots: [], video: [task('mine')] }, hostile), { version: 1, shots: [{ shot: 1, tasks: [task('good')] }], video: [task('mine')] });
  let deep = [];
  for (let level = 0; level < 3000; level += 1) deep = [deep];
  assert.deepEqual(joinTaskJournals(null, { video: [{ ...task('a'), extra: deep }], media: [{ ...media('m'), tags: deep }] }), { version: 1, shots: [], video: [task('a')], media: [media('m')] });
  const start = Date.now();
  const many = joinTaskJournals({ version: 1, shots: [], video: [] }, { shots: Array.from({ length: 80_000 }, (_, shot) => ({ shot, tasks: [task(`t${shot}`)] })) });
  assert.equal(many.shots.length, 80_000);
  assert.ok(Date.now() - start < 3000);
});
