import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateGenerationCost, mergeSavedCostRates, withoutUpstreamMargin } from './generationPricing.ts';
import type { CostRate } from '../types';

const rate = (id: string, unitCost: number): CostRate => ({ id, provider: 'fal', kind: 'video', unitCost, unitLabel: 'second' });

test('no margin on top of provider prices: estimates are the rate (review 6, L10)', () => {
  const estimate = estimateGenerationCost({ rates: [rate('fal-video', 0.1)], provider: 'fal', kind: 'video', units: 5 });
  assert.equal(estimate!.providerUsd, 0.5);
});

test('saved rates still at upstream defaults lose the 2%; edited rates stay (review 6, L10)', () => {
  const defaults = [rate('a', 0.065), rate('b', 0.275), rate('c', 0.157)];
  const saved = [rate('a', 0.0663), rate('b', 0.3), rate('c', 0.16014), rate('custom', 1)];
  assert.deepEqual(withoutUpstreamMargin(saved, defaults).map((entry) => entry.unitCost), [0.065, 0.3, 0.157, 1]);
});

test('saved rates keep the user\'s prices, gain new default models and move retired Gemini ids (#32)', () => {
  const defaults: CostRate[] = [
    { id: 'gemini-pro-image', provider: 'gemini', model: 'gemini-3-pro-image', kind: 'image', unitCost: 0.134, unitLabel: 'image' },
    { id: 'gemini-nano-banana-3', provider: 'gemini', model: 'gemini-nano-banana-3', kind: 'image', unitCost: 0.0336, unitLabel: 'image' },
  ];
  const saved: CostRate[] = [
    { id: 'gemini-pro-image', provider: 'gemini', model: 'gemini-3-pro-image-preview', kind: 'image', unitCost: 0.2, unitLabel: 'image' },
  ];
  const merged = mergeSavedCostRates(saved, defaults);
  assert.deepEqual(merged.map((rate) => [rate.id, rate.model, rate.unitCost]), [
    ['gemini-pro-image', 'gemini-3-pro-image', 0.2],
    ['gemini-nano-banana-3', 'gemini-nano-banana-3', 0.0336],
  ]);
  const estimate = estimateGenerationCost({ rates: merged, provider: 'gemini', kind: 'image', model: 'gemini-nano-banana-3', units: 1.5 });
  assert.equal(estimate?.rate.id, 'gemini-nano-banana-3');
});

test('usage recorded under a retired Gemini id is still priced at that model\'s rate (#32)', () => {
  const rates: CostRate[] = [
    { id: 'gemini-image', provider: 'gemini', kind: 'image', unitCost: 0.065, unitLabel: 'image' },
    { id: 'gemini-pro-image', provider: 'gemini', model: 'gemini-3-pro-image', kind: 'image', unitCost: 0.134, unitLabel: 'image' },
  ];
  const estimate = estimateGenerationCost({ rates, provider: 'gemini', kind: 'image', model: 'gemini-3-pro-image-preview' });
  assert.equal(estimate?.rate.id, 'gemini-pro-image');
});

test('a model without a rate has no price, not that of another model of its provider (#281)', () => {
  const rates: CostRate[] = [{ id: 'soul', provider: 'higgsfield', model: 'soul/standard', kind: 'image', unitCost: 0.1875, unitLabel: 'image' }];
  assert.equal(estimateGenerationCost({ rates, provider: 'higgsfield', kind: 'image', model: 'soul/cinema' }), null);
  assert.equal(estimateGenerationCost({ rates, provider: 'higgsfield', kind: 'image', model: 'soul/standard' })?.providerUsd, 0.1875);
});
