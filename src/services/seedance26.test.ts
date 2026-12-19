import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRunwayVideoRequest, runwayImageModes } from './runwayVideoRequest.ts';
import { estimateRunwayVideoCost } from './runwayVideoPricing.ts';
import { RUNWAY_DURATION_OPTIONS, RUNWAY_MODEL_OPTIONS, runwayHasDraft } from './runwayVideoOptions.ts';
import { audioReferenceLimitText } from '../utils/audioReferences.ts';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

test('Runway Seedance 2.6 (#61): Seedance 2.5 request shape at 720p–4K, no draft, no 480p', () => {
  const text = buildRunwayVideoRequest({ model: 'seedance2_6', prompt: 'Rain on a window.', duration: 30, aspect: '9:16', resolution: '4k' });
  assert.equal(text.endpoint, '/text_to_video');
  assert.equal(text.body.ratio, '2160:3840');
  const frames = buildRunwayVideoRequest({ model: 'seedance2_6', prompt: '', duration: 4, aspect: '16:9', startImage: IMG, endImage: IMG });
  assert.equal(frames.endpoint, '/image_to_video');
  assert.equal(frames.body.ratio, '1280:720');
  assert.deepEqual(frames.body.promptImage, [{ uri: IMG, position: 'first' }, { uri: IMG, position: 'last' }]);
  const refs = buildRunwayVideoRequest({ model: 'seedance2_6', prompt: 'The two of them meet.', duration: 5, aspect: '16:9', resolution: '1080p', referenceImages: [IMG, IMG] });
  assert.equal(refs.endpoint, '/text_to_video');
  assert.equal((refs.body.references as unknown[]).length, 2);
  assert.equal(refs.body.ratio, '1920:1080');
  assert.throws(() => buildRunwayVideoRequest({ model: 'seedance2_6', prompt: 'x', duration: 5, aspect: '16:9', resolution: '480p' }), /480p/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'seedance2_6', prompt: 'x', duration: 31, aspect: '16:9' }), /4–30/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'seedance2_6', prompt: 'x', duration: 5, aspect: '16:9', draft: true }), /no draft mode/);
  assert.equal(runwayHasDraft('runway-seedance26'), false);
  assert.equal(runwayImageModes('seedance2_6'), runwayImageModes('seedance2_5'));
  assert.match(audioReferenceLimitText('seedance2_6') || '', /10/);
});

test('Runway Seedance 2.6 price: 32/72/117 credits a second, 128-credit minimum', () => {
  assert.equal(estimateRunwayVideoCost('seedance2_6', '720p', 4)?.credits, 128);
  assert.equal(estimateRunwayVideoCost('seedance2_6', '720p', 2)?.credits, 128, '64 < 128 minimum');
  assert.equal(estimateRunwayVideoCost('seedance2_6', '720p', 5)?.credits, 160);
  assert.equal(estimateRunwayVideoCost('seedance2_6', '1080p', 10)?.credits, 720);
  assert.equal(estimateRunwayVideoCost('seedance2_6', '4k', 5)?.credits, 585);
});

test('Runway Seedance 2.6 is offered in the pickers with 4–30 s', () => {
  const option = RUNWAY_MODEL_OPTIONS.find((o) => o.id === 'runway-seedance26');
  assert.equal(option?.label, 'Runway Seedance 2.6');
  const { options } = RUNWAY_DURATION_OPTIONS['runway-seedance26'];
  assert.deepEqual([options[0], options.at(-1)], [4, 30]);
});
