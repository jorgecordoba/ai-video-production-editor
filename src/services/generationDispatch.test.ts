import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import { higgsfieldProblems } from '../../tests/support/higgsfield-schema.mjs';
import { MODULES, packed, recordRequests, unpacked } from '../../tests/support/provider-requests.mjs';

/**
 * Every model, from every page, sends what it sent before the pages shared one dispatch (#113). When a provider changes
 * its API on purpose: `RECORD_PROVIDER_REQUESTS=1 node --test src/services/generationDispatch.test.ts`, and read the diff.
 */
const FIXTURE = new URL('../../tests/fixtures/provider-requests.json', import.meta.url);
const app = await startHeadlessApp({
  ...MODULES, image: 'services/imageGenerationDispatch.ts', video: 'services/videoGenerationDispatch.ts', imageJob: 'workspaces/imageGen/imageJob.ts', videoJob: 'workspaces/videoGen/videoJob.ts',
  tasks: 'services/providerTasks.ts', higgsfield: 'services/higgsfieldService.ts', fal: 'services/falAiService.ts', tracker: 'utils/usageTracker.ts',
});
for (const name of ['log', 'info', 'warn', 'error'] as const) console[name] = () => {};
const recorded = unpacked(JSON.parse(readFileSync(FIXTURE, 'utf8')));
const modelsOf = (page: string) => [...new Set(Object.keys(recorded).filter((name) => name.startsWith(`${page} | `)).map((name) => name.split(' | ')[1]))];

/** The recorded ones first, in their order; a new model is recorded with the rest. */
const pickerModels = Object.keys(app.imageJob.MODEL_ASPECT_RATIOS).filter((id) => id !== 'auto' && id !== 'comfyui');
const imagePageModels = [...new Set([...modelsOf('images page'), ...pickerModels])];

