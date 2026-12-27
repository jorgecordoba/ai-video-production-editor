import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import type { CostRate, UsageEntry, UsageRecord } from '../types.ts';
import { buildRequestsReportHtml } from '../services/reviewLogic.ts';
import { measureMedia } from './measureMedia.ts';
import { mergeSavedCostRates, withProviderPrices } from './generationPricing.ts';
import { priceRow, ratePrice, setLivePrices } from './providerPrices.ts';
import { UPSCALERS } from './upscaleRequest.ts';
import { recordUsage, subscribeUsage } from './usageTracker.ts';
import { listedFalSeedream2K, listedGeminiImage, listedImages, listedUpscale, openedUsage, priceUsage, recalculateUsage, summarizeUsage, undoRecalculation } from './usagePrice.ts';

afterEach(() => setLivePrices(new Map()));

const rate = (model: string | undefined, unitCost: number, extra: Partial<CostRate> = {}): CostRate => ({ id: `r-${model}`, provider: 'fal', kind: 'video', model, unitCost, unitLabel: 'second', priceDate: '2026-12-26', ...extra });
let next = 0;
const record = (model: string | undefined, units: number, extra: Partial<UsageRecord> = {}): UsageRecord => ({ id: `u${next += 1}`, provider: 'fal', kind: 'video', model, units, unitLabel: 'second', createdAt: '2026-12-27T00:00:00Z', ...extra });
const LEGACY = (model: string, units: number): UsageEntry => record(model, units);

test('past spending stays when a price changes; only new generations use the new one (#75)', () => {
  const before = [rate('veo', 0.15)];
  const after = [rate('veo', 0.1, { priceDate: '2027-01-15' })];
  const saved = [priceUsage(record('veo', 100), before)];
  assert.equal(saved[0].usd, 15);
  assert.equal(saved[0].priceDate, '2026-12-26');
  assert.equal(summarizeUsage(saved, after).usageTotal, 15);

  const both = summarizeUsage([...saved, priceUsage(record('veo', 100), after)], after);
  assert.equal(both.usageTotal, 25);
  assert.equal(both.lines[0].varies, true);
  assert.equal(both.lines[0].unitCost, 0.125);
  assert.match(both.lines[0].title || '', /26 Dec 2026[\s\S]*15 Jan 2027/);
  assert.equal(both.approximate, 0);
});

test('a price for this very request goes before the model rate, and a rate the user typed before both', () => {
  const rates = [rate(UPSCALERS.crystal, 0.05, { provider: 'replicate', kind: 'edit', unitLabel: 'image' })];
  const upscale = (width: number) => record(UPSCALERS.crystal, 1, { provider: 'replicate', kind: 'edit', unitLabel: 'image', listed: listedUpscale(UPSCALERS.crystal, { width, height: width, fps: 0, seconds: 0 }) });
  const [small, large] = [priceUsage(upscale(2000), rates), priceUsage(upscale(8000), rates)];
  assert.equal(small.usd, 0.05);
  assert.equal(large.usd, 1.6);
  assert.equal(large.exact, true);
  assert.equal('listed' in large, false, 'only the amount is kept in the project');
  assert.equal(priceUsage(upscale(8000), [{ ...rates[0], unitCost: 0.37, priceDate: 'user' }]).usd, 0.37);

  assert.equal(listedUpscale(UPSCALERS.crystal, null), null);
  assert.equal(priceUsage(record(UPSCALERS.crystal, 1, { provider: 'replicate', kind: 'edit', listed: null }), rates).usd, null, 'a size that is not known has no price');
  assert.equal(listedUpscale(UPSCALERS.clarity, null), undefined, 'one price per run: its rate');
  assert.equal(listedUpscale(UPSCALERS.crystalVideo, { width: 1000, height: 1000, fps: Infinity, seconds: 2 })?.usd, 0.6);
});

