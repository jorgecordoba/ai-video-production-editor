import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPaidTaskGuard } from './paidTaskGuard.ts';

test('each paid job is claimed once, and one job ending does not free another (review 6, L15)', () => {
  const guard = createPaidTaskGuard<string>();
  assert.equal(guard.claim('sample:Maya'), true);
  assert.equal(guard.claim('test'), true);
  assert.equal(guard.claim('sample:Maya'), false, 'the running sample cannot be paid again');
  guard.release('test');
  assert.equal(guard.has('sample:Maya'), true, 'the test line ending leaves the sample running');
  assert.equal(guard.claim('sample:Maya'), false);
  assert.deepEqual(guard.list(), ['sample:Maya']);
  guard.release('sample:Maya');
  assert.equal(guard.claim('sample:Maya'), true);
});
