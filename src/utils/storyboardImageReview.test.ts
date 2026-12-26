import test from 'node:test';
import assert from 'node:assert/strict';
import { imagePrice } from './imagePrices.ts';
import {
  composeStoryboardPrompt,
  countGenerated,
  keptReferenceUrls,
  isGeminiStoryboardModel,
  previousShotChoice,
  storyboardBatchSummary,
  storyboardOutputSize,
  storyboardSentInputs,
  withoutExcludedCandidates,
  type StoryboardPromptBit,
} from './storyboardImageReview.ts';

const bits: StoryboardPromptBit[] = [
  { text: 'Maintain continuity with the previous shot', url: 'prev.png' },
  { text: 'One reference image is the establishing wide shot', url: 'wide.png' },
  { label: 'Wardrobe references', entries: [{ text: 'Ana: red coat' }, { text: 'Coat - texture', url: 'coat.png' }] },
  { label: 'Props references', entries: [{ text: 'Lamp', url: 'lamp.png' }] },
];

test('the storyboard prompt reads as before when nothing is unticked', () => {
  assert.equal(
    composeStoryboardPrompt(['noir', 'A woman at a window', '', undefined], bits),
    'noir. A woman at a window. Maintain continuity with the previous shot. One reference image is the establishing wide shot. Wardrobe references: Ana: red coat; Coat - texture.. Props references: Lamp.',
  );
});

test('unticking an image drops the sentences about it (#33)', () => {
  const text = composeStoryboardPrompt(['A woman at a window'], bits, ['prev.png', 'coat.png', 'lamp.png']);
  assert.equal(text, 'A woman at a window. One reference image is the establishing wide shot. Wardrobe references: Ana: red coat.');
  assert.doesNotMatch(text, /previous shot|Lamp|Coat - texture/);
});

test('kept references keep their order and drop repeats', () => {
  assert.deepEqual(keptReferenceUrls(['a', 'b', 'a', 'c'], ['b']), ['a', 'c']);
});

test('the previous-shot choice is saved only when it was offered', () => {
  assert.equal(previousShotChoice('prev.png', true, []), true);
  assert.equal(previousShotChoice('prev.png', true, ['prev.png']), false);
  assert.equal(previousShotChoice('prev.png', false, []), undefined);
  assert.equal(previousShotChoice(undefined, true, []), undefined);
});

test('Generate all: one summary, and failures are not counted as generated', () => {
  const summary = storyboardBatchSummary([{ shotLabel: '1', modelLabel: 'Nano Banana 3' }, { shotLabel: '2', modelLabel: 'Seedream 5.5' }], 0, true);
  assert.equal(summary.headline, '2 shots will get a new image, one paid image each.');
  assert.deepEqual(summary.lines, ['1 · Nano Banana 3', '2 · Seedream 5.5']);
  assert.match(summary.cost, /Gemini also checks each shot/);
  assert.match(storyboardBatchSummary([{ shotLabel: '1', modelLabel: 'm' }], 2, false).headline, /up to 2 extra paid images per shot/);
  assert.deepEqual(countGenerated([{ status: 'generated' }, { status: 'failed', error: 'x' }, { status: 'cancelled' }]), { generated: 1, failed: 1 });
});

test('what each model branch takes: text-only models get no image, limits cut, suffixes match (#33)', async () => {
  const { storyboardSentInputs, storyboardPromptSuffix } = await import('./storyboardImageReview.ts');
  const inputs = ['pose', 'sketch', 'r1', 'r2', 'r3', 'r4', 'r5'];
  assert.deepEqual(storyboardSentInputs('imagen', inputs, 2).sent, []);
  assert.deepEqual(storyboardSentInputs('gpt-image-2-fal', inputs, 2).sent, ['pose', 'sketch', 'r1', 'r2']);
  assert.equal(storyboardSentInputs('gpt-image-2-fal', inputs, 2).suffix, 'gpt');
  assert.deepEqual(storyboardSentInputs('nano-3', inputs, 2).sent, inputs);
  assert.deepEqual(storyboardSentInputs('flux-klein', inputs, 2).sent, ['sketch'], 'its base image is the first of the supplemental list');
  assert.deepEqual(storyboardSentInputs('flux-klein', ['r1', 'r2'], 0).sent, ['r1']);
  assert.equal(storyboardSentInputs('seedream-v55-edit-fal', [], 0).suffix, 'none');
  assert.equal(
    storyboardPromptSuffix('gpt', { inputCount: 3, hasComposition: true, poseMap: false }),
    '\n\nUse the first input image as a strict composition reference. Use the input images as references for composition, identity, wardrobe, environment, and scene continuity.',
  );
  assert.equal(storyboardPromptSuffix('qwen', { inputCount: 0, hasComposition: false, poseMap: false }), '');
});