test('images are priced by their size, references and number', () => {
  const sizes = priceRow('google:gemini-3.1-flash-image').values;
  assert.equal(listedGeminiImage('gemini-3.1-flash-image', '4K', '16:9', 0)?.usd, sizes[2]);
  assert.equal(listedGeminiImage('gemini-unknown', '4K', '16:9', 0), undefined);
  assert.equal(listedGeminiImage('gemini-3.1-flash-image', '8K', '16:9', 0), undefined);
  const pro = priceRow('google:gemini-3-pro-image').values;
  assert.equal(listedGeminiImage('gemini-3-pro-image', '1K', '1:1', 3)?.usd, pro[0] + pro[3] * 3);
  assert.equal(listedImages('nano-banana-2-fal', { imageSize: '2K' }, 2)?.usd, 0.24);
  assert.equal(listedImages('no-such-model', {}), undefined);
});

test('no rate is "unknown", never $0 nor another model', () => {
  const rates = [rate('veo', 0.15), rate('new-model', 0, { priceDate: 'user' })];
  for (const entry of [record('other', 5), record('new-model', 5), record('veo', 0), record('veo', Number.NaN)]) {
    assert.equal(priceUsage(entry, rates).usd, null, entry.model);
  }
  assert.equal(priceUsage(record('new-model', 5), [rate('new-model', 0, { custom: true, priceDate: 'user' })]).usd, 0, 'the user typed 0');
  assert.equal(priceUsage(record('credits', 0, { unitLabel: 'credit' }), [rate('credits', 0.01)]).usd, 0, 'Runway gave the credits back');
  assert.equal(priceUsage(record('other', 5), [...rates, rate(undefined, 0.2)]).usd, 1, 'its provider\'s average');

  const summary = summarizeUsage([priceUsage(record('other', 5), rates), priceUsage(record('veo', 10), rates)], rates);
  assert.equal(summary.usageTotal, 1.5);
  assert.equal(summary.unknown, 1);
  assert.equal(summary.lines[0].unitCost, null);
});

test('older records use today\'s rate, marked as approximate', () => {
  const entries = [LEGACY('veo', 10), LEGACY('other', 5), { ...LEGACY('veo', 10), usd: 'lots' as never }, { ...LEGACY('veo', 10), usd: -3 }];
  const summary = summarizeUsage(entries, [rate('veo', 0.15)]);
  assert.equal(summary.usageTotal, 4.5);
  assert.equal(summary.approximate, 3);
  assert.equal(summary.unknown, 1);
  assert.equal(summary.lines[0].outdated, 0, 'already at today\'s rate');
  assert.match(summary.lines[0].title || '', /today's rate/);
});

test('Recalculate changes one line, only when asked, and can be undone', () => {
  const old = [rate('veo', 0.15), rate('kling', 0.1)];
  const now = [rate('veo', 0.2, { custom: true, priceDate: 'user' }), rate('kling', 0.3), rate('late', 0.5)];
  const entries = [priceUsage(record('veo', 10), old), priceUsage(record('kling', 10), old), priceUsage(record('late', 2), old), LEGACY('veo', 1)];
  const line = summarizeUsage(entries, now).lines[0];
  assert.equal(line.outdated, 1);
  assert.equal(line.cost, 1.7);
  assert.equal(line.recalculatedCost, 2.2);

  const { entries: after, changed } = recalculateUsage(entries, line.key, now);
  assert.equal(after[0].usd, 2);
  assert.equal(after[0].priceDate, 'user');
  assert.deepEqual(after.slice(1), entries.slice(1));
  assert.equal(summarizeUsage(after, now).lines[0].outdated, 0);
  assert.deepEqual(undoRecalculation([...after, LEGACY('kling', 1)], changed).slice(0, 4), entries);
  const late = summarizeUsage(entries, now).lines[2];
  assert.equal(recalculateUsage(entries, late.key, now).entries[2].usd, 1, 'an unknown price gets the rate typed later');
});

test('a typed rate follows the size and references, as the Images window shows', () => {
  const image = { id: 'gemini-flash-image', provider: 'gemini', kind: 'image', unitLabel: 'image' } as const;
  const large = record('gemini-3.1-flash-image', 1, { provider: 'gemini', kind: 'image', unitLabel: 'image', listed: listedGeminiImage('gemini-3.1-flash-image', '4K', '16:9', 0) });
  const [oneK, , fourK] = priceRow('google:gemini-3.1-flash-image').values;
  const typed = [rate('gemini-3.1-flash-image', 0.1, { ...image, custom: true, priceDate: 'user' })];
  const expected = Math.round(0.1 * (fourK / oneK) * 100000) / 100000;
  assert.ok(Math.abs((priceUsage(large, typed).usd ?? 0) - expected) < 0.0001);
  const saved = priceUsage(large, [rate('gemini-3.1-flash-image', oneK, image)]);
  assert.equal(saved.usd, fourK);
  const line = summarizeUsage([saved], typed).lines[0];
  assert.ok(Math.abs(line.recalculatedCost - expected) < 0.0001, 'and so does Recalculate');
});

test('damaged records of an opened project neither break the screen nor get a false price', () => {
  const damaged = [
    { id: 1, provider: 'fal', kind: 'video', model: 123, units: '5', unitLabel: {}, createdAt: null, usd: 2, priceDate: {}, exact: 'yes', rateUnits: 'x' },
    { provider: ['x'], kind: null, units: -1, usd: '7' },
    { ...record('veo', 10), usd: 1.5, priceDate: '2026-12-26' },
  ] as unknown as UsageEntry[];
  const entries = openedUsage(damaged);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[2], damaged[2]);
  const summary = summarizeUsage(entries, [rate('veo', 0.2)]);
  assert.equal(summary.usageTotal, 3.5);
  assert.equal(summary.unknown, 1);
  for (const line of summary.lines) for (const value of [line.provider, line.kind, line.label, line.unitLabel, line.model ?? '']) assert.equal(typeof value, 'string');
});

