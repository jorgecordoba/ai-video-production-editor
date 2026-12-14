import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRunwayVideoRequest, runwayDropsLoneEndFrame, runwayInputImageCount, runwayUsageModelKey, toRunwayImageUri } from './runwayVideoRequest.ts';
import { estimateRunwayCost } from './runwayVideoModels.ts';

const PNG = { base64: 'iVBORw0KGgo=', mimeType: 'image/png' };
const PNG_URI = 'data:image/png;base64,iVBORw0KGgo=';
const URL_A = 'https://example.com/a.jpg';
const URL_B = 'https://example.com/b.jpg';

test('gen4.5 keeps its existing request shape', () => {
  const i2v = buildRunwayVideoRequest({ model: 'gen4.5', prompt: ' walk ', duration: 5, aspect: '9:16', startImage: PNG });
  assert.equal(i2v.endpoint, '/image_to_video');
  assert.deepEqual(i2v.body, { model: 'gen4.5', promptText: 'walk', promptImage: PNG_URI, duration: 5, ratio: '720:1280' });
  const t2v = buildRunwayVideoRequest({ model: 'gen4.5', prompt: 'walk', duration: 10, aspect: '16:9' });
  assert.deepEqual(t2v.body, { model: 'gen4.5', promptText: 'walk', duration: 10, ratio: '1280:720' });
  assert.throws(() => buildRunwayVideoRequest({ model: 'gen4.5', prompt: 'walk', duration: 11, aspect: '16:9' }), /2–10 seconds/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'gen4.5', prompt: 'x', duration: 5, aspect: '16:9', referenceImages: [URL_A] }), /does not take reference images/);
});

test('seedance2_5 keeps resolution ratio and draft flag; draft bills at 480p', () => {
  const req = buildRunwayVideoRequest({ model: 'seedance2_5', prompt: 'run', duration: 8, aspect: '16:9', resolution: '1080p', draft: true, startImage: PNG });
  assert.deepEqual(req.body, { model: 'seedance2_5', promptText: 'run', promptImage: PNG_URI, duration: 8, ratio: '1920:1080', draft: true, audio: true });
  assert.equal(req.resolution, '480p');
  assert.equal(runwayUsageModelKey('seedance2_5', req.resolution), 'seedance2_5:480p');
  // Prompt is optional when a start frame is given.
  assert.doesNotThrow(() => buildRunwayVideoRequest({ model: 'seedance2_5', prompt: '', duration: 5, aspect: '16:9', startImage: PNG }));
  assert.throws(() => buildRunwayVideoRequest({ model: 'seedance2_5', prompt: '', duration: 5, aspect: '16:9' }), /needs a prompt/);
});

test('kling_4: auto tier on image_to_video, pixels on text_to_video, frames count toward references', () => {
  const i2v = buildRunwayVideoRequest({ model: 'kling_4', prompt: 'jump', duration: 12, aspect: '16:9', resolution: '1080p', startImage: URL_A, endImage: URL_B, referenceImages: [URL_A], hdr: true });
  assert.equal(i2v.endpoint, '/image_to_video');
  assert.deepEqual(i2v.body, {
    model: 'kling_4', promptText: 'jump',
    promptImage: [{ uri: URL_A, position: 'first' }, { uri: URL_B, position: 'last' }],
    duration: 12, ratio: 'auto_1080p', hdr: true, references: [{ uri: URL_A }],
  });
  assert.ok(!('audio' in i2v.body), 'Kling 4.0 has no audio toggle');
  const t2v = buildRunwayVideoRequest({ model: 'kling_4', prompt: 'jump', duration: 3, aspect: '9:16', resolution: '4k' });
  assert.equal(t2v.endpoint, '/text_to_video');
  assert.equal(t2v.body.ratio, '2160:3840');
  const nine = Array.from({ length: 9 }, () => URL_A);
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4', prompt: 'x', duration: 5, aspect: '16:9', startImage: URL_A, endImage: URL_B, referenceImages: nine }), /at most 10 reference images, frames included/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4', prompt: 'x', duration: 5, aspect: '16:9', hdr: true }), /HDR needs 1080p or 4k/);
});

