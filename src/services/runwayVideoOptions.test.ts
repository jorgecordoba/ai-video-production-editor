import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveRunwayResolution, RUNWAY_PRICING, runwayBothImagesHint, runwayReferenceCap, runwayResolutionOptions, runwaySettingsProblem, shownRunwayAspectRatio, shownRunwayResolution } from './runwayVideoOptions.ts';
import { filmingBlocker, filmingModelFlags } from '../utils/filmingShotSettings.ts';
import { getRunwayTask, runwayOutputUrl } from './runwayService.ts';

test('a resolution kept from another model shows what is sent and billed (review 5, R5-3)', () => {
  assert.equal(runwayResolutionOptions('runway-seedance25').includes('2k' as never), false, 'Seedance 2.5 has no 2K');
  const shown = shownRunwayResolution('runway-seedance25', '2k');
  assert.equal(shown, effectiveRunwayResolution('runway-seedance25', '2k'));
  assert.ok(runwayResolutionOptions('runway-seedance25').includes(shown as never), 'the shown value is one of the options');
  assert.notEqual(shown, runwayResolutionOptions('runway-seedance25')[0], 'not the first option (480p) the select used to fall back to');
  assert.equal(shownRunwayResolution('runway-seedance25', '1080p'), '1080p', 'a valid pick is shown as is');
  assert.equal(shownRunwayResolution('kling-v3-pro-i2v-fal', '2k'), '2k', 'non-Runway models are left alone');
});

test('reference cap per Runway model, mode and frames (Video workspace)', () => {
  const none = { hasStart: false, hasEnd: false };
  const start = { hasStart: true, hasEnd: false };
  assert.equal(runwayReferenceCap('veo-fast', 'references', none), null);
  assert.equal(runwayReferenceCap('runway-gen45', 'references', none), 0);
  assert.equal(runwayReferenceCap('runway-gemini-omni-flash-12', 'keyframes', none), 0);
  assert.equal(runwayReferenceCap('runway-gemini-omni-flash-12', 'references', none), 5);
  assert.equal(runwayReferenceCap('runway-gemini-omni-flash-12', 'references', start), 4, 'the start frame is the first reference');
  assert.equal(runwayReferenceCap('runway-klingo3-pro', 'keyframes', none), 0, 'Kling O3 references need a start frame');
  assert.equal(runwayReferenceCap('runway-klingo3-pro', 'keyframes', { hasStart: true, hasEnd: true }), 5, 'its 7 count the two frames');
  assert.equal(runwayReferenceCap('runway-klingo3-4k', 'keyframes', start), 6);
  assert.equal(runwayReferenceCap('runway-kling4', 'keyframes', { hasStart: true, hasEnd: true }), 8);
});

test('Filming: Kling O3 cannot film from references alone', () => {
  assert.equal(filmingModelFlags('runway-klingo3-pro').filmsFromReferencesAlone, false);
  assert.equal(filmingModelFlags('runway-kling4').filmsFromReferencesAlone, true);
  const blocker = (model: string) => filmingBlocker({
    model, modelLabel: model, settings: { runwayImageMode: 'keyframes', klingUseReferenceVideoForO3: false },
    hasVoiceover: false, hasStartFrame: false, burstReferenceCount: 0, burstReferenceModels: [],
    hasMotionReference: false, canAutoResolveMotionReference: false,
  });
  assert.equal(blocker('runway-klingo3-pro'), 'no storyboard or start frame');
  assert.equal(blocker('runway-kling4'), null);
});

test('aspect ratio sent is one the model offers; hints and default prices follow the spec', () => {
  assert.equal(shownRunwayAspectRatio('runway-h3-max', '9:16'), '16:9');
  assert.equal(shownRunwayAspectRatio('runway-kling4', '9:16'), '9:16');
  assert.match(runwayBothImagesHint('runway-klingo3-pro')!, /7 images at most, frames included.*need a start frame/);
  assert.match(runwayBothImagesHint('runway-kling4')!, /10 images at most, frames included/);
  assert.equal(runwayBothImagesHint('runway-seedance2'), null);
  assert.equal(RUNWAY_PRICING['runway-kling3-standard'].model, 'kling3.0_standard:720p:audio');
});

test('only https task outputs are kept', () => {
  assert.equal(runwayOutputUrl({ output: ['file:///etc/passwd', 'http://127.0.0.1/x', 'https://localhost/v.mp4', 'https://192.168.1.1/v.mp4', 'https://cdn.runway/v.mp4'] }), 'https://cdn.runway/v.mp4');
  assert.equal(runwayOutputUrl({ output: ['not a url'] }), undefined);
  assert.equal(runwayOutputUrl({}), undefined);
});

test('task ids from project files are checked before any request', async () => {
  await assert.rejects(getRunwayTask('..'), /Not a Runway task id/);
  await assert.rejects(getRunwayTask('a/b'), /Not a Runway task id/);
});

test('Grok Imagine 1.5 in references mode above 720p is caught before any paid step', () => {
  assert.match(runwaySettingsProblem('runway-grok15', 'references', '1080p')!, /up to 720p/);
  assert.equal(runwaySettingsProblem('runway-grok15', 'references', '720p'), null);
  assert.equal(runwaySettingsProblem('runway-grok15', 'keyframes', '1080p'), null);
  assert.equal(runwaySettingsProblem('runway-seedance2', 'references', '1080p'), null);
  assert.equal(runwaySettingsProblem('veo-fast', 'references', '1080p'), null);
});
