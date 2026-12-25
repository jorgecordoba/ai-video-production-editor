import assert from 'node:assert/strict';
import test from 'node:test';
import { readIncomingUpdate } from './incomingUpdate.ts';

test('an update that cannot be read is still incoming, so autosave does not overwrite it (#20)', async () => {
  assert.deepEqual(await readIncomingUpdate(async () => ({ collaboration: { lastModifiedBy: 'Ana', lastModifiedAt: '2026-01-01' } })),
    { message: 'Incoming update detected.', incoming: { by: 'Ana', at: '2026-01-01' } });
  const refused = await readIncomingUpdate(async () => { throw new Error('This project points to other computers (nas).'); });
  assert.deepEqual(refused, { message: 'Incoming update detected. This project points to other computers (nas).', incoming: {} });
});