test('hailuo3: separate resolution, adaptive ratio only with images, no frames with references', () => {
  const t2v = buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'storm', duration: 6, aspect: '9:16' });
  assert.deepEqual(t2v.body, { model: 'hailuo3', promptText: 'storm', duration: 6, resolution: '768p', ratio: '9:16' });
  const refs = buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'storm', duration: 6, aspect: '16:9', resolution: '2k', referenceImages: [URL_A, URL_B] });
  assert.equal(refs.endpoint, '/text_to_video');
  assert.equal(refs.body.ratio, 'adaptive');
  assert.deepEqual(refs.body.references, [{ uri: URL_A }, { uri: URL_B }]);
  const i2v = buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'storm', duration: 15, aspect: '16:9', startImage: URL_A });
  assert.equal(i2v.endpoint, '/image_to_video');
  assert.equal(i2v.body.promptImage, URL_A);
  assert.equal(i2v.body.ratio, 'adaptive');
  assert.throws(() => buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'x', duration: 5, aspect: '16:9', startImage: URL_A, referenceImages: [URL_B] }), /can't combine a start frame/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'x', duration: 4, aspect: '16:9' }), /5–15 seconds/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'x', duration: 5, aspect: '16:9', resolution: '1080p' }), /supports 768p, 2k/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'hailuo3', prompt: '', duration: 5, aspect: '16:9', startImage: URL_A }), /needs a prompt/);
});

test('wan3 and wan3_prime: auto ratio for keyframes, pixel ratio otherwise, audio toggle', () => {
  for (const model of ['wan3', 'wan3_prime'] as const) {
    const i2v = buildRunwayVideoRequest({ model, prompt: 'dance', duration: 30, aspect: '16:9', resolution: '1080p', startImage: URL_A, audio: false });
    assert.deepEqual(i2v.body, { model, promptText: 'dance', promptImage: URL_A, duration: 30, ratio: 'auto_1080p', audio: false });
    const t2v = buildRunwayVideoRequest({ model, prompt: 'dance', duration: 2, aspect: '9:16', resolution: '480p', referenceImages: [URL_A] });
    assert.equal(t2v.endpoint, '/text_to_video');
    assert.deepEqual(t2v.body, { model, promptText: 'dance', duration: 2, ratio: '480:832', audio: true, references: [{ uri: URL_A }] });
    assert.throws(() => buildRunwayVideoRequest({ model, prompt: 'x', duration: 5, aspect: '16:9', draft: true }), /no draft mode/);
  }
});

test('end frame needs a start frame', () => {
  // Models whose spec asks for a first frame (WAN 3.0 now takes an end frame alone, see below).
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling3.0_pro', prompt: 'xx', duration: 5, aspect: '16:9', endImage: URL_A }), /needs a start frame/);
});

test('image inputs: https, data URI, base64; reject others', () => {
  assert.equal(toRunwayImageUri(URL_A), URL_A);
  assert.equal(toRunwayImageUri(PNG), PNG_URI);
  assert.equal(toRunwayImageUri(PNG_URI), PNG_URI);
  assert.throws(() => toRunwayImageUri('http://example.com/a.jpg'), /HTTPS URL or an image data URI/);
  assert.throws(() => toRunwayImageUri({ base64: 'x', mimeType: 'image/gif' }), /PNG, JPEG, or WebP/);
  assert.throws(() => toRunwayImageUri(`data:image/png;base64,${'A'.repeat(5_242_880)}`), /under about 3.9 MB/);
});

test('image modes per model', async () => {
  const { runwayImageModes, runwayUsesEndFrame, runwayUsesReferences } = await import('./runwayVideoRequest.ts');
  assert.equal(runwayImageModes('gen4.5'), 'start-only');
  assert.equal(runwayImageModes('kling_4'), 'both');
  for (const model of ['seedance2_5', 'hailuo3', 'wan3', 'wan3_prime'] as const) {
    assert.equal(runwayImageModes(model), 'choose');
    assert.equal(runwayUsesEndFrame(model, 'keyframes'), true);
    assert.equal(runwayUsesEndFrame(model, 'references'), false);
    assert.equal(runwayUsesReferences(model, 'keyframes'), false);
    assert.equal(runwayUsesReferences(model, 'references'), true);
  }
  assert.equal(runwayUsesEndFrame('kling_4', 'references'), true);
  assert.equal(runwayUsesReferences('kling_4', 'keyframes'), true);
  assert.equal(runwayUsesEndFrame('gen4.5', 'keyframes'), false);
});

