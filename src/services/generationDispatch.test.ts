import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import { MODULES, packed, recordRequests, unpacked } from '../../tests/support/provider-requests.mjs';

/**
 * Every model, from every page, sends what it sent before the pages shared one dispatch (#113). When a provider changes
 * its API on purpose: `RECORD_PROVIDER_REQUESTS=1 node --test src/services/generationDispatch.test.ts`, and read the diff.
 */
const FIXTURE = new URL('../../tests/fixtures/provider-requests.json', import.meta.url);
const app = await startHeadlessApp({
  ...MODULES, image: 'services/imageGenerationDispatch.ts', video: 'services/videoGenerationDispatch.ts', imageJob: 'workspaces/imageGen/imageJob.ts', videoJob: 'workspaces/videoGen/videoJob.ts',
});
for (const name of ['log', 'info', 'warn', 'error'] as const) console[name] = () => {};
const recorded = unpacked(JSON.parse(readFileSync(FIXTURE, 'utf8')));
const modelsOf = (page: string) => [...new Set(Object.keys(recorded).filter((name) => name.startsWith(`${page} | `)).map((name) => name.split(' | ')[1]))];

const sent = await recordRequests(app, {
  images: {
    models: modelsOf('images page'), limits: app.imageJob.MODEL_REFERENCE_LIMITS, ratios: app.imageJob.MODEL_ASPECT_RATIOS,
    request: (values: never) => app.image.generateImage(app.imageJob.imagePageJob(values)),
  },
  videos: { models: modelsOf('video page'), request: async (values: never) => app.video.generateVideo(app.videoJob.videoPageJob(values)) },
});
if (process.env.RECORD_PROVIDER_REQUESTS) writeFileSync(FIXTURE, packed(sent));

test('every model sends the same request as before, from every page', () => {
  const now = unpacked(JSON.parse(packed(sent)));
  assert.deepEqual(Object.keys(now), Object.keys(recorded), 'the same cases');
  const different = Object.keys(recorded).filter((name) => JSON.stringify(now[name]) !== JSON.stringify(recorded[name]));
  for (const name of different.slice(0, 1)) assert.deepEqual(now[name], recorded[name], `${name} (and ${different.length - 1} more)`);
  assert.ok(Object.values(now).filter((requests) => requests !== 'refused').length > 2000);
});

test('the picker of every page has a model behind each entry', () => {
  const { ASPECT_RATIOS, MODEL_ASPECT_RATIOS } = app.imageJob;
  const listed = Object.keys(MODEL_ASPECT_RATIOS).filter((id) => id !== 'auto' && id !== 'comfyui');
  assert.deepEqual(listed.filter((id) => !modelsOf('images page').includes(id)), [], 'recorded');
  assert.ok(ASPECT_RATIOS.length > 5);
  for (const { id } of app.models.REFERENCE_MODEL_OPTIONS) assert.ok(modelsOf('storyboard').includes(id), id);
  for (const { id } of app.models.FILMING_VIDEO_MODEL_OPTIONS) assert.ok(modelsOf('filming').includes(id), id);
});

test('an unknown model, or one without what it needs, sends nothing', async () => {
  app.requests.length = 0;
  const image = { model: 'nano-9', prompt: 'A lamp', aspectRatio: '16:9', size: '1K' };
  await assert.rejects(app.image.generateImage(image), /Unknown image model "nano-9"\. Nothing was sent/);
  await assert.rejects(app.image.generateImage({ ...image, model: 'firered' }), /FireRed Edit needs at least one reference image\. Nothing was sent/);
  const take = { model: 'veo-9', prompt: 'A lamp', aspectRatio: '16:9', duration: 5 };
  await assert.rejects(app.video.generateVideo(take), /Unknown video model "veo-9"\. Nothing was sent/);
  await assert.rejects(app.video.generateVideo({ ...take, model: 'kling-o3-pro-fal' }), /Kling O3 Pro requires a storyboard or start frame\. Nothing was sent/);
  await assert.rejects(app.video.generateVideo({ ...take, model: 'minimax-h3-reference-fal', videos: [{ base64: 'AA==', mimeType: 'video/mp4' }] }), /MiniMax H3 Reference requires a start frame or reference images/);
  await assert.rejects(app.video.generateVideo({ ...take, model: 'aurora-fal', startImage: { base64: 'AA==', mimeType: 'image/png' } }), /Creatify Aurora requires an audio track/);
  for (const startImageUrl of ['file:///home/me/a.png', 'http://127.0.0.1:4310/api/v1/projects/x/files/a.png', 'blob:x']) await assert.rejects(app.video.generateVideo({ ...take, model: 'grok-imagine-video', startImageUrl }), /public web address.*Nothing was sent/);
  assert.deepEqual(app.requests, []);
});

test('an id that is a name of every object is not a model', async () => {
  app.requests.length = 0;
  const image = { base64: 'AA==', mimeType: 'image/png' };
  for (const model of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
    await assert.rejects(app.video.generateVideo({ model, prompt: 'A lamp', aspectRatio: '16:9', duration: 5, startImage: image }), /Unknown video model/, model);
    await assert.rejects(app.image.generateImage({ model, prompt: 'A lamp', aspectRatio: '16:9', size: '1K', references: [image] }), /Unknown image model/, model);
  }
  assert.deepEqual(app.requests, []);
});
