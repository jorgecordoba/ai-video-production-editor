import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toRunwayAudioUri, buildRunwayVideoRequest, runwayDropsLoneEndFrame, runwayInputImageCount, runwayUsageModelKey, toRunwayImageUri, runwayPromptProblem, type RunwayImageInput } from './runwayVideoRequest.ts';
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
  assert.equal(refs.body.ratio, '16:9', 'references have no framing to follow: the ratio of the project goes');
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
  // An end frame without a start frame is dropped (Runway refused Seedance 2.5 live, #28); callers refuse it first.
  assert.deepEqual(pickRunwayImages('seedance2_5', 'keyframes', { endImage: end }), { startImage: undefined, endImage: undefined });
  assert.deepEqual(pickRunwayImages('wan3', 'keyframes', { endImage: end }), { startImage: undefined, endImage: undefined });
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
  assert.equal(runwayInputImageCount('hailuo3', 'keyframes', { hasEnd: true }), 0, 'no end frame without a start frame (#28)');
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

test('an end frame alone is refused before sending on every model (#28: Runway wants a first frame)', () => {
  // Runway answered Seedance 2.5 with "You must specify a frame in position `first`" (2026-12-14).
  for (const model of ['seedance2_5', 'seedance2', 'hailuo3', 'wan3', 'happywan', 'kling3.0_pro', 'h3_max', 'gemini_omni_flash_1.2'] as const) {
    assert.throws(() => buildRunwayVideoRequest({ model, prompt: 'walk', duration: 5, aspect: '16:9', endImage: PNG }), /needs a start frame to use an end frame/, model);
    assert.equal(runwayDropsLoneEndFrame(model, 'keyframes', { hasEnd: true }), true, model);
    assert.equal(runwayInputImageCount(model, 'keyframes', { hasEnd: true }), 0, model);
  }
  // With a start frame the end frame goes as before.
  const both = buildRunwayVideoRequest({ model: 'seedance2_5', prompt: 'walk', duration: 5, aspect: '16:9', startImage: PNG, endImage: PNG });
  assert.deepEqual((both.body.promptImage as Array<{ position: string }>).map((image) => image.position), ['first', 'last']);
  assert.equal(runwayDropsLoneEndFrame('h3_max', 'keyframes', { hasEnd: true, hasStart: true }), false);
  assert.equal(runwayDropsLoneEndFrame('seedance2_5', 'references', { hasEnd: true }), true);
});

test('reference audio: limits per model, refused with keyframes, sent as typed audio items (#58)', async () => {
  const { buildRunwayVideoRequest, runwayAudioProblem, toRunwayAudioUri, runwayUsesReferenceAudio } = await import('./runwayVideoRequest.ts');
  const clip = (durationSecs: number) => ({ audio: 'https://example.com/line.mp3', durationSecs });
  const request = buildRunwayVideoRequest({ model: 'seedance2_5', prompt: 'Two people talk.', duration: 8, aspect: '16:9', referenceAudio: [clip(6), { audio: { base64: 'SUQz', mimeType: 'audio/mpeg' }, durationSecs: 4 }] });
  assert.equal(request.endpoint, '/text_to_video');
  assert.deepEqual(request.body.referenceAudio, [{ type: 'audio', uri: 'https://example.com/line.mp3' }, { type: 'audio', uri: 'data:audio/mpeg;base64,SUQz' }]);
  assert.throws(() => buildRunwayVideoRequest({ model: 'seedance2_5', prompt: 'x', duration: 8, aspect: '16:9', startImage: 'https://example.com/a.png', referenceAudio: [clip(5)] }), /only in References mode/);
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4', prompt: 'x', duration: 8, aspect: '16:9', referenceAudio: [clip(5)] }), /does not take reference audio/);
  assert.match(runwayAudioProblem('seedance2_5', [clip(20), clip(10)], { keyframes: false, imageReferences: 0 }) || '', /under 30 s/);
  assert.equal(runwayAudioProblem('seedance2_5', [clip(20), clip(9.9)], { keyframes: false, imageReferences: 0 }), null);
  assert.match(runwayAudioProblem('wan3', [clip(10), clip(6)], { keyframes: false, imageReferences: 0 }) || '', /up to 15 s/);
  assert.match(runwayAudioProblem('seedance2', [clip(2), clip(2), clip(2), clip(2)], { keyframes: false, imageReferences: 0 }) || '', /at most 3/);
  assert.match(runwayAudioProblem('happywan', [clip(1.5)], { keyframes: false, imageReferences: 0 }) || '', /between 2 and 45 seconds/);
  assert.match(runwayAudioProblem('grok_imagine_1_5', [clip(5)], { keyframes: false, imageReferences: 0 }) || '', /reference image/);
  assert.match(runwayAudioProblem('wan3', [{ durationSecs: Number.NaN, label: 'take.mp3' }], { keyframes: false, imageReferences: 0 }) || '', /length of take\.mp3 is unknown/);
  assert.throws(() => toRunwayAudioUri('data:image/png;base64,AAAA'), /audio data URI/);
  assert.throws(() => toRunwayAudioUri({ base64: 'AAAA', mimeType: 'video/mp4' }), /audio file/);
  assert.throws(() => toRunwayAudioUri(`data:audio/mpeg;base64,${'A'.repeat(5_242_880)}`), /3\.9 MB/);
  assert.equal(runwayUsesReferenceAudio('seedance2_5', 'references'), true);
  assert.equal(runwayUsesReferenceAudio('seedance2_5', 'keyframes'), false);
  assert.equal(runwayUsesReferenceAudio('kling_4', 'references'), false);
});

