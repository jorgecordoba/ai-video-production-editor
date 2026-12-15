import test from 'node:test';
import assert from 'node:assert/strict';

test('Nano Banana Pro on Replicate: one full input, no reference-dropping fallbacks (#32)', async () => {
  const { buildNanoBananaProReplicateInput, NANO_BANANA_PRO_MAX_REFERENCES } = await import('./nanoBananaProInput.ts');
  const ref = { base64: 'AAA', mimeType: 'image/png' };
  const input = buildNanoBananaProReplicateInput('a hero shot', '16:9', '4K', [ref, ref]);
  assert.deepEqual(input, {
    prompt: 'a hero shot',
    aspect_ratio: '16:9',
    resolution: '4K',
    image_input: ['data:image/png;base64,AAA', 'data:image/png;base64,AAA'],
  });
  assert.equal('image_input' in buildNanoBananaProReplicateInput('p', '1:1', '1K'), false);
  assert.throws(
    () => buildNanoBananaProReplicateInput('p', '16:9', '1K', Array(NANO_BANANA_PRO_MAX_REFERENCES + 1).fill(ref)),
    /at most 14 reference images; 15 were selected\. Nothing was sent/,
  );
});