test('fal edits are recorded as edits, the kind of their rates', () => {
  const service = readFileSync(new URL('../services/falAiService.ts', import.meta.url), 'utf8');
  assert.match(service, /kind: \/\\\/edit\(-image\)\?\$\/\.test\(model\) \? 'edit' : 'image'/);
});

test('Recalculate keeps the price of a size, unless the user typed a rate', () => {
  const listed = { usd: 1.6, date: '2026-12-26' };
  const entry = priceUsage(record('m', 1, { listed }), [rate('m', 0.05)]);
  assert.equal(summarizeUsage([entry], [rate('m', 0.06)]).lines[0].outdated, 0);
  const typed = [rate('m', 0.5, { custom: true, priceDate: 'user' })];
  const [after] = recalculateUsage([entry], summarizeUsage([entry], typed).lines[0].key, typed).entries;
  assert.equal(after.usd, 0.5);
  assert.equal(after.exact, undefined);
});

test('the price of the request reaches the listener with the rates read last', () => {
  const seen: UsageRecord[] = [];
  const stop = subscribeUsage((entry) => seen.push(entry));
  recordUsage({ provider: 'fal', model: 'm', kind: 'image', units: 1, unitLabel: 'image', listed: { usd: 0.3 } });
  recordUsage({ provider: 'fal', model: 'm', kind: 'image', units: 1, unitLabel: 'image', listed: null });
  recordUsage({ provider: 'fal', model: 'm', kind: 'image', units: 1, unitLabel: 'image' });
  stop();
  assert.deepEqual(seen.map((entry) => entry.listed), [{ usd: 0.3 }, null, undefined]);

  const defaults = [rate('m', 0.5, { id: 'fal-nano-banana-2-t2i', kind: 'image', priceDate: undefined })];
  assert.equal(priceUsage(seen[2], withProviderPrices(defaults, defaults)).usd, 0.08);
});

test('a failure while counting never loses a paid file', () => {
  const quiet = console.error;
  console.error = () => {};
  let reached = 0;
  const stops = [subscribeUsage(() => { throw new Error('damaged rate'); }), subscribeUsage(() => { reached += 1; })];
  try {
    assert.doesNotThrow(() => recordUsage({ provider: 'fal', model: 'm', kind: 'image', units: 1, unitLabel: 'image' }));
  } finally { stops.forEach((stop) => stop()); console.error = quiet; }
  assert.equal(reached, 1);
});

