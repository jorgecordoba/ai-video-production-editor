import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN_PRICES } from './providerPrices.ts';
import { formatImageUsd, imagePrice, imagePriceTitle, imagesTotal, type ImagePriceRequest } from './imagePrices.ts';

const price = (model: string, request: Partial<ImagePriceRequest> = {}) => imagePrice(model, { imageSize: '1K', aspectRatio: '16:9', images: 0, ...request });
const usd = (model: string, request: Partial<ImagePriceRequest> = {}) => Number(price(model, request)?.usd?.toFixed(5));

test('the price follows the size setting', () => {
  assert.deepEqual((['1K', '2K', '4K'] as const).map((imageSize) => usd('nano-banana-2-fal', { imageSize })), [0.08, 0.12, 0.16]);
  assert.deepEqual((['1K', '2K', '4K'] as const).map((imageSize) => usd('gemini-pro', { imageSize })), [0.134, 0.134, 0.24]);
  assert.equal(price('nano')?.label, '$0.067');
});

test('the price follows the images that are sent', () => {
  assert.equal(usd('krea-3-edit-fal', { images: 0 }), 0.03);
  assert.equal(usd('krea-3-edit-fal', { images: 3 }), 0.09);
  assert.equal(usd('krea-2-large-fal'), 0.06);
  assert.equal(usd('krea-2-large-fal', { images: 1 }), 0.065);
  assert.equal(usd('flux-3-edit-fal', { images: 5 }), 0.048); // references are free
  assert.equal(usd('seedream-v55-fal', { images: 5 }), 0.03); // text only: nothing is sent
});

test('the price follows the host that runs it', () => {
  assert.equal(usd('seedream-v55-edit-fal', { images: 2, host: 'fal' }), 0.054);
  assert.equal(usd('seedream-v55-edit-fal', { images: 2, host: 'byteplus' }), 0.036);
  // Both hosts bill 2K more, also for an edit (#283).
  assert.equal(usd('seedream-v55-edit-fal', { images: 2, host: 'byteplus', imageSize: '2K' }), 0.051);
  assert.equal(usd('seedream-v55-edit-fal', { images: 2, host: 'fal', imageSize: '2K' }), 0.0765);
  assert.equal(usd('seedream-v5-pro-fal', { host: 'fal', imageSize: '2K' }), 0.135);
  assert.equal(usd('seedream-v55-fal', { host: 'byteplus' }), 0.02);
  // Seedream 5.0 Pro: the first image is free.
  assert.equal(usd('seedream-v5-pro-edit-fal', { images: 1, host: 'byteplus' }), 0.045);
  assert.equal(usd('seedream-v5-pro-edit-fal', { images: 3, host: 'byteplus' }), 0.051);
  assert.equal(usd('gemini-pro', { host: 'replicate', imageSize: '4K' }), 0.3);
  assert.equal(price('gemini-pro', { host: 'replicate' })?.source, 'Replicate');
});

test('a model without a known price returns null, never another model\'s rate', () => {
  for (const model of ['auto', 'imagen', 'grok-image', 'gpt-image-1.5', 'qwen-max-fal', 'soul-cinema-hf', 'not-a-model']) assert.equal(price(model), null, model);
  assert.equal(price('z-turbo', { lora: true }), null); // a LoRA runs on another model
});

test('local models are free', () => {
  assert.equal(price('draw-things')?.label, 'free (runs on your computer)');
  assert.equal(price('flux-3-klein-local')?.usd, 0);
});

test('approximate prices say so and do not look exact', () => {
  assert.equal(price('flux-klein', { images: 1 })?.label, 'about $0.022');
  assert.equal(price('machgen-flux2-dev', { imageSize: '4K' })?.label, 'about $0.017');
  assert.equal(formatImageUsd(0.0336), '$0.0336');
  assert.equal(formatImageUsd(0.3), '$0.30');
});

test('the hover text names the provider and the day the price was read', () => {
  assert.match(imagePriceTitle(price('nano')) || '', /^Google's list price\. Price updated on \d{1,2} [A-Z][a-z]{2} \d{4}\. Google bills the final amount\.$/);
  assert.match(imagePriceTitle(price('gen4-image-runway')) || '', /^Runway's list price\. Price updated on/);
  assert.equal(imagePriceTitle(null), undefined);
});

test('a total needs every price', () => {
  assert.equal(imagesTotal([price('nano'), price('nano'), price('nano')]), '$0.20');
  assert.equal(imagesTotal([price('nano'), null]), '');
  assert.equal(imagesTotal([price('draw-things')]), '');
  assert.equal(imagesTotal([]), '');
});

test('every built-in image price is a positive number below $1', () => {
  // The Omni row is a video price per million tokens and its tokens per second. Upscaling goes by the size, up to 200 megapixels.
  for (const [key, values] of Object.entries(BUILT_IN_PRICES)) if (!/omni|upscale/.test(key)) for (const value of values) assert.ok(value > 0 && value < 1, key);
});

test('Higgsfield: Soul at the 1080p it is asked for, Muse at one price for its two sizes', () => {
  assert.deepEqual(['soul-2-hf', 'soul-standard-hf', 'muse-image-2-hf'].map((model) => price(model)?.label), ['$0.0057', '$0.1875', '$0.02']);
  assert.equal(price('soul-2-hf')?.source, 'Higgsfield');
});
