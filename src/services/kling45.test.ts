import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRunwayVideoRequest, runwayImageModes } from './runwayVideoRequest.ts';
import { estimateRunwayVideoCost } from './runwayVideoPricing.ts';
import { RUNWAY_DURATION_OPTIONS, RUNWAY_MODEL_OPTIONS } from './runwayVideoOptions.ts';
import { FILMING_SPECS, pickVideoDuration, videoModelSpec } from './videoModels.ts';
import { filmingModelFlags } from '../utils/filmingShotSettings.ts';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

test('Runway Kling 4.5 (#62): frames go as quality tiers, text as pixels, no audio switch or references', () => {
  const both = buildRunwayVideoRequest({ model: 'kling_4_5', prompt: 'A slow dolly in.', duration: 45, aspect: '16:9', startImage: IMG, endImage: IMG });
  assert.equal(both.endpoint, '/image_to_video');
  assert.equal(both.body.ratio, 'auto_1080p');
  assert.deepEqual(both.body.promptImage, [{ uri: IMG, position: 'first' }, { uri: IMG, position: 'last' }]);
  assert.equal('audio' in both.body, false, 'native audio is always on: no field');
  const text = buildRunwayVideoRequest({ model: 'kling_4_5', prompt: 'Rain on a window.', duration: 5, aspect: '9:16' });
  assert.equal(text.endpoint, '/text_to_video');
  assert.equal(text.body.ratio, '1080:1920');
  // A start frame alone may go without a prompt.
  assert.equal(buildRunwayVideoRequest({ model: 'kling_4_5', prompt: '', duration: 3, aspect: '16:9', startImage: IMG }).body.promptText, undefined);
  // The spec: "a last frame requires promptText".
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4_5', prompt: ' ', duration: 5, aspect: '16:9', startImage: IMG, endImage: IMG }), /needs a prompt to use an end frame/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4_5', prompt: 'x', duration: 46, aspect: '16:9' }), /3–45/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4_5', prompt: 'x', duration: 5, aspect: '16:9', referenceImages: [IMG] }), /reference images/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4_5', prompt: 'x', duration: 5, aspect: '16:9', endImage: IMG }), /start frame/);
  assert.equal(runwayImageModes('kling_4_5'), 'start-only');
});

test('Runway Kling 4.5 price: 24.6 credits a second at 1080p, 74-credit minimum', () => {
  assert.equal(estimateRunwayVideoCost('kling_4_5', '1080p', 3)?.credits, 74);
  assert.equal(estimateRunwayVideoCost('kling_4_5', '1080p', 10)?.credits, 246);
  assert.equal(estimateRunwayVideoCost('kling_4_5', '1080p', 45)?.credits, 1107);
});

test('Kling 4.5 is offered on Runway and on fal', () => {
  assert.ok(RUNWAY_MODEL_OPTIONS.some((option) => option.id === 'runway-kling45' && option.label === 'Runway Kling 4.5'));
  assert.equal(RUNWAY_DURATION_OPTIONS['runway-kling45'].options.at(-1), 45);
  const spec = videoModelSpec('kling-4.5-fal');
  assert.ok(spec?.request?.paths);
  const fal = spec.request;
  assert.equal(fal.paths?.image, 'kling/v4.5-preview/image-to-video');
  assert.equal(fal.paths?.text, 'kling/v4.5-preview/text-to-video');
  assert.equal(fal.imageField, 'start_image_url');
  assert.equal(fal.endField, 'end_image_url');
  assert.equal(fal.audioField, undefined, 'fal has no audio field for it');
  assert.equal(fal.durationAsString, undefined, 'duration is an integer');
  assert.deepEqual(fal.resolutions, ['1080p']);
  assert.equal(pickVideoDuration(spec, 2), 3);
  assert.equal(pickVideoDuration(spec, 60), 45);
});

test('Filming says the end frame is sent for every model that sends one (Kling 4.5 Preview)', () => {
  assert.equal(filmingModelFlags('kling-4.5-fal').usesEndFrame, true);
  for (const spec of FILMING_SPECS) assert.equal(filmingModelFlags(spec.id).usesEndFrame, Boolean(spec.end), spec.id);
});