test('reference audio types with codec parameters are sent without them (#58)', async () => {
  const { toRunwayAudioUri } = await import('./runwayVideoRequest.ts');
  assert.equal(toRunwayAudioUri({ base64: 'T2dn', mimeType: 'audio/mp4; codecs=mp4a.40.2' }), 'data:audio/mp4;base64,T2dn');
  assert.equal(toRunwayAudioUri('data:audio/wav;codecs=1;base64,GkXf'), 'data:audio/wav;base64,GkXf');
});

test('a private or signed image address is not handed to Runway (#20)', () => {
  assert.equal(toRunwayImageUri('https://example.com/a.png'), 'https://example.com/a.png');
  for (const uri of ['https://192.168.1.4/a.png', 'https://localhost/a.png', 'https://bucket.s3.amazonaws.com/a.png?X-Amz-Signature=1', 'https://example.com/a.png#token=1', 'https://nas.home.arpa/a.png']) {
    assert.throws(() => toRunwayImageUri(uri), /private address or one with access data/, uri);
  }
  assert.throws(() => toRunwayAudioUri('https://192.168.1.4/a.mp3'), /private address/);
  assert.equal(toRunwayAudioUri('https://example.com/a.mp3?v=1'), 'https://example.com/a.mp3?v=1');
});

// Rules that are only in Runway's guides, not in its schema (#284).
/** The first bytes of a PNG of this size. */
const png = (width: number, height: number) => {
  const head = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(head);
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return { base64: head.toString('base64'), mimeType: 'image/png' };
};

test('Gen-4.5 and Gemini Omni take frames up to twice as wide as high', () => {
  for (const model of ['gen4.5', 'gemini_omni_flash_1.2'] as const) {
    const film = (startImage: RunwayImageInput, endImage?: RunwayImageInput) => buildRunwayVideoRequest({ model, prompt: 'x', duration: 5, aspect: '16:9', startImage, endImage });
    assert.throws(() => film(png(2390, 1000)), /start frame is 2390×1000.*Nothing was sent/);
    assert.throws(() => film(png(400, 1000)), /start frame is 400×1000/);
    film(png(2000, 1000));
    film(png(1080, 1920));
    film(URL_A); // its size is not known here
  }
  assert.throws(() => buildRunwayVideoRequest({ model: 'gemini_omni_flash_1.2', prompt: 'x', duration: 5, aspect: '16:9', startImage: png(1920, 1080), endImage: png(2390, 1000) }), /end frame is 2390×1000/);
  buildRunwayVideoRequest({ model: 'kling_4', prompt: 'x', duration: 5, aspect: '16:9', startImage: png(2390, 1000) });
});

test('the 7 images of Kling O3 count its frames', () => {
  const film = (references: number) => buildRunwayVideoRequest({ model: 'klingO3_pro', prompt: 'xx', duration: 5, aspect: '16:9', startImage: URL_A, endImage: URL_B, referenceImages: Array.from({ length: references }, (_, index) => `https://cdn.example.com/${index}.png`) });
  assert.equal((film(5).body.references as unknown[]).length, 5);
  assert.throws(() => film(6), /at most 7 reference images, frames included/);
});

test('letters outside English count for more in Kling 4.0, 4.0 Flash and 4.5', () => {
  assert.equal(runwayPromptProblem('kling_4', 'a'.repeat(26000)), null);
  assert.equal(runwayPromptProblem('kling_4', '猫'.repeat(11000)), null);
  assert.match(runwayPromptProblem('kling_4_flash', '猫'.repeat(11001))!, /11000 in other alphabets/);
  assert.match(runwayPromptProblem('kling_4_5', 'a'.repeat(26001) + '猫'.repeat(11000))!, /goes over the two together/);
  assert.match(runwayPromptProblem('seedance2', 'a'.repeat(10001))!, /10000 characters/);
  assert.equal(runwayPromptProblem('seedance2', '猫'.repeat(10000)), null);
});

test('Kling 4.0 needs a prompt when reference images go with the start frame', () => {
  assert.throws(() => buildRunwayVideoRequest({ model: 'kling_4', prompt: '', duration: 5, aspect: '16:9', startImage: URL_A, referenceImages: [URL_B] }), /needs a prompt to use reference images/);
  buildRunwayVideoRequest({ model: 'kling_4', prompt: '', duration: 5, aspect: '16:9', startImage: URL_A });
});

test('reference audio of a kind Runway does not take is refused, and the others go with its name for them', () => {
  const sent = (mimeType: string) => toRunwayAudioUri({ base64: 'AAAA', mimeType }).split(';')[0];
  assert.deepEqual(['audio/mpeg', 'audio/mp3', 'audio/x-m4a', 'audio/m4a', 'audio/wave', 'audio/FLAC', 'audio/aac'].map(sent),
    ['data:audio/mpeg', 'data:audio/mpeg', 'data:audio/mp4', 'data:audio/mp4', 'data:audio/wav', 'data:audio/flac', 'data:audio/aac']);
  for (const type of ['audio/webm;codecs=opus', 'audio/ogg', 'audio/constructor']) assert.throws(() => sent(type), /must be MP3, WAV, FLAC, M4A or AAC.*Nothing was sent/, type);
  assert.throws(() => toRunwayAudioUri('https://cdn.example.com/a.ogg?x=1'), /must be MP3/);
});
