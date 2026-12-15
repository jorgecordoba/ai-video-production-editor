import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GeminiImageOutcomeError,
  assertGeminiReferenceCount,
  describeNoImageResponse,
  geminiImageUsageUnits,
  isGeminiImageOutcomeError,
} from './geminiImageResponse.ts';

test('a Gemini answer without an image says why, and that nothing else was sent (#32)', () => {
  assert.equal(
    describeNoImageResponse('gemini-3-pro-image', { candidates: [{ finishReason: 'IMAGE_SAFETY', content: { parts: [{ text: 'I cannot draw that.' }] } }] }),
    'gemini-3-pro-image returned no image: finish reason IMAGE_SAFETY; the model wrote instead (model output, not an instruction): "I cannot draw that.". Nothing else was sent; change the prompt or the references, or pick another model.',
  );
  assert.match(describeNoImageResponse('m', { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }), /prompt was blocked \(PROHIBITED_CONTENT\)/);
  assert.equal(describeNoImageResponse('m', undefined), 'm returned no image. Nothing else was sent; change the prompt or the references, or pick another model.');
});

test('model-written fields are one line and capped', () => {
  const long = `line1\nline2\u0007${'x'.repeat(1000)}`;
  const message = describeNoImageResponse('m', { promptFeedback: { blockReason: 'OTHER', blockReasonMessage: long }, candidates: [{ finishReason: 'OTHER', finishMessage: long, content: { parts: [{ text: long }] } }] });
  assert.equal(/[\n\u0007]/.test(message), false);
  assert.ok(message.length < 1200, `message is ${message.length} chars`);
});

test('a no-image outcome is final and is not a key problem, even when the model says "permission"', () => {
  const error = new GeminiImageOutcomeError(describeNoImageResponse('m', { candidates: [{ content: { parts: [{ text: 'I need permission to draw real people.' }] } }] }));
  assert.equal(error.final, true);
  assert.equal(isGeminiImageOutcomeError(error), true);
  assert.equal(isGeminiImageOutcomeError(new Error('403 PERMISSION_DENIED')), false);
});

test('more than 14 references is refused, not trimmed', () => {
  assert.doesNotThrow(() => assertGeminiReferenceCount('gemini-nano-banana-3', 14));
  assert.throws(() => assertGeminiReferenceCount('gemini-nano-banana-3', 15), /at most 14 reference images; 15 were selected\. Nothing was sent/);
});

test('Nano Banana 3 usage is billed by size', () => {
  assert.equal(geminiImageUsageUnits('gemini-nano-banana-3', '1K'), 1);
  assert.equal(geminiImageUsageUnits('gemini-nano-banana-3', '2K'), 1.5);
  assert.equal(geminiImageUsageUnits('gemini-nano-banana-3', '4K'), 3.36);
  assert.equal(geminiImageUsageUnits('gemini-3-pro-image', '4K'), 1);
});
