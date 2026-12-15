import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { usesOwnKeyOnly } from './hostedBilling.ts';

const handlerPath = fileURLToPath(new URL('../../api/usage/record.js', import.meta.url));
const require = createRequire(handlerPath);

type Row = Record<string, unknown>;
/** The real api/usage/record.js handler with a fake Supabase client (no network). */
const record = async (entry: Row, dryRun = false) => {
  const writes: Row[] = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => (table === 'team_members'
          ? { data: { role: 'owner' }, error: null }
          : { data: { mode: 'hosted_plan', plan_id: 'p', credit_balance_cents: 1000 }, error: null }),
        insert: async (row: Row) => { writes.push({ table, ...row }); return { error: null }; },
        upsert: async (row: Row) => { writes.push({ table, ...row }); return { error: null }; },
        update: () => query,
      };
      return query;
    },
  };
  const modulePath = require.resolve('@supabase/supabase-js');
  require.cache[modulePath] = { id: modulePath, filename: modulePath, loaded: true, exports: { createClient: () => client } } as never;
  delete require.cache[handlerPath];
  process.env.SUPABASE_URL = 'http://fake.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
  const handler = require(handlerPath);
  let status = 0;
  let payload: Row = {};
  const res = { status(code: number) { status = code; return res; }, json(value: Row) { payload = value; return res; } };
  await handler({ method: 'POST', headers: { authorization: 'Bearer fake' }, body: { teamId: 'team-1', entry, dryRun } }, res);
  return { status, payload, writes };
};

test('Runway usage on the user\'s own key is never charged to the hosted balance (review 4, #13)', async () => {
  assert.equal(usesOwnKeyOnly('runway'), true);
  assert.equal(usesOwnKeyOnly('fal'), false);
  assert.equal(usesOwnKeyOnly('machgen'), true);
  const machgen = await record({ provider: 'machgen', model: 'MiniMax-H3', kind: 'video', units: 6 });
  assert.equal(machgen.payload.billed, false, 'MachGen runs on the user\'s MGA_ key too');
  assert.deepEqual(machgen.writes, []);
  const runway = await record({ provider: 'runway', model: 'credits', kind: 'video', units: 150 });
  assert.equal(runway.status, 200);
  assert.equal(runway.payload.billed, false);
  assert.equal(runway.payload.balanceCents, 1000, 'balance untouched');
  assert.deepEqual(runway.writes, [], 'nothing written to the hosted ledger');
  const preflight = await record({ provider: 'runway', model: 'seedance2_5', kind: 'video', units: 10 }, true);
  assert.equal(preflight.payload.blocked, undefined, 'the preflight never blocks Runway');
  // A hosted provider is still charged.
  const fal = await record({ provider: 'fal', model: 'fal-ai/nano-banana-2', kind: 'image', units: 1 });
  assert.equal(fal.payload.billed, true);
  assert.ok((fal.payload.balanceCents as number) < 1000);
});

test('Nano Banana 3 at 2K and 4K is charged its list price, not rounded-up units (#32)', async () => {
  const cents = async (units: number) => {
    const { payload, writes } = await record({ provider: 'gemini', model: 'gemini-nano-banana-3', kind: 'image', units });
    assert.equal(payload.billed, true);
    const usage = writes.find((row) => row.table === 'usage_events');
    assert.equal(Number.isInteger(usage?.quantity), true, 'stored quantity stays a whole number');
    return 1000 - (payload.balanceCents as number);
  };
  assert.equal(await cents(1), 4);
  assert.equal(await cents(1.5), 6);
  assert.equal(await cents(3.36), 12);
});