test('pickRunwayImages: keyframes, references, both; every pick builds a valid request', async () => {
  const { pickRunwayImages } = await import('./runwayVideoRequest.ts');
  const start = { base64: 'START', mimeType: 'image/png' };
  const end = { base64: 'END', mimeType: 'image/png' };
  const refA = { base64: 'REFA', mimeType: 'image/png' };
  const images = { startImage: start, endImage: end, referenceImages: [start, refA] };
  assert.deepEqual(pickRunwayImages('wan3', 'keyframes', images), { startImage: start, endImage: end });
  assert.deepEqual(pickRunwayImages('wan3', 'references', images), { referenceImages: [start, refA] });
  assert.deepEqual(pickRunwayImages('hailuo3', 'references', { referenceImages: [refA] }), { referenceImages: [refA] });
  assert.deepEqual(pickRunwayImages('kling_4', 'keyframes', images), { startImage: start, endImage: end, referenceImages: [refA] });
  assert.deepEqual(pickRunwayImages('gen4.5', 'references', images), { startImage: start });
  // An end frame without a start frame: kept where the model allows it (Seedance 2.5), dropped instead of failing elsewhere.
  assert.deepEqual(pickRunwayImages('seedance2_5', 'keyframes', { endImage: end }), { startImage: undefined, endImage: end });
  assert.deepEqual(pickRunwayImages('wan3', 'keyframes', { endImage: end }), { startImage: undefined, endImage: end });
  assert.deepEqual(pickRunwayImages('kling_4', 'keyframes', { endImage: end }), { startImage: undefined, endImage: undefined, referenceImages: [] });
  assert.deepEqual(pickRunwayImages('kling3.0_pro', 'keyframes', { endImage: end }), { startImage: undefined });
  for (const model of ['gen4.5', 'seedance2_5', 'kling_4', 'hailuo3', 'wan3', 'wan3_prime'] as const) {
    for (const mode of ['keyframes', 'references'] as const) {
      const picked = pickRunwayImages(model, mode, images);
      assert.doesNotThrow(() => buildRunwayVideoRequest({ model, prompt: 'p', duration: 5, aspect: '16:9', ...picked }), `${model} ${mode}`);
    }
  }
  const wanRefs = buildRunwayVideoRequest({ model: 'wan3', prompt: 'p', duration: 5, aspect: '16:9', ...pickRunwayImages('wan3', 'references', images) });
  assert.equal(wanRefs.endpoint, '/text_to_video');
  assert.equal((wanRefs.body.references as unknown[]).length, 2);
});

test('runwayInputImageCount counts the images each mode sends (review #17)', () => {
  // MiniMax H3 'choose': keyframes send start + end; references send start + the references.
  assert.equal(runwayInputImageCount('hailuo3', 'keyframes', { hasStart: true, hasEnd: true, referenceCount: 3 }), 2);
  assert.equal(runwayInputImageCount('hailuo3', 'references', { hasStart: true, hasEnd: true, referenceCount: 3 }), 4);
  assert.equal(runwayInputImageCount('hailuo3', 'keyframes', { hasEnd: true }), 1, 'MiniMax H3 takes an end frame alone');
  assert.equal(runwayInputImageCount('h3_max', 'keyframes', { hasEnd: true }), 0, 'H3 Max: no end frame without a start frame');
  assert.equal(runwayInputImageCount('hailuo3', 'keyframes', {}), 0);
});

test('the Video workspace estimate for MiniMax H3 includes its per-image credits', () => {
  const settings = { resolution: '768p' as const, draft: false, audio: true };
  const textOnly = estimateRunwayCost('runway-hailuo3' as never, settings, 5, 0);
  const withImages = estimateRunwayCost('runway-hailuo3' as never, settings, 5, runwayInputImageCount('hailuo3', 'references', { hasStart: true, referenceCount: 3 }));
  // 768p: 10 credits/s × 5 s = 50; plus 2 credits for each of the 4 images = 58.
  assert.equal(textOnly!.credits, 50);
  assert.equal(withImages!.credits, 58);
  assert.ok(withImages!.providerUsd > textOnly!.providerUsd);
});

