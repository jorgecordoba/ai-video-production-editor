import test from 'node:test';
import assert from 'node:assert/strict';
import { pickVideoDuration, videoModelSpec } from './videoModels.ts';
import { buildHiggsfieldVideoInput, higgsfieldHostsVideoModel } from './higgsfieldVideoModels.ts';

test('HappyWan is in the fal catalog with fal field names and 2–45 s', () => {
  const entry = videoModelSpec('happy-wan-fal');
  assert.ok(entry?.request?.paths);
  assert.equal(entry.request.paths.text, 'alibaba/happy-wan/text-to-video');
  assert.equal(entry.request.paths.image, 'alibaba/happy-wan/image-to-video');
  assert.equal(entry.request.imageField, 'start_image_url');
  assert.equal(entry.request.audioField?.name, 'audio');
  assert.equal(pickVideoDuration(entry, 45), 45);
  assert.equal(pickVideoDuration(entry, 60), 45);
  assert.equal(videoModelSpec('happy-wan-prime-fal')?.request?.paths?.image, 'alibaba/happy-wan/prime/image-to-video');
});

test('HappyWan on Higgsfield uses image_url and generate_audio', () => {
  assert.equal(higgsfieldHostsVideoModel('happy-wan-fal'), true);
  assert.equal(higgsfieldHostsVideoModel('happy-wan-prime-fal'), false);
  const { input, duration } = buildHiggsfieldVideoInput('happy-wan-fal', 'a fox in snow', {
    imageUrl: 'https://example.com/a.png', endImageUrl: 'https://example.com/b.png', duration: 30, audio: false, resolution: '720p', aspectRatio: '16:9',
  });
  assert.equal(duration, 30);
  assert.deepEqual(input, {
    prompt: 'a fox in snow', image_url: 'https://example.com/a.png', end_image_url: 'https://example.com/b.png',
    resolution: '720p', duration: 30, generate_audio: false,
  });
  const text = buildHiggsfieldVideoInput('happy-wan-fal', 'a fox', { aspectRatio: '21:9' }).input;
  assert.equal(text.aspect_ratio, '21:9');
  assert.equal(text.generate_audio, true);
  assert.equal('start_image_url' in text, false);
});
