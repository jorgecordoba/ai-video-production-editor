import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateRunwayVideoCost, runwayCreditCostRates, runwayPricedResolutions, runwayVideoCostDetail, runwayVideoCostRates } from './runwayVideoPricing.ts';
import { runwayBilledInputs, RUNWAY_VIDEO_SPECS, runwayUsageModelKey, type RunwayVideoModel } from './runwayVideoRequest.ts';

test('credits per second at list price, rounded up per generation', () => {
  assert.equal(estimateRunwayVideoCost('gen4.5', '720p', 5)!.credits, 60);
  assert.equal(estimateRunwayVideoCost('kling_4', '720p', 5)!.credits, 79); // 78.5 -> 79
  assert.equal(estimateRunwayVideoCost('kling_4', '1080p', 10)!.credits, 235);
  assert.equal(estimateRunwayVideoCost('wan3', '480p', 5)!.credits, 25);
  assert.equal(estimateRunwayVideoCost('wan3_prime', '480p', 5)!.credits, 34);
  assert.equal(estimateRunwayVideoCost('wan3_prime', '1080p', 30)!.providerUsd, 8.4);
});

test('Seedance minimum and draft billing at 480p', () => {
  assert.equal(estimateRunwayVideoCost('seedance2_5', '720p', 2 * 1)!.credits, 80); // 60 < 80 minimum
  assert.equal(estimateRunwayVideoCost('seedance2_5', '1080p', 5)!.credits, 340);
  const draft = estimateRunwayVideoCost('seedance2_5', '1080p', 10, { draft: true })!;
  assert.equal(draft.credits, 200);
  assert.equal(draft.rate.model, 'seedance2_5:480p');
});

test('MiniMax H3 adds 2 credits per image', () => {
  assert.equal(estimateRunwayVideoCost('hailuo3', '768p', 6)!.credits, 60);
  assert.equal(estimateRunwayVideoCost('hailuo3', '2k', 6, { imageCount: 1 })!.credits, 92);
  assert.match(runwayVideoCostDetail('hailuo3', '768p', '6 seconds'), /plus 2 credits per start frame or reference image/);
  assert.match(runwayVideoCostDetail('hailuo3', '2k', '6 seconds'), /^Output 2K;/);
});

test('no price listed means no estimate and no UI option', () => {
  assert.equal(estimateRunwayVideoCost('kling_4_flash', '1080p', 5), null);
  assert.deepEqual(runwayPricedResolutions('kling_4_flash'), ['720p']);
  // Published later: 4K of Kling 4.0 and of HappyWan Prime (#284).
  assert.equal(estimateRunwayVideoCost('kling_4', '4k', 10)!.credits, 549);
  assert.equal(estimateRunwayVideoCost('happywan_prime', '4k', 5)!.credits, 255);
});

test('every priced resolution is one the request builder accepts', () => {
  for (const model of Object.keys(RUNWAY_VIDEO_SPECS) as RunwayVideoModel[]) {
    for (const resolution of runwayPricedResolutions(model)) {
      assert.ok(RUNWAY_VIDEO_SPECS[model].resolutions.includes(resolution), `${model} ${resolution}`);
    }
  }
});

test('dashboard rates keep the old ids and match usage keys', () => {
  const rates = runwayVideoCostRates((usd) => Number((usd * 1.02).toFixed(6)));
  const byId = new Map(rates.map((rate) => [rate.id, rate]));
  assert.equal(byId.get('runway-gen45-video')!.model, 'gen4.5');
  assert.equal(byId.get('runway-gen45-video')!.unitCost, 0.1224);
  assert.equal(byId.get('runway-seedance25-480p')!.label, 'Runway Seedance 2.5 480p / draft');
  assert.equal(byId.get('runway-seedance25-4k')!.model, 'seedance2_5:4k');
  assert.equal(byId.get('runway-kling_4-1080p')!.model, runwayUsageModelKey('kling_4', '1080p'));
  assert.equal(byId.get('runway-wan3_prime-720p')!.unitCost, Number((0.14 * 1.02).toFixed(6)));
  assert.equal(new Set(rates.map((rate) => rate.id)).size, rates.length, 'ids are unique');
});

