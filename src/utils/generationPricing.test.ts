import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BILLING_MARGIN_MULTIPLIER, estimateGenerationCost, withoutUpstreamMargin } from './generationPricing.ts';
import type { CostRate } from '../types';

const rate = (id: string, unitCost: number): CostRate => ({ id, provider: 'fal', kind: 'video', unitCost, unitLabel: 'second' });

test('no margin on top of provider prices: estimates are the rate (review 6, L10)', () => {
  assert.equal(BILLING_MARGIN_MULTIPLIER, 1);
  const estimate = estimateGenerationCost({ rates: [rate('fal-video', 0.1)], provider: 'fal', kind: 'video', units: 5 });
  assert.equal(estimate!.providerUsd, 0.5);
  assert.equal(estimate!.hostedUsd, 0.5);
});

test('saved rates still at upstream defaults lose the 2%; edited rates stay (review 6, L10)', () => {
  const defaults = [rate('a', 0.065), rate('b', 0.275), rate('c', 0.157)];
  const saved = [rate('a', 0.0663), rate('b', 0.3), rate('c', 0.16014), rate('custom', 1)];
  assert.deepEqual(withoutUpstreamMargin(saved, defaults).map((entry) => entry.unitCost), [0.065, 0.3, 0.157, 1]);
});
