import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSavedPrices, priceUpdateMessage, updatePricesOnStart, type PriceUpdateStatus } from './priceUpdateService.ts';
import { priceRow, setLivePrices } from '../utils/providerPrices.ts';

const store = new Map<string, string>();
const globals = globalThis as unknown as Record<string, unknown>;
globals.localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const nano = '$0.09 at 1K, $0.13 at 2K, $0.17 at 4K';

test('the browser version does nothing', async () => {
  globals.window = {};
  const seen: PriceUpdateStatus[] = [];
  await updatePricesOnStart((status) => seen.push(status));
  assert.deepEqual(seen, []);
});

test('on start: status, new prices saved, unread ones kept with their date, once per start', async () => {
  const old = { values: [0.07, 0.07, 0.07], date: today };
  setLivePrices(new Map([['fal:flux-3', { values: [0.05, 0.11, 0.6], date: '2026-12-30' }], ['fal:nano-banana-2', old]]));
  let calls = 0;
  globals.window = { studioBackend: { prices: { fetchPages: async () => { calls += 1; return { pages: { 'fal:fal-ai/nano-banana-2': nano }, failed: ['google'] }; } } } };
  const seen: PriceUpdateStatus[] = [];
  await updatePricesOnStart((status) => seen.push(status));
  await updatePricesOnStart((status) => seen.push(status));
  assert.equal(calls, 1);
  assert.equal(seen[0].message, 'Updating latest API prices…');
  assert.deepEqual(seen.map((status) => status.state), ['updating', 'done']);
  assert.deepEqual(priceRow('fal:nano-banana-2'), { values: [0.09, 0.13, 0.17], date: today });
  assert.equal(priceRow('fal:flux-3').date, '2026-12-30');
  setLivePrices(new Map());
  loadSavedPrices();
  assert.equal(priceRow('fal:nano-banana-2').values[0], 0.09);
});

test('the message says when nothing or not everything was read', () => {
  assert.equal(priceUpdateMessage(0, 84, 0).state, 'failed');
  assert.match(priceUpdateMessage(150, 0, 2).message, /keep their last date/);
  assert.equal(priceUpdateMessage(150, 0, 0).message, 'API prices updated.');
});