test('Kling 3.0 / O3 / 2.5: pixel ratio only on text_to_video, O3 references need a start frame, 2.5 takes 5 or 10 s', () => {
  const t2v = buildRunwayVideoRequest({ model: 'kling3.0_pro', prompt: 'fly', duration: 5, aspect: '9:16', resolution: '1080p', audio: true });
  assert.equal(t2v.endpoint, '/text_to_video');
  assert.equal(t2v.body.ratio, '1080:1920');
  assert.equal(t2v.body.audio, true);
  const i2v = buildRunwayVideoRequest({ model: 'kling3.0_standard', prompt: '', duration: 5, aspect: '16:9', resolution: '720p', startImage: URL_A, endImage: URL_B });
  assert.equal(i2v.endpoint, '/image_to_video');
  assert.ok(!('ratio' in i2v.body), 'image_to_video follows the start frame');
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling3.0_pro', prompt: 'go', duration: 5, aspect: '16:9', referenceImages: [URL_A] }), /does not take reference images/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'klingO3_pro', prompt: 'go', duration: 5, aspect: '16:9', resolution: '1080p', referenceImages: [URL_A] }), /needs a start frame to use reference images/);
  const o3 = buildRunwayVideoRequest({ model: 'klingO3_pro', prompt: 'go', duration: 5, aspect: '16:9', resolution: '1080p', startImage: URL_A, referenceImages: [URL_B] });
  assert.deepEqual(o3.body.references, [{ uri: URL_B }]);
  assert.doesNotThrow(() => buildRunwayVideoRequest({ model: 'kling2.5_turbo_pro', prompt: 'go', duration: 10, aspect: '16:9', resolution: '1080p' }));
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling2.5_turbo_pro', prompt: 'go', duration: 7, aspect: '16:9', resolution: '1080p' }), /5 or 10 seconds|5, 10/);
});

test('Grok Imagine 1.5 Lite and HappyWan use an auto ratio with a start frame; H3 Max sends no ratio', () => {
  const lite = buildRunwayVideoRequest({ model: 'grok_imagine_1_5_lite', prompt: '', duration: 4, aspect: '16:9', resolution: '720p', startImage: URL_A });
  assert.equal(lite.body.ratio, 'auto_720p');
  const liteText = buildRunwayVideoRequest({ model: 'grok_imagine_1_5_lite', prompt: 'x', duration: 4, aspect: '9:16', resolution: '1080p' });
  assert.equal(liteText.body.ratio, '1072:1904');
  const grok = buildRunwayVideoRequest({ model: 'grok_imagine_1_5', prompt: 'x', duration: 4, aspect: '9:16', resolution: '480p' });
  assert.equal(grok.body.resolution, '480p');
  assert.equal(grok.body.ratio, '9:16');
  const happy = buildRunwayVideoRequest({ model: 'happywan', prompt: 'x', duration: 45, aspect: '16:9', resolution: '1080p', startImage: URL_A });
  assert.equal(happy.body.ratio, 'auto_1080p');
  const h3 = buildRunwayVideoRequest({ model: 'h3_max', prompt: 'x', duration: 6, aspect: '16:9', resolution: '480p' });
  assert.equal(h3.body.resolution, '480p');
  assert.ok(!('ratio' in h3.body));
  const gemini = buildRunwayVideoRequest({ model: 'gemini_omni_flash_1.2', prompt: 'x', duration: 3, aspect: '16:9', resolution: '360p' });
  assert.equal(gemini.body.ratio, '640:360');
});

test('a start-only model keeps its end frame (Kling 3.0); a choose model drops it in references mode', async () => {
  const { pickRunwayImages } = await import('./runwayVideoRequest.ts');
  assert.deepEqual(pickRunwayImages('kling3.0_pro', 'keyframes', { startImage: URL_A, endImage: URL_B }), { startImage: URL_A, endImage: URL_B });
  assert.deepEqual(pickRunwayImages('kling3.0_pro', 'keyframes', { endImage: URL_B }), { startImage: undefined });
  assert.deepEqual(pickRunwayImages('seedance2', 'references', { startImage: URL_A, endImage: URL_B, referenceImages: [URL_B] }), { referenceImages: [URL_A, URL_B] });
});

