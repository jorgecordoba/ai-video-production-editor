import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { CostRate } from '../types.ts';
import { mergeSavedCostRates, rateTitle, withProviderPrices } from './generationPricing.ts';
import { imageWorkspacePrice } from './imageWorkspacePrice.ts';
import { imagePrice, imagePriceTitle } from './imagePrices.ts';
import { BUILT_IN_PRICES_DATE, formatPriceDate, pricesVersion, ratePrice, setLivePrices, subscribePrices } from './providerPrices.ts';
import { runwayVideoCostRates } from '../services/runwayVideoPricing.ts';
import { estimateRunwayImageCost } from '../services/runwayImageRequest.ts';
import { burstCost, getBurstModel, resolveBurstParams } from '../services/burstModels.ts';

afterEach(() => setLivePrices(new Map()));
const rate = (id: string, unitCost: number, extra: Partial<CostRate> = {}): CostRate => ({ id, provider: 'fal', kind: 'image', unitCost, unitLabel: 'image', ...extra });
const DAY = '2027-02-03';

test('a price read later replaces the built-in one, with its own date', () => {
  assert.match(imagePriceTitle(imagePrice('nano', { imageSize: '1K', aspectRatio: '1:1', images: 0 })) || '', new RegExp(formatPriceDate(BUILT_IN_PRICES_DATE)));
  let told = 0;
  const stop = subscribePrices(() => { told += 1; });
  const before = pricesVersion();
  setLivePrices(new Map([['google:gemini-3.1-flash-image', { values: [0.05, 0.06, 0.07], date: DAY }]]));
  stop();
  assert.equal(told, 1);
  assert.notEqual(pricesVersion(), before);
  const price = imagePrice('nano', { imageSize: '2K', aspectRatio: '1:1', images: 0 });
  assert.equal(price?.usd, 0.06);
  assert.match(imagePriceTitle(price) || '', /Price updated on 3 Feb 2027/);
});

test('rates the user never changed follow the provider; typed ones stay', () => {
  const defaults = [rate('fal-nano-banana-2-t2i', 0.5), rate('unknown-rate', 0.2)];
  const [read, unknown] = withProviderPrices(defaults, defaults);
  assert.equal(read.unitCost, 0.08);
  assert.match(rateTitle(read) || '', /^Price updated on /);
  assert.equal(unknown.unitCost, 0.2);
  assert.match(rateTitle(unknown) || '', /not read from the provider/);
  const [typed] = withProviderPrices([rate('fal-nano-banana-2-t2i', 0.3)], defaults);
  assert.equal(typed.unitCost, 0.3);
  assert.match(rateTitle(typed) || '', /saved in this project/);
  // Typed, and by chance the same as the app's old default.
  assert.equal(withProviderPrices([rate('fal-nano-banana-2-t2i', 0.5, { custom: true })], defaults)[0].unitCost, 0.5);
  assert.equal(defaults[0].unitCost, 0.5); // the settings themselves are not changed
});

test('Runway credits follow the page too', () => {
  setLivePrices(new Map([['runway:gen4_image', { values: [6, 9], date: DAY }]]));
  assert.equal(estimateRunwayImageCost('gen4-image-runway', '1K', '16:9', 0).credits, 6);
  assert.match(imagePriceTitle(imagePrice('gen4-image-runway', { imageSize: '1K', aspectRatio: '16:9', images: 0 })) || '', /3 Feb 2027/);
});

test('the Images window prices a request by its size and references', () => {
  const usd = (id: string, imageSize: '1K' | '2K' | '4K', images = 0) => imageWorkspacePrice(id, { imageSize, aspectRatio: '16:9', images })?.usd;
  const google = ratePrice('gemini-flash-image')!.usd;
  assert.equal(usd('gemini-flash', '1K'), google);
  assert.ok(usd('gemini-flash', '4K')! < google * 4); // it was shown as 16 times the 1K price
  assert.equal(usd('krea-3-fal-edit', '1K', 20), usd('krea-3-fal-edit', '1K', 8)); // at most 8 are sent
  assert.equal(usd('nano-banana-2-fal-edit', '2K', 3), 0.12);
  assert.equal(usd('qwen-21-fal', '1K'), undefined);
});

test('Burst Frame: the provider\'s price without sound, with its date; the app\'s estimate has none', () => {
  const kling = resolveBurstParams('kling-v3-std-fal');
  assert.equal(kling.estimatedUsd, 0.42); // 5 s × $0.084
  assert.equal(kling.priceDate, BUILT_IN_PRICES_DATE);
  assert.deepEqual(burstCost(getBurstModel('machgen-minimax-h3')!, 5), { usd: 0.2 });
  assert.equal(burstCost(getBurstModel('seedance-2.5-i2v-fal')!, 5), null);
});

test('a typed rate that looks like the old 2% margin survives reopening the project', () => {
  const defaults = [rate('gemini-pro-image', 0.134)];
  const [typed] = withProviderPrices(mergeSavedCostRates([rate('gemini-pro-image', 0.13668, { custom: true })], defaults), defaults);
  assert.equal(typed.unitCost, 0.13668);
});

test('Runway video rates in Usage & Cost follow the page, and the defaults they are compared with do not', () => {
  const plain = (usd: number) => usd;
  const before = runwayVideoCostRates(plain);
  setLivePrices(new Map([['runway:gen4.5:720p', { values: [15], date: DAY }]]));
  assert.deepEqual(runwayVideoCostRates(plain), before);
  const shown = withProviderPrices(before, before).find((entry) => entry.model === 'gen4.5');
  assert.equal(shown?.unitCost, 0.15);
  assert.match(rateTitle(shown) || '', /3 Feb 2027/);
  assert.ok(withProviderPrices(before, before).every((entry) => entry.priceDate));
});