test('huge amounts and many dates stay readable', () => {
  const entries = Array.from({ length: 500 }, (_, index) => ({ ...record('veo', 1), usd: 0.1, priceDate: `${2000 + index}-01-01` }));
  const summary = summarizeUsage([...entries, { ...record('veo', 1), usd: 1e304 }], [rate('veo', 0.15)]);
  assert.ok(Number.isFinite(summary.usageTotal));
  assert.ok((summary.lines[0].title || '').length < 1500);
});

test('the invoice escapes every text and amount, and its window runs no scripts', () => {
  const screen = readFileSync(new URL('../components/PricingScreen.tsx', import.meta.url), 'utf8');
  const html = screen.slice(screen.indexOf('const html = `'), screen.indexOf("window.open('', '_blank')"));
  assert.ok(html.length > 500);
  assert.match(html, /default-src 'none'/);
  const raw = [...html.matchAll(/\$\{(?!escape\()([^`]{0,40})/g)].map((match) => match[1]).filter((text) => !/^(summary\.lines|extraItems|settings\.includeSoftwareFee|totalNotes\.map|settings\.invoiceNotes \?|line\.units\.toFixed)/.test(text.trim()));
  assert.deepEqual(raw, []);
});

test('App saves the amount, and Runway or hosted accounts get the record as before', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /priceUsage\(record, effectiveCostRatesRef\.current\)/);
  assert.match(app, /const \{ listed: _listed, \.\.\.entry \} = record;/);
});

test('the Requests report, the other printed window, escapes its shots too', () => {
  const html = buildRequestsReportHtml('P', [{ type: 'shot', targetName: 'x', action: 'edit', affectedShots: ['<img src=x>'], tasks: [] } as never, { type: {}, targetName: null, action: 5, note: {}, affectedShots: [], tasks: [] } as never]);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /default-src 'none'/);
});

test('a free record next to an unknown one, and a damaged size, are told apart', () => {
  const [line] = summarizeUsage([{ ...record('m', 5), usd: 0 }, { ...record('m', 1), usd: null }], []).lines;
  assert.deepEqual([line.priced, line.unknown, line.cost], [1, 1, 0]);
  const [damaged] = openedUsage([{ ...record('veo', 2), rateUnits: 0 }]);
  assert.equal(summarizeUsage([damaged], [rate('veo', 0.5)]).usageTotal, 1);
});

test('Seedream without an aspect ratio is priced at 2K with its references', () => {
  assert.ok(Math.abs(listedFalSeedream2K('5.5', 2).usd - (0.0525 + 0.024)) < 1e-9);
  assert.equal(listedFalSeedream2K('5.0-pro', 1).usd, 0.135);
});

test('a single frame of a video is recorded with the image model it runs on', () => {
  const runtime = readFileSync(new URL('../workspaces/upscale-pro/upscaleRuntime.ts', import.meta.url), 'utf8');
  assert.match(runtime, /output: isFramePreview \? \{ \.\.\.upscaledOutput\(model\.providerModel, sourceSize, target\)/);
});

test('measuring a result never throws, also where there is no page', async () => {
  assert.equal(await measureMedia('blob:x', 'image'), null);
  assert.equal(await measureMedia('blob:x', 'video', 30), null);
});

test('an upscaled video records the seconds its window priced', () => {
  const service = readFileSync(new URL('../services/replicateService.ts', import.meta.url), 'utf8');
  assert.equal(service.match(/units: pricedSeconds\(opts\) \?\? \(duration \|\| 5\)/g)?.length, 2);
  const huge = priceUsage(record('veo', 2), [rate('veo', 1e9)]);
  assert.equal(huge.usd, null, 'an amount that would not be read back is not saved');
});

test('names every object has are not models nor rates', () => {
  for (const name of ['toString', 'constructor', '__proto__']) {
    const rates = withProviderPrices(mergeSavedCostRates([rate(name, 0.5, { id: name, priceDate: undefined })], []), []);
    assert.equal(rates[0].model, name);
    assert.equal(priceUsage(record(name, 2, { listed: { usd: 0.4 } }), rates).usd, 1);
    assert.equal(summarizeUsage([LEGACY(name, 2)], rates).usageTotal, 1);
    assert.equal(ratePrice(name), null);
    assert.equal(listedGeminiImage(name, '1K', '1:1', 0), undefined);
  }
});
