/**
 * Review 4, #17: "Film all" checks every shot with its own model (override, else toolbar) and
 * skips one that cannot be filmed with its reason, instead of the toolbar model deciding for all.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { filmingBlocker } from './filmingShotSettings.ts';

const base = {
  modelLabel: 'Model',
  settings: { runwayImageMode: 'keyframes' as const, klingUseReferenceVideoForO3: false },
  hasVoiceover: false,
  hasStartFrame: true,
  burstReferenceCount: 0,
  burstReferenceModels: ['seedance-2.5-omni-fal'],
  hasMotionReference: false,
  canAutoResolveMotionReference: false,
};

test('an audio-driven override needs a voiceover; other shots of the batch are not blocked by it', () => {
  assert.match(filmingBlocker({ ...base, model: 'aurora-fal' }) || '', /voiceover/);
  assert.equal(filmingBlocker({ ...base, model: 'aurora-fal', hasVoiceover: true }), null);
  assert.equal(filmingBlocker({ ...base, model: 'kling-v3-pro-i2v-fal' }), null, 'a shot on an image model needs no voiceover even if the toolbar model does');
});

test('frames: image models need one, text-only models and Runway reference mode do not', () => {
  assert.match(filmingBlocker({ ...base, model: 'kling-v3-pro-i2v-fal', hasStartFrame: false }) || '', /start frame/);
  assert.equal(filmingBlocker({ ...base, model: 'grok-imagine-video', hasStartFrame: false }), null);
  assert.equal(filmingBlocker({ ...base, model: 'runway-seedance25', hasStartFrame: false, settings: { ...base.settings, runwayImageMode: 'references' }, referenceImageCount: 3 }), null);
  assert.match(filmingBlocker({ ...base, model: 'runway-seedance25', hasStartFrame: false }) || '', /start frame/, 'keyframe mode needs a frame');
});

test('a references-only Burst Frame needs a model that films from references', () => {
  const burst = { ...base, hasStartFrame: false, burstReferenceCount: 2 };
  assert.equal(filmingBlocker({ ...burst, model: 'seedance-2.5-omni-fal' }), null);
  assert.match(filmingBlocker({ ...burst, model: 'kling-v3-pro-i2v-fal' }) || '', /Burst Frame/);
});

test('motion-reference models need a reference video unless one can be found automatically', () => {
  assert.match(filmingBlocker({ ...base, model: 'kling-v2.6-motion-control' }) || '', /reference video/);
  assert.equal(filmingBlocker({ ...base, model: 'kling-v2.6-motion-control', canAutoResolveMotionReference: true }), null);
  assert.equal(filmingBlocker({ ...base, model: 'kling-o3-pro-fal' }), null);
  assert.match(filmingBlocker({ ...base, model: 'kling-o3-pro-fal', settings: { ...base.settings, klingUseReferenceVideoForO3: true } }) || '', /reference video/);
});

test('Veo is skipped with its reason when Google models do not run through Replicate (review 4, L9)', () => {
  assert.match(filmingBlocker({ ...base, model: 'veo-3.1-fast-generate-preview', veoUnavailable: true }) || '', /Replicate/);
  assert.equal(filmingBlocker({ ...base, model: 'veo-3.1-fast-generate-preview', veoUnavailable: false }), null);
  assert.equal(filmingBlocker({ ...base, model: 'kling-v3-pro-i2v-fal', veoUnavailable: true }), null);
});

test('a Runway model filming from references needs a frame or a reference image (review 6, L7)', () => {
  const refs = { ...base, settings: { ...base.settings, runwayImageMode: 'references' as const }, hasStartFrame: false };
  assert.equal(filmingBlocker({ ...refs, model: 'runway-kling4', referenceImageCount: 0 }), 'no storyboard frame and no reference images');
  assert.equal(filmingBlocker({ ...refs, model: 'runway-seedance25', referenceImageCount: 0 }), 'no storyboard frame and no reference images');
  assert.equal(filmingBlocker({ ...refs, model: 'runway-hailuo3', referenceImageCount: 2 }), null);
  assert.equal(filmingBlocker({ ...refs, model: 'runway-kling4', hasStartFrame: true, referenceImageCount: 0 }), null);
  assert.equal(filmingBlocker({ ...refs, model: 'seedance-2.5-t2v-fal', referenceImageCount: 0 }), null, 'a text-to-video model is not blocked');
});
