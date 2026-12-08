import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANGLE_PRESERVE_INSTRUCTION, buildAngleEditPrompt } from './anglePrompt.ts';

test('angle prompt carries camera, framing, locks and the preserve rule only', () => {
  const prompt = buildAngleEditPrompt({
    cameraHint: 'Camera angle: left side view, yaw 270°, level',
    framing: ['full-body framing, keep full silhouette visible', 'single still image'],
    locks: ['scar on left cheek', ' ', 'red scarf'],
  });
  assert.equal(
    prompt,
    'use the input image as the strict reference. Camera angle: left side view, yaw 270°, level. full-body framing, keep full silhouette visible. single still image. Must keep consistent: scar on left cheek, red scarf. ' + ANGLE_PRESERVE_INSTRUCTION,
  );
});

test('angle prompt without locks has no lock line', () => {
  const prompt = buildAngleEditPrompt({ cameraHint: 'Camera angle: back view, yaw 180°, level' });
  assert.ok(!prompt.includes('Must keep consistent'));
  assert.ok(prompt.endsWith(ANGLE_PRESERVE_INSTRUCTION));
});
