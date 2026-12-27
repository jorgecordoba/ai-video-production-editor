import test from 'node:test';
import assert from 'node:assert/strict';
import { removeRetiredKeys, savedRetiredKeys } from './retiredKeys.ts';

test('keys of removed services are named and removed, the others stay (#106)', () => {
  const kept = new Map([['worldlabs_api_key', 'a'], ['sketchfab_token', 'b'], ['fal_api_key', 'c']]);
  const storage = { getItem: (name: string) => kept.get(name) ?? null, removeItem: (name: string) => void kept.delete(name) };
  assert.deepEqual(savedRetiredKeys(storage), ['World Labs', 'Sketchfab']);
  removeRetiredKeys(storage);
  assert.deepEqual([...kept.keys()], ['fal_api_key']);
  assert.deepEqual(savedRetiredKeys(storage), []);
});
