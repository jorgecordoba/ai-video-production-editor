import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProjectLocks, shotAlreadyFilmingMessage } from './projectLocks.ts';

test('what is being made cannot be claimed again until it is let go (review 6, M2)', () => {
  const locks = createProjectLocks({ current: () => 1, isOpen: (project) => project === 1 });
  const release = locks.claim('film:3');
  assert.ok(release);
  assert.equal(locks.claim('film:3'), null, 'a double click before the next render is refused');
  assert.ok(locks.claim('film:4'), 'other shots are not blocked');
  release();
  release();
  assert.equal(locks.has('film:3'), false);
  assert.ok(locks.claim('film:3'));
  assert.match(shotAlreadyFilmingMessage('3'), /already being filmed/);
});

test('a lock is of its project: another one is free, and the first is still held on the way back (#113)', () => {
  const folders = ['/a', '/b', '/a'];
  let session = 0;
  const locks = createProjectLocks({ current: () => session, isOpen: (project) => folders[project] === folders[session] });
  const releaseA = locks.claim('film:1');
  session = 1;
  const releaseB = locks.claim('film:1');
  assert.ok(releaseB, 'shot 1 of the other project');
  session = 2;
  assert.equal(locks.claim('film:1'), null, 'back in the first one, whose shot is still being filmed');
  releaseB();
  assert.equal(locks.has('film:1'), true, 'the end of the other project\'s work does not free it');
  releaseA!();
  assert.ok(locks.claim('film:1'));
});
