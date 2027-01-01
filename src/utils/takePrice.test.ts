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
  assert.deepEqual(priceOf('seedance-2.5-i2v-fal', { resolution: '4k' }), { usd: null, text: 'more than US$ 0.50 (5 s; the price at 720p, 4K costs more)' });
  assert.equal(priceOf('ltx-2.3-pro', { resolution: '1080p' }).usd, 0.5);
  assert.equal(priceOf('ltx-2.3-pro', { resolution: '2k' }).usd, null);
  assert.equal(priceOf('ltx-2.3-pro', { resolution: '4K' }).usd, null, 'written in another way');
});
