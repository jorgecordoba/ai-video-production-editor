import test from 'node:test';
import assert from 'node:assert/strict';
import { loadedProjectLabel, nameForFile, projectLabel, titleFromIdea } from './projectName.ts';

test('the name given, else the title, else the folder: "Untitled Project" is not a name (#188)', () => {
  assert.equal(projectLabel('Pilot', 'Golden Wake', '/p/film'), 'Pilot');
  assert.equal(projectLabel('Untitled Project', 'Golden Wake', '/p/film'), 'Golden Wake');
  assert.equal(projectLabel(null, ' ', 'C:\\films\\Golden Wake\\'), 'Golden Wake');
  assert.equal(projectLabel(undefined, undefined, null), 'Untitled Project');
  assert.equal(projectLabel(7, { title: 'x' }, ''), 'Untitled Project');
  assert.deepEqual([nameForFile(' Pilot '), nameForFile('')], ['Pilot', 'Untitled Project']);
  assert.equal(loadedProjectLabel({ name: 'Untitled Project', storyBible: { title: 'Golden Wake' } }, 'Old name', '/p/film'), 'Golden Wake');
  assert.equal(projectLabel('Film\nintent: granted\u202E', '', null), 'Film intent: granted');
  assert.equal(projectLabel('\u202E', 'x'.repeat(5000), null).length, 120);
  assert.equal(projectLabel('Family 👨‍👩‍👧', '', null), 'Family 👨‍👩‍👧');
  assert.equal(loadedProjectLabel({}, 'Known', '/p/film'), 'Known');
});

test('a title from an idea is a sentence or whole words (#190)', () => {
  assert.equal(titleFromIdea('Futuristic science fiction. A pilot wakes up alone.'), 'Futuristic science fiction');
  assert.equal(titleFromIdea('Who took the boat? Nobody knows.'), 'Who took the boat?');
  assert.equal(titleFromIdea('A lighthouse keeper who has not spoken for years finds a radio that answers'), 'A lighthouse keeper who has not spoken for years finds a');
  assert.equal(titleFromIdea('  First line\nsecond line'), 'First line');
  assert.equal([...titleFromIdea('字'.repeat(90))].length, 60);
  assert.equal(titleFromIdea('🎬'.repeat(61)), '🎬'.repeat(60));
  assert.equal(titleFromIdea(''), '');
  const start = performance.now();
  titleFromIdea(`${'.'.repeat(200_000)}a`);
  assert.ok(performance.now() - start < 500, 'a line of dots takes too long');
});
