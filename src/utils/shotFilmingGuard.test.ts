import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShotFilmingGuard, shotAlreadyFilmingMessage } from './shotFilmingGuard.ts';

test('a shot being filmed cannot be claimed again until it is released (review 6, M2)', () => {
  const guard = createShotFilmingGuard();
  assert.equal(guard.claim(3), true);
  assert.equal(guard.claim(3), false, 'a double click before the next render is refused');
  assert.equal(guard.claim(4), true, 'other shots are not blocked');
  guard.release(3);
  assert.equal(guard.claim(3, true), false, 'the shot flagged as filming is refused too');
  assert.equal(guard.claim(3), true);
  assert.match(shotAlreadyFilmingMessage('3'), /already being filmed/);
});
