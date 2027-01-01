import test from 'node:test';
import assert from 'node:assert/strict';

import { takeFollows, takePrice } from './takePrice.ts';
import { videoModelSpec } from '../services/videoModels.ts';

const priceOf = (model: string, { hasAudio = false, seconds = 5, resolution }: { hasAudio?: boolean; seconds?: number | null; resolution?: string } = {}) => {
  const spec = videoModelSpec(model)!;
  return takePrice({ spec, usdPerSecond: 0.1, seconds, follows: takeFollows(spec, hasAudio), resolution });
};

test('a take that follows a file is priced by that file (#267)', () => {
  for (const model of ['aurora-fal', 'ltx-audio-to-video']) assert.equal(takeFollows(videoModelSpec(model), false), 'audio', model);
  for (const model of ['p-video', 'ltx-2.3-pro']) assert.deepEqual([false, true].map((hasAudio) => takeFollows(videoModelSpec(model), hasAudio)), [null, 'audio'], model);
  assert.equal(takeFollows(videoModelSpec('kling-v2.6-motion-control'), false), 'video');
  assert.equal(takeFollows(videoModelSpec('wan-2.7-i2v-fal'), true), null, 'its length is sent');
  assert.deepEqual(priceOf('aurora-fal', { seconds: 600 }), { usd: 60, text: 'about US$ 60.00 (600 s, as long as its audio, list price)' });
  const unknown = priceOf('aurora-fal', { seconds: null });
  assert.equal(unknown.usd, null);
  assert.match(unknown.text, /^US\$ 0\.1 per second \(as long as its audio, whose length is not known\)$/);
});

test('a resolution above the one of the price is said, and is never the whole price (#267)', () => {
  assert.deepEqual(priceOf('seedance-2.5-i2v-fal', { resolution: '720p' }), { usd: 0.5, text: 'about US$ 0.50 (5 s, list price)' });
  assert.deepEqual(priceOf('seedance-2.5-i2v-fal', { resolution: '4k' }), { usd: null, text: 'more than US$ 0.50 (5 s; 720p price, 4K costs more)' });
  assert.equal(priceOf('ltx-2.3-pro', { resolution: '1080p' }).usd, 0.5);
  assert.equal(priceOf('ltx-2.3-pro', { resolution: '2k' }).usd, null);
  assert.equal(priceOf('ltx-2.3-pro', { resolution: '4K' }).usd, null, 'written in another way');
});

test('fal: what a take costs depends on its sound, its length and the clip it follows (#283)', async () => {
  const { videoModelRate, billsClip } = await import('../services/videoModels.ts');
  const cost = (model: string, { seconds = 5, clipSeconds, hasAudio = false, ...take }: { seconds?: number; silent?: boolean; clipSeconds?: number | null; hasAudio?: boolean } = {}) => {
    const spec = videoModelSpec(model)!;
    const withClip = clipSeconds !== undefined && billsClip(spec);
    const usdPerSecond = videoModelRate(spec, { seconds, withClip, ...take })!.unitCost;
    return takePrice({ spec, usdPerSecond, seconds, follows: takeFollows(spec, hasAudio), clipSeconds: withClip ? clipSeconds : undefined });
  };
  assert.deepEqual([6, 10].map((seconds) => cost('hailuo-2.3-fal', { seconds }).usd), [0.27, 0.56]);
  for (const model of ['kling-o3-pro-fal', 'kling-v3-pro-i2v-fal', 'kling-v3-pro-t2v-fal', 'kling-v3-std-fal']) {
    assert.ok(cost(model, { silent: true }).usd! < cost(model).usd!, `${model}: less without sound`);
  }
  assert.equal(cost('aurora-fal', { seconds: 4.2, hasAudio: true }).usd, cost('aurora-fal', { seconds: 5, hasAudio: true }).usd, 'a part of a second is a whole one');
  const grok = videoModelRate(videoModelSpec('grok-imagine-i2v-fal')!, { seconds: 5 })!.unitCost;
  assert.equal(cost('grok-imagine-i2v-fal').usd, Math.round((grok * 5 + 0.002) * 1e5) / 1e5, 'and its image');
  for (const model of ['seedance-2.0-omni-fal', 'seedance-2.5-omni-fal']) {
    const followed = cost(model, { clipSeconds: 3 });
    assert.match(followed.text, /\+ 3 s of reference video/);
    const perSecond = videoModelRate(videoModelSpec(model)!, { withClip: true })!.unitCost;
    assert.ok(Math.abs(followed.usd! - perSecond * 8) < 1e-4, model);
    assert.equal(cost(model, { clipSeconds: null }).usd, null, 'never a whole price while a length is missing');
  }
});
