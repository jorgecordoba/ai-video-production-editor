import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateRunwayImageCost, runwayImageOutputLabel, runwayImageRatio, runwayImageRequestProblem, runwayImageSizeFor } from './runwayImageRequest.ts';

test('runwayImageRatio picks the closest shape in the size (#34)', () => {
  assert.equal(runwayImageRatio('seedream-v55-runway', '2K', '16:9'), '2816:1584');
  assert.equal(runwayImageRatio('seedream-v55-runway', '1K', '2.39:1'), '1568:672');
  assert.equal(runwayImageRatio('gen4-image-runway', '2K', '16:9'), '1920:1080');
  assert.equal(runwayImageRatio('gen4-image-runway', '1K', '1:1'), '720:720');
  assert.equal(runwayImageRatio('nano-banana-21-runway', '4K', '1:1'), '4096:4096');
});

test('runwayImageSizeFor falls back to the largest size the model is priced for (#34)', () => {
  assert.equal(runwayImageSizeFor('seedream-v55-runway', '4K'), '2K');
  assert.equal(runwayImageSizeFor('gen4-image-runway', '4K'), '2K');
  assert.equal(runwayImageSizeFor('nano-banana-21-runway', '4K'), '4K');
  assert.match(runwayImageOutputLabel('gen4-image-runway', '4K', '16:9'), /^1080p \(4K is not offered by this model\), ratio 1920:1080$/);
});

test('estimateRunwayImageCost follows Runway\'s price list (#34)', () => {
  // seedream5.5: perImage + 0.8 per reference, rounded up per request.
  assert.equal(estimateRunwayImageCost('seedream-v55-runway', '2K', '16:9', 2).credits, 6);
  assert.equal(estimateRunwayImageCost('seedream-v55-runway', '1K', '16:9', 0).credits, 2);
  assert.equal(estimateRunwayImageCost('seedream-v55-runway', '1K', '16:9', 3).credits, 5);
  assert.equal(estimateRunwayImageCost('nano-banana-21-runway', '4K', '16:9', 5).credits, 12);
  assert.equal(estimateRunwayImageCost('gemini-3-pro-runway', '2K', '16:9', 0).credits, 20);
  assert.equal(estimateRunwayImageCost('gemini-31-flash-runway', '1K', '16:9', 0).credits, 7);
  assert.equal(estimateRunwayImageCost('gen4-image-turbo-runway', '2K', '16:9', 1).credits, 2);
  const gptSquare = estimateRunwayImageCost('gpt-image-26-flare-runway', '2K', '1:1', 2);
  assert.equal(gptSquare.credits, 18);
  const gptWide = estimateRunwayImageCost('gpt-image-26-sunburst-runway', '1K', '16:9', 0);
  assert.deepEqual([gptWide.credits, gptWide.label], [5, '5 Runway credits (≈ $0.05)']);
  assert.deepEqual(['21:9', '3:2', '3:4', '5:4', '9:16'].map((aspect) => estimateRunwayImageCost('gpt-image-26-sunburst-runway', '4K', aspect, 0).credits), [7, 13, 14, 15, 11]);
  // References over the model's limit are not sent, so not priced.
  assert.equal(estimateRunwayImageCost('seedream-v55-runway', '1K', '1:1', 20).credits, 10);
});

test('runwayImageRequestProblem: what the review blocks before Generate (#34)', () => {
  assert.match(runwayImageRequestProblem({ model: 'gen4-image-turbo-runway', prompt: 'A pier', referenceCount: 0 }) || '', /at least 1 reference image/);
  assert.equal(runwayImageRequestProblem({ model: 'gen4-image-turbo-runway', prompt: 'A pier', referenceCount: 1 }), null);
  assert.match(runwayImageRequestProblem({ model: 'gen4-image-runway', prompt: 'x'.repeat(1001), referenceCount: 0 }) || '', /up to 1000 characters; this text has 1001/);
});