const sent = await recordRequests(app, {
  images: {
    models: imagePageModels, limits: app.imageJob.MODEL_REFERENCE_LIMITS, ratios: app.imageJob.MODEL_ASPECT_RATIOS,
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
  const { ASPECT_RATIOS } = app.imageJob;
  assert.deepEqual(pickerModels.filter((id) => !modelsOf('images page').includes(id)), [], 'recorded');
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

test('the images of Higgsfield: what its models take, and Muse edits with up to ten uploaded references (#280, #282)', async (t) => {
  const sent: Array<[string, Record<string, unknown>]> = [];
  let uploads = 0;
  t.mock.method(globalThis, 'fetch', async (address: string | Request, options?: RequestInit) => {
    const url = String((address as Request)?.url ?? address);
    if (url.endsWith('/files/generate-upload-url')) { uploads += 1; return Response.json({ upload_url: 'https://files.example.com/up', public_url: `https://files.example.com/${uploads}.png` }); }
    if (options?.method === 'PUT') return new Response('');
    if (!/ai\/(meta|higgsfield-ai)\//.test(url)) return new Response('x'); // the app's own server and files
    sent.push([url.replace('https://api.higgsfield.ai/', ''), JSON.parse(String(options?.body))]);
    return Response.json({ request_id: 'm-1', status: 'completed', images: [{ url: 'https://files.example.com/made.png' }] });
  });
  const image = { base64: 'AA==', mimeType: 'image/png' };
  const make = (size: string, frame: string, references: unknown[]) => app.image.generateImage({ model: 'muse-image-2-hf', prompt: 'A lamp', aspectRatio: '16:9', frame, size, references });
  assert.equal((await make('1K', '9:16', [])).url, 'https://files.example.com/made.png');
  await make('4K', '2.39:1', Array.from({ length: 12 }, () => image));
  assert.deepEqual(sent[0], ['meta/muse-image-2.0/text-to-image', { prompt: 'A lamp', aspect_ratio: '9:16', resolution: '1k' }]);
  const [path, body] = sent[1];
  assert.deepEqual([path, body.aspect_ratio, body.resolution, (body.image_urls as string[]).length, uploads], ['meta/muse-image-2.0/edit', '21:9', '2k', 10, 10]);
  for (const model of ['soul-standard-hf', 'soul-2-hf', 'soul-cinema-hf']) for (const aspectRatio of ['1:1', '4:5', '21:9']) await app.image.generateImage({ model, prompt: 'A lamp', aspectRatio, size: '4K' });
  assert.equal(sent.length, 11);
  for (const [address, input] of sent) assert.deepEqual(higgsfieldProblems(address, input), [], address);
});

test('the task of a take names its shot, with every model that Filming can choose (#174)', async (t) => {
  const picture = { base64: 'AA==', mimeType: 'image/png' };
  const at = 'https://queue.fal.run/fal-ai/x/requests/task-1';
  // Takes any request and any file, and then does not know the task: the wait ends at once.
  t.mock.method(globalThis, 'fetch', async (address: string | Request, options?: RequestInit) => {
    const url = String((address as Request)?.url ?? address);
    if (/^(data|blob):/.test(url)) return new Response('x');
    if ((options?.method ?? 'GET') === 'GET') return Response.json({ detail: 'not here' }, { status: 400 });
    const isReplicate = url.includes('replicate');
    return Response.json({
      id: 'task-1', request_id: 'task-1', task_id: 'task-1', data: { id: 'task-1', download_url: 'https://files.example.com/a.png' }, status: isReplicate ? 'starting' : 'queued',
      ...(url.includes('fal') ? { status_url: `${at}/status`, response_url: at } : {}), urls: { get: 'https://api.replicate.com/v1/predictions/task-1' },
      upload_url: 'https://files.example.com/up', public_url: 'https://files.example.com/a.png', artifact_path: 'a.png',
    });
  });
  const realTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', ((run: () => void) => realTimeout(run, 0)) as never);
  let started: Array<{ taskId: string; shot?: number }> = [];
  const stop = app.tasks.providerJobs.subscribe((event: { type: string; task: { taskId: string; shot?: number } }) => { if (event.type === 'started') started.push(event.task); });
  const job = { prompt: 'A lamp', duration: 5, aspectRatio: '16:9', startImage: picture, references: [picture], videos: [picture], audios: [picture] };
  const named: string[] = [];
  const check = async (name: string, film: () => Promise<unknown>) => {
    started = [];
    const [first] = await Promise.allSettled([app.tasks.providerJobs.forShot(7, film)]);
    if (!started.length) return first.status === 'rejected' ? String(first.reason?.message) : 'no task';
    assert.deepEqual(started.map(({ shot }) => shot), [7], name);
    named.push(name);
    return null;
  };
  const without: string[] = [];
  try {
    for (const { id } of app.models.FILMING_VIDEO_MODEL_OPTIONS) {
      if (id === 'auto' || id.startsWith('runway')) continue; // Runway keeps its own on the shot
      const reason = await check(id, () => app.video.generateVideo({ ...job, model: id }));
      if (reason && !/ removed .*Nothing was sent/.test(reason)) without.push(`${id}: ${reason}`);
    }
    assert.equal(await check('higgsfield', () => app.higgsfield.generateVideoWithHiggsfield('kling-v3-std-fal', 'A lamp', { image: picture, duration: 5 })), null);
    assert.equal(app.tasks.providerJobs.shot(), undefined);
    started = [];
    await app.video.generateVideo({ ...job, model: 'kling-v3-pro-i2v-fal' }).catch(() => {});
    assert.deepEqual(started.map(({ shot }) => shot), [undefined], 'the Video page films no shot');
  } finally { stop(); }
  // Google answers in the request itself, and a model of this computer costs nothing.
  assert.deepEqual(without.filter((id) => !/^(veo-|gemini-omni|local-)/.test(id)), []);
  assert.ok(named.length > 30, String(named.length));
});

/** Runs `run` with every paid request written down and refused. */
const captured = async (t: { mock: { method: (...args: never[]) => unknown } }, run: () => Promise<unknown>) => {
  const sent: Array<{ url: string; body: string }> = [];
  (t.mock.method as (...args: unknown[]) => unknown)(globalThis, 'fetch', async (address: string | Request, options?: RequestInit) => {
    const url = String((address as Request)?.url ?? address);
    if (/^(data|blob):/.test(url)) return new Response('x');
    const method = (options?.method ?? (address as Request)?.method ?? 'GET').toUpperCase();
    if (method === 'GET') return Response.json({ detail: 'not here' }, { status: 404 });
    if (/\/upload|\/storage\/|\/files/.test(url)) return Response.json({ upload_url: 'https://files.example.com/up/1', public_url: 'https://files.example.com/1.png', file_url: 'https://files.example.com/1.png', url: 'https://files.example.com/1.png', urls: { get: 'https://files.example.com/1.png' } });
    sent.push({ url, body: typeof options?.body === 'string' ? options.body : address instanceof Request ? await address.clone().text() : '' });
    const said = 'written down: PERMISSION_DENIED';
    return Response.json({ detail: said, message: said, error: { message: said } }, { status: 422 });
  });
  const error = await run().then(() => null, (reason: Error) => reason);
  return { sent, error };
};
const PICTURE = { base64: 'AA==', mimeType: 'image/png' };

test('a model offers a size when, and only when, its request changes with it (#283)', async (t) => {
  const { imageSizesOf } = await import('../utils/storyboardImageReview.ts');
  const models = app.models.REFERENCE_MODEL_OPTIONS.map(({ id }: { id: string }) => id)
    .filter((id: string) => id !== 'auto' && id !== 'draw-things' && id !== 'midjourney' && !/-(runway|local)$/.test(id));
  assert.ok(models.length > 30);
  const wrong: string[] = [];
  const needsImage = /^(firered|qwen|qwen-multiangle|qwen-multiangle-fal|z-turbo-img2img|gpt-image-2-fal|.*-edit-fal)$/;
  let checked = 0;
  for (const model of models) {
    const bodies = new Map<string, string>();
    for (const size of ['1K', '2K', '4K'] as const) {
      const { sent, error } = await captured(t as never, () => app.image.generateImage({ model, prompt: 'A lamp', aspectRatio: '16:9', size, references: needsImage.test(model) ? [PICTURE] : [] }));
      if (/ removed /.test(error?.message ?? '')) break; // by its provider
      assert.ok(sent.length, `${model} ${size}: ${error?.message}`);
      bodies.set(size, sent[0].body.replace(/"seed":\d+/g, ''));
    }
    if (!bodies.size) continue;
    checked += 1;
    const offered: readonly string[] = imageSizesOf(model);
    const different = new Set(bodies.values()).size;
    const own = new Set(offered.map((size) => bodies.get(size))).size;
    if (different !== Math.max(1, offered.length) || own !== offered.length) wrong.push(`${model} offers ${offered.join(', ') || 'no size'} and sends ${different}`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(checked > 30);
});

test('Seedream asks for the pixels of the size and the format, on fal and on BytePlus, also for an edit (#283)', async (t) => {
  const ask = async (size: string, aspectRatio: string, host: string) => {
    localStorage.setItem('bytedance_provider_preference', host);
    const { sent } = await captured(t as never, () => app.image.generateImage({ model: 'seedream-v55-edit-fal', prompt: 'A lamp', aspectRatio, size, references: [PICTURE] }));
    const body = JSON.parse(sent[0].body);
    return body.size ?? `${body.image_size.width}x${body.image_size.height}`;
  };
  try {
    for (const host of ['fal', 'byteplus']) {
      assert.deepEqual([await ask('1K', '16:9', host), await ask('2K', '16:9', host), await ask('1K', '3:4', host)], ['1536x864', '2560x1440', '864x1152'], host);
    }
  } finally { localStorage.removeItem('bytedance_provider_preference'); }
});

test('a text longer than the model takes is refused before anything is sent (#283)', async (t) => {
  const take = { aspectRatio: '16:9', duration: 5, startImage: PICTURE, references: [PICTURE], generateAudio: false };
  for (const [model, limit, letter] of [['hailuo-2.3-fal', 2000, 'a'], ['kling-v3-pro-i2v-fal', 2500, 'a'], ['grok-imagine-i2v-fal', 4096, 'a'], ['pixverse-c1-reference-fal', 1024, 'é']] as const) {
    const tail = model.startsWith('pixverse') ? '@image_1' : '';
    const exact = letter.repeat(limit - tail.length / (letter === 'é' ? 2 : 1)) + tail;
    const fits = await captured(t as never, () => app.video.generateVideo({ ...take, model, prompt: exact }));
    assert.equal(fits.sent.length, 1, `${model}: ${fits.error?.message}`);
    const longer = await captured(t as never, () => app.video.generateVideo({ ...take, model, prompt: `a${exact}` }));
    assert.match(String(longer.error?.message), /allows up to .* over.*Nothing was sent/, model);
    assert.equal(longer.sent.length, 0, model);
  }
  const image = await captured(t as never, () => app.image.generateImage({ model: 'wan-2.7-pro-fal', prompt: 'a'.repeat(2001), aspectRatio: '16:9', size: '1K' }));
  assert.match(String(image.error?.message), /up to 2,000 characters; this prompt has 2,001/);
  assert.equal(image.sent.length, 0);
  // Kling's segments are sent in the place of the prompt.
  const segments = await captured(t as never, () => app.video.generateVideo({ ...take, model: 'kling-v3-pro-i2v-fal', prompt: 'a'.repeat(3000), kling: { multiPrompt: [{ prompt: 'A lamp', duration: 5 }] } }));
  assert.equal(segments.sent.length, 1, String(segments.error));
});

test('PixVerse C1 is told every reference by the name its text uses, and which are places (#283)', async (t) => {
  const job = { model: 'pixverse-c1-reference-fal', duration: 5, aspectRatio: '9:16', references: [PICTURE, PICTURE, PICTURE], generateAudio: false };
  const ask = async (extra: object) => JSON.parse((await captured(t as never, () => app.video.generateVideo({ ...job, ...extra }))).sent[0].body);
  const page = await ask({ prompt: 'Image 1 walks in background_1. Image 9 stays.' });
  assert.equal(page.prompt, '@image_1 walks in @image_2. Image 9 stays.\n\nReferences: @image_3.');
  assert.deepEqual(page.image_references.map(({ ref_name, type }: Record<string, string>) => [ref_name, type]), [['image_1', 'subject'], ['image_2', 'background'], ['image_3', 'background']]);
  const filmed = await ask({ prompt: 'As it was read.', referencePlaces: [false, false, true] });
  assert.equal(filmed.prompt, 'As it was read.', 'the text of the review is not changed');
  assert.deepEqual(filmed.image_references.map(({ type }: Record<string, string>) => type), ['subject', 'subject', 'background']);
  assert.equal(filmed.aspect_ratio, '9:16');
});

test('Seedance 2.5 in 4K is asked of fal when fal is the one chosen (#283)', async (t) => {
  localStorage.setItem('bytedance_provider_preference', 'fal');
  try {
    for (const model of ['seedance-2.5-t2v-fal', 'seedance-2.5-i2v-fal', 'seedance-2.5-omni-fal']) {
      const { sent, error } = await captured(t as never, () => app.video.generateVideo({ model, prompt: 'A lamp', duration: 5, aspectRatio: '16:9', resolution: '4k', startImage: PICTURE, references: [PICTURE] }));
      assert.match(sent[0]?.url ?? '', /fal\.run/, `${model}: ${error?.message}`);
      assert.equal(JSON.parse(sent[0].body).resolution, '4k', model);
    }
  } finally { localStorage.removeItem('bytedance_provider_preference'); }
});

test('a collected take of Seedance with a clip is written down with the seconds of the clip and its price (#283)', async (t) => {
  const usage: Array<{ model: string; units: number }> = [];
  const stop = app.tracker.subscribeUsage((record: { model: string; units: number }) => usage.push(record));
  t.mock.method(globalThis, 'fetch', async (address: string | Request) => Response.json(/\/status$/.test(String((address as Request)?.url ?? address)) ? { status: 'COMPLETED' } : { video: { url: 'https://cdn.example.com/c.mp4' } }));
  const model = 'bytedance/seedance-2.5/reference-to-video';
  const task = { provider: 'fal', model, kind: 'video', label: 'Seedance', duration: 5, startedAt: '2027-01-01T10:00:00Z' };
  try {
    await app.fal.collectFalVideoJob({ ...task, taskId: 'clip-1', clipSeconds: 10 });
    await app.fal.collectFalVideoJob({ ...task, taskId: 'clip-2' });
  } finally { stop(); }
  assert.deepEqual(usage.map(({ model: row, units }) => [row, units]), [[`${model} (with a clip)`, 15], [model, 5]]);
});
