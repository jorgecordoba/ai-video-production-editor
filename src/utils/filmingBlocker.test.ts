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
  assert.equal(filmingBlocker({ ...base, model: 'runway-seedance25', hasStartFrame: false, settings: { ...base.settings, runwayImageMode: 'references' } }), null);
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

test('Gemini Omni Flash (#22): films from text alone, takes an end frame, offers its own options', async () => {
  const { filmingModelFlags, filmingSettingControls, mergeFilmingSettings } = await import('./filmingShotSettings.ts');
  assert.equal(filmingBlocker({ ...base, model: 'gemini-omni-1.2-flash', hasStartFrame: false }), null);
  const flags = filmingModelFlags('gemini-omni-1.2-flash');
  assert.equal(flags.usesEndFrame, true);
  assert.equal(flags.usesStartFrame, true);
  assert.equal(flags.referenceImageLimit, 6, 'reference images (#71), frames included');
  assert.equal(filmingBlocker({ ...base, model: 'gemini-omni-1.2-flash', hasStartFrame: false, burstReferenceCount: 2 }), null, 'a references-only Burst Frame films');
  assert.equal(flags.filmsFromEndFrameAlone, false);
  assert.deepEqual(filmingSettingControls('gemini-omni-1.2-flash').map((control) => control.key), ['geminiOmniAspectRatio', 'geminiOmniResolution']);
  const merged = mergeFilmingSettings({ videoModel: 'auto', geminiOmniResolution: '720p' } as never, { geminiOmniResolution: '4k' });
  assert.equal(merged.geminiOmniResolution, '4k');
  assert.equal(mergeFilmingSettings({ videoModel: 'auto', geminiOmniResolution: '720p' } as never, { geminiOmniResolution: '2k' as never }).geminiOmniResolution, '720p', 'a stale value never overrides');
  const sizes = { videoModel: 'auto', ltxResolution: '1080p', pVideoResolution: '720p' } as never;
  assert.deepEqual(mergeFilmingSettings(sizes, { ltxResolution: '4K', pVideoResolution: '1080P' } as never), sizes);
  assert.equal(mergeFilmingSettings(sizes, { ltxResolution: '4k' }).ltxResolution, '4k');
});