test('review fixes: Kling prompt minimum, Grok 1.5 references up to 720p', () => {
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling3.0_pro', prompt: 'x', duration: 5, aspect: '16:9', resolution: '1080p' }), /at least 2 characters/);
  assert.doesNotThrow(() => buildRunwayVideoRequest({ model: 'kling3.0_pro', prompt: '', duration: 5, aspect: '16:9', resolution: '1080p', startImage: URL_A }));
  assert.throws(() => buildRunwayVideoRequest({ model: 'grok_imagine_1_5', prompt: 'x', duration: 5, aspect: '16:9', resolution: '1080p', referenceImages: [URL_A] }), /reference images up to 720p/);
  assert.doesNotThrow(() => buildRunwayVideoRequest({ model: 'grok_imagine_1_5', prompt: 'x', duration: 5, aspect: '16:9', resolution: '720p', referenceImages: [URL_A] }));
  assert.doesNotThrow(() => buildRunwayVideoRequest({ model: 'grok_imagine_1_5', prompt: 'x', duration: 5, aspect: '16:9', resolution: '1080p', startImage: URL_A }));
});

test('an end frame alone: one "last" keyframe on image_to_video where the spec allows it, refused elsewhere', () => {
  const seedance = buildRunwayVideoRequest({ model: 'seedance2_5', prompt: '', duration: 5, aspect: '16:9', endImage: PNG });
  assert.equal(seedance.endpoint, '/image_to_video');
  assert.deepEqual(seedance.body.promptImage, [{ uri: PNG_URI, position: 'last' }]);
  // HappyWan's auto_* ratio follows the keyframe, also when it is the last one.
  const happy = buildRunwayVideoRequest({ model: 'happywan', prompt: 'walk', duration: 5, aspect: '16:9', endImage: PNG });
  assert.equal(happy.body.ratio, 'auto_720p');
  // Kling 3.0, H3 Max and Gemini Omni need "a first frame and optionally a last frame".
  for (const model of ['kling3.0_pro', 'h3_max', 'gemini_omni_flash_1.2'] as const) {
    assert.throws(() => buildRunwayVideoRequest({ model, prompt: 'walk', duration: 5, aspect: '16:9', endImage: PNG }), /needs a start frame to use an end frame/);
  }
  assert.throws(() => buildRunwayVideoRequest({ model: 'seedance2_5', prompt: 'walk', duration: 5, aspect: '16:9', endImage: PNG, referenceImages: [URL_A] }), /can't combine an end frame with reference images/);
  // Billed images count the end frame alone.
  assert.equal(runwayInputImageCount('seedance2_5', 'keyframes', { hasEnd: true }), 1);
});

test('MiniMax H3 and WAN 3.0 take an end frame alone; a lone end frame the model would drop is reported', () => {
  const h3 = buildRunwayVideoRequest({ model: 'hailuo3', prompt: 'walk', duration: 5, aspect: '16:9', endImage: PNG });
  assert.equal(h3.endpoint, '/image_to_video');
  assert.equal(h3.body.ratio, 'adaptive');
  const wan = buildRunwayVideoRequest({ model: 'wan3', prompt: 'walk', duration: 5, aspect: '16:9', endImage: PNG });
  assert.equal(wan.body.ratio, 'auto_720p');
  assert.equal(runwayDropsLoneEndFrame('h3_max', 'keyframes', { hasEnd: true }), true);
  assert.equal(runwayDropsLoneEndFrame('kling_4', 'keyframes', { hasEnd: true }), true);
  assert.equal(runwayDropsLoneEndFrame('hailuo3', 'keyframes', { hasEnd: true }), false);
  assert.equal(runwayDropsLoneEndFrame('h3_max', 'keyframes', { hasEnd: true, hasStart: true }), false);
  // Gen-4.5 takes no end frame, and references mode uses none: a lone end frame would be dropped.
  assert.equal(runwayDropsLoneEndFrame('gen4.5', 'keyframes', { hasEnd: true }), true);
  assert.equal(runwayDropsLoneEndFrame('seedance2_5', 'references', { hasEnd: true }), true);
  assert.equal(runwayDropsLoneEndFrame('seedance2_5', 'keyframes', { hasEnd: true }), false);
});