test('charged credits are priced at $0.01 each, for every kind of Runway task', () => {
  const rates = runwayCreditCostRates((usd) => usd);
  assert.deepEqual(rates.map((rate) => [rate.model, rate.kind, rate.unitLabel, rate.unitCost]), [
    ['credits', 'video', 'credit', 0.01],
    ['credits', 'audio', 'credit', 0.01],
    ['credits', 'edit', 'credit', 0.01],
    ['credits', 'image', 'credit', 0.01],
  ]);
  assert.match(runwayVideoCostDetail('seedance2_5', '720p', '5 seconds', { draft: true }), /^Draft renders at 480p; 5 seconds/);
});

test('models added on 2026-12-13: list rates, minimums, per-image credits and Kling 3.0 audio rates', () => {
  assert.equal(estimateRunwayVideoCost('gemini_omni_flash_1.2', '360p', 2)!.credits, 6); // 4 < 6 minimum
  assert.equal(estimateRunwayVideoCost('gemini_omni_flash_1.2', '4k', 5, { imageCount: 2 })!.credits, 107);
  assert.equal(estimateRunwayVideoCost('kling_4_flash', '720p', 3)!.credits, 29); // 28.2 < 29 minimum
  assert.equal(estimateRunwayVideoCost('kling3.0_standard', '720p', 5, { audio: false })!.credits, 45);
  assert.equal(estimateRunwayVideoCost('kling3.0_standard', '720p', 5)!.credits, 65, 'audio is on unless switched off, like the request');
  const withAudio = estimateRunwayVideoCost('kling3.0_standard', '720p', 5, { audio: true })!;
  assert.equal(withAudio.credits, 65);
  assert.equal(withAudio.rate.model, 'kling3.0_standard:720p:audio');
  assert.equal(estimateRunwayVideoCost('kling3.0_pro', '1080p', 10, { audio: true })!.credits, 170);
  // Audio does not change the price of models outside RUNWAY_AUDIO_PRICED_MODELS.
  assert.equal(estimateRunwayVideoCost('seedance2', '720p', 5, { audio: true })!.rate.model, 'seedance2:720p');
  assert.equal(estimateRunwayVideoCost('seedance2_mini', '480p', 4)!.credits, 28);
  assert.equal(estimateRunwayVideoCost('seedance2', '4k', 4)!.credits, 600);
  assert.equal(estimateRunwayVideoCost('kling2.5_turbo_pro', '1080p', 10)!.credits, 120);
  assert.equal(estimateRunwayVideoCost('happywan_prime', '480p', 5)!.credits, 34);
  assert.equal(estimateRunwayVideoCost('grok_imagine_1_5', '720p', 5, { imageCount: 3 })!.credits, 83);
  assert.equal(estimateRunwayVideoCost('grok_imagine_1_5_lite', '480p', 5, { imageCount: 1 })!.credits, 11);
  assert.equal(estimateRunwayVideoCost('h3_max', '768p', 6)!.credits, 48);
  assert.equal(estimateRunwayVideoCost('seedance2_fast', '1080p', 5), null);
  assert.match(runwayVideoCostDetail('kling3.0_pro', '1080p', '5 seconds'), /audio costs more/);
  const rates = new Map(runwayVideoCostRates((usd) => usd).map((rate) => [rate.model, rate]));
  assert.equal(rates.get('kling3.0_pro:1080p:audio')!.unitCost, 0.17);
  assert.equal(rates.get('kling3.0_pro:1080p')!.unitCost, 0.12);
  assert.equal(rates.get('gemini_omni_flash_1.2:360p')!.label, 'Runway Gemini Omni Flash 1.2 360p');
});

test('Grok Imagine 1.5 bills each reference audio like an image (#284)', () => {
  assert.equal(runwayBilledInputs('grok_imagine_1_5', 2, 3), 5);
  assert.equal(runwayBilledInputs('hailuo3', 2, 3), 2);
  assert.match(runwayVideoCostDetail('grok_imagine_1_5', '720p', '5 seconds'), /reference audio/);
});
