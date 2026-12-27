import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveId, driveText } from './cloudSyncService.ts';

test('a name cannot change a Drive search (#78)', () => {
  assert.equal(driveText("It's"), "It\\'s");
  assert.equal(driveText("x\\' or name contains '"), "x\\\\\\' or name contains \\'");
});

test('a Drive id from project.json is only an id (#78)', () => {
  assert.equal(driveId('1AbC_d-9'), '1AbC_d-9');
  for (const bad of ['a/../../about', "x' in parents or '1", 'a?alt=media', '', {}, null]) assert.throws(() => driveId(bad), /not valid/);
});