test('storyboardSentInputs: Midjourney gets the pose map, not the sketch, and 6 images at most (#33)', () => {
  const inputs = ['pose', 'sketch', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
  const plan = storyboardSentInputs('midjourney', inputs, 2);
  assert.deepEqual(plan.sent, ['pose', 'r1', 'r2', 'r3', 'r4', 'r5']);
  assert.match(plan.limitNote || '', /pose map is sent, not the sketch/);
  assert.match(plan.limitNote || '', /up to 6/);
  assert.deepEqual(storyboardSentInputs('midjourney', ['r1', 'r2'], 0), { sent: ['r1', 'r2'], suffix: 'none', limitNote: undefined });
});

test('storyboardSentInputs: FAL Nano Banana 2.1 sends 14 images at most (#33)', () => {
  const inputs = Array.from({ length: 16 }, (_, index) => `r${index}`);
  const plan = storyboardSentInputs('nano-banana-21-fal', inputs, 0);
  assert.equal(plan.sent.length, 14);
  assert.match(plan.limitNote || '', /up to 14/);
});

test('storyboardOutputSize shows the size the request really asks for (#33)', () => {
  assert.match(storyboardOutputSize('seedream-v55-fal', '4K', false), /^2K \(/);
  assert.equal(storyboardOutputSize('seedream-v55-fal', '1K', false), '1K');
  assert.match(storyboardOutputSize('seedream-v55-edit-fal', '4K', true), /default size/);
  assert.match(storyboardOutputSize('seedream-v55-edit-fal', '4K', false), /^2K/);
  assert.equal(storyboardOutputSize('nano-3', '4K', true), '4K');
  assert.equal(isGeminiStoryboardModel('nano-3'), true);
  assert.equal(isGeminiStoryboardModel('midjourney'), false);
});

test('storyboardSentInputs: Draw Things follows the loaded model (#33)', () => {
  assert.deepEqual(storyboardSentInputs('draw-things', ['sketch', 'r1'], 1).sent, ['sketch']);
  const edit = storyboardSentInputs('draw-things', ['r1', 'r2'], 0, { drawThingsEdit: true });
  assert.deepEqual(edit.sent, ['r1']);
  assert.equal(edit.suffix, 'gpt');
  const plain = storyboardSentInputs('draw-things', ['r1'], 0);
  assert.deepEqual(plain.sent, []);
  assert.match(plain.limitNote || '', /not an edit model/);
});

test('withoutExcludedCandidates drops unticked images from the continuity fallback (#33)', () => {
  const candidates = [{ key: 'a', imageUrl: 'prev.png' }, { key: 'b', videoUrl: 'prev.mp4' }, { key: 'c', imageUrl: 'loc.png' }, { key: 'd' }];
  assert.deepEqual(withoutExcludedCandidates(candidates, ['prev.png', 'prev.mp4']).map((c) => c.key), ['c', 'd']);
  assert.equal(withoutExcludedCandidates(candidates, undefined), candidates);
});

test('storyboardSentInputs: Runway models send up to their limit, Gen-4 Turbo sends nothing without references (#34)', () => {
  const inputs = ['sketch', 'r1', 'r2', 'r3', 'r4'];
  const gen4 = storyboardSentInputs('gen4-image-runway', inputs, 1);
  assert.deepEqual(gen4.sent, ['sketch', 'r1', 'r2']);
  assert.equal(gen4.suffix, 'gpt');
  assert.match(gen4.limitNote || '', /up to 3/);
  assert.deepEqual(storyboardSentInputs('gen4-image-turbo-runway', [], 0).sent, []);
  assert.deepEqual(storyboardSentInputs('seedream-v55-runway', [], 0), { sent: [], suffix: 'none', limitNote: undefined });
  assert.match(storyboardOutputSize('gen4-image-runway', '2K', true, '16:9'), /^1080p, ratio 1920:1080$/);
});

test('storyboardBatchSummary shows Runway list prices when every shot has one (#34)', () => {
  const price = imagePrice('gen4-image-runway', { imageSize: '2K', aspectRatio: '16:9', images: 0 });
  const summary = storyboardBatchSummary([{ shotLabel: 'Shot 1', modelLabel: 'Gen-4 Image (Runway)', price }], 0, false);
  assert.deepEqual(summary.lines, ['Shot 1 · Gen-4 Image (Runway) · from 8 Runway credits (≈ $0.08)']);
  assert.match(summary.cost, /list price per image without references/);
});

test('storyboardBatchSummary shows prices and the total for other providers, and says when there is none (#39)', () => {
  const at = (model: string) => imagePrice(model, { imageSize: '1K', aspectRatio: '16:9', images: 0 });
  const line = (model: string) => ({ shotLabel: 'Shot 1', modelLabel: model, price: at(model) });
  const google = storyboardBatchSummary([line('nano'), line('nano')], 0, false);
  assert.deepEqual(google.lines, ['Shot 1 · nano · from $0.067', 'Shot 1 · nano · from $0.067']);
  assert.match(google.cost, /^From \$0\.13 in all\./);
  assert.match(google.costTitle || '', /Google's list price\. Price updated on \d{1,2} [A-Z][a-z]{2} \d{4}/);
  const auto = storyboardBatchSummary([line('auto')], 0, false);
  assert.deepEqual(auto.lines, ['Shot 1 · auto']);
  assert.match(auto.cost, /no price for this model here/);
  const local = storyboardBatchSummary([line('z-image-turbo-local')], 0, false);
  assert.deepEqual(local.lines, ['Shot 1 · z-image-turbo-local · free (runs on your computer)']);
  assert.equal(local.cost, '');
});
