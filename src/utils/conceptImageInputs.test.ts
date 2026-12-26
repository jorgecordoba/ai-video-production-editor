import test from 'node:test';
import assert from 'node:assert/strict';
import { imagePrice } from './imagePrices.ts';
import { conceptBatchSummary, conceptInputProblem, conceptSentInputs } from './conceptImageInputs.ts';

const mood = ['m1', 'm2', 'm3', 'm4', 'm5'];

test('Nano Banana sends the base and the whole moodboard; without the base only the moodboard', () => {
  assert.deepEqual(conceptSentInputs('nano-3', 'base', mood), ['base', ...mood]);
  assert.deepEqual(conceptSentInputs('nano-3', undefined, mood), mood);
});

test('text-only models send no image', () => {
  for (const model of ['imagen', 'flux', 'gpt-image-1.5', 'midjourney']) assert.deepEqual(conceptSentInputs(model, 'base', mood), []);
  assert.deepEqual(conceptSentInputs('anything', 'base', mood, { textOnly: true }), []);
});

test('limits: first N, one image, base only, Runway', () => {
  assert.deepEqual(conceptSentInputs('gpt-image-2-fal', 'base', mood), ['base', 'm1', 'm2', 'm3']);
  assert.deepEqual(conceptSentInputs('flux-klein', undefined, mood), ['m1']);
  assert.deepEqual(conceptSentInputs('qwen', 'base', mood), ['base']);
  assert.deepEqual(conceptSentInputs('qwen-multiangle', undefined, mood), []);
  assert.deepEqual(conceptSentInputs('local-x', 'base', mood, { isLocal: true }), ['base']);
  assert.deepEqual(conceptSentInputs('gen4-image', 'base', mood, { runwayMax: 3 }), ['base', 'm1', 'm2']);
});

// Security Alt review: these three were listed as sending every image.
test('Qwen Image 2.1 sends up to 10, FLUX.2 dev (MachGen) up to 4, HiDream none', () => {
  const many = Array.from({ length: 12 }, (_, i) => `m${i}`);
  assert.equal(conceptSentInputs('qwen-image-21-fal', 'base', many).length, 10);
  assert.deepEqual(conceptSentInputs('machgen-flux2-dev', 'base', mood), ['base', 'm1', 'm2', 'm3']);
  assert.deepEqual(conceptSentInputs('machgen-hidream-o1', 'base', mood), []);
});

test('Generate All summary: one line per reference, and says which prompts the AI writes', () => {
  const summary = conceptBatchSummary([{ type: 'character', name: 'Marta', needsPrompt: true }, { type: 'prop', name: '', needsPrompt: false }], 'Nano Banana 3');
  assert.match(summary.headline, /^2 concept images will be generated with Nano Banana 3/);
  assert.match(summary.cost, /1 reference has no prompt yet/);
  assert.deepEqual(summary.lines, ['character · Marta · prompt written with AI', 'prop · Untitled']);
});

test('Generate All summary: the price per image and the total, or that there is none (#39)', () => {
  const items = [{ type: 'prop', name: 'A', needsPrompt: false }, { type: 'prop', name: 'B', needsPrompt: false }];
  const priced = conceptBatchSummary(items, 'Nano Banana 3', imagePrice('nano-3', { imageSize: '2K', aspectRatio: '1:1', images: 2 }));
  assert.equal(priced.cost, 'Cost per image: $0.0504; $0.10 in all.');
  assert.match(priced.costTitle || '', /Price updated on/);
  assert.match(conceptBatchSummary(items, 'Imagen 4', null).cost, /no price for this model/);
});

// Neon review: the services cut these lists, and some models refuse instead of cutting.
test('WAN 2.7 Image Pro sends up to 9 and Nano Banana 2.1 (fal) up to 14; refusals are named', () => {
  const many = Array.from({ length: 20 }, (_, i) => `m${i}`);
  assert.equal(conceptSentInputs('wan-2.7-image-pro', 'base', many).length, 9);
  assert.equal(conceptSentInputs('nano-banana-21-fal', 'base', many).length, 14);
  assert.match(conceptInputProblem('gpt-image-2-fal', []) || '', /needs at least one image/);
  assert.equal(conceptInputProblem('gpt-image-2-fal', ['a']), null);
  assert.match(conceptInputProblem('nano-3', conceptSentInputs('nano-3', 'base', many)) || '', /up to 14 images: untick 7/);
  assert.equal(conceptInputProblem('flux', []), null);
});
