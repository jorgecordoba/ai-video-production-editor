import assert from 'node:assert/strict';
import test from 'node:test';
import { connectWithKey } from './httpAdapter.ts';

const storageWith = (kept: string | null) => { let value = kept; return { getItem: () => value, setItem: (_name: string, next: string) => { value = next; }, now: () => value }; };
const server = (good: string) => async (key: string) => { if (key !== good) throw Object.assign(new Error('no session'), { status: 401 }); return key; };

test('a key made up by a website does not take the place of the one of this browser (#274)', async () => {
  const storage = storageWith('good');
  assert.equal(await connectWithKey('made-up', storage, server('good')), 'good');
  assert.equal(storage.now(), 'good');
});

test('a new key that the server accepts is kept, for the other tabs too', async () => {
  const storage = storageWith('old');
  assert.equal(await connectWithKey('new', storage, server('new')), 'new');
  assert.equal(storage.now(), 'new');
  const empty = storageWith(null);
  await assert.rejects(connectWithKey('made-up', empty, server('good')), /no session/);
  assert.equal(empty.now(), null);
  // A server that does not answer says nothing of the key.
  await assert.rejects(connectWithKey('new', storageWith('old'), async () => { throw new Error('does not answer'); }), /does not answer/);
});
