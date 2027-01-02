const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ffmpeg = require('ffmpeg-static');
const { mayLeave, readCeiling, saferOf } = require('./provider-mode');
const { isMockFile, makeMedia, readId, writeId } = require('./mock-media');
const { answerFor, fillSchema } = require('./mock-providers');
const { createProviderMode, createResponder } = require('./mock-gate');
const { readMediaFacts } = require('../media-facts');

const inFolder = async (run) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-mode-'));
  try { return await run(folder); } finally { fs.rmSync(folder, { recursive: true, force: true }); }
};
const post = (url, body) => ({ url, method: 'POST', body: JSON.stringify(body) });
const parsed = async (request, options) => { const answer = await answerFor(request, options); return { ...answer, body: JSON.parse(answer.body) }; };
const FAL = 'https://queue.fal.run/bytedance/seedance-2.5/text-to-video';
const later = { now: Date.now() + 3_600_000 };

test('without PROVIDER_MODE everything is as always, and a typing mistake spends nothing', () => {
  assert.equal(readCeiling({}).mode, 'live');
  assert.equal(readCeiling({ PROVIDER_MODE: ' MOCK ' }).mode, 'mock');
  assert.equal(readCeiling({ PROVIDER_MODE: '' }).mode, 'live');
  assert.equal(readCeiling({ PROVIDER_MODE: '  ' }).mode, 'mock');
  const wrong = readCeiling({ PROVIDER_MODE: 'moc' });
  assert.equal(wrong.mode, 'mock');
  assert.equal(wrong.problems.length, 1);
});

test('the app can only choose something safer than the ceiling', () => {
  const chosen = (ceiling, choice) => saferOf(readCeiling({ PROVIDER_MODE: ceiling }), choice).mode;
  assert.equal(chosen('mock', 'live'), 'mock');
  assert.equal(chosen('mixed', 'live'), 'mixed');
  assert.equal(chosen('mixed', 'mock'), 'mock');
  assert.equal(chosen('live', 'mock'), 'mock');
  assert.equal(chosen('live', 'anything'), 'live');
  assert.equal(chosen('live', undefined), 'live');
});

test('mixed sends new work only for the routes of the list', () => {
  const rules = readCeiling({ PROVIDER_MODE: 'mixed', LIVE_ROUTE_ALLOWLIST: 'runway, fal:bytedance/seedance-2.5/*, gemini:veo-3.1-*, nobody, runway:gen4' });
  assert.equal(rules.problems.length, 2);
  const may = (url, method = 'POST') => mayLeave(rules, url, method);
  assert.equal(may(FAL), true);
  assert.equal(may('https://queue.fal.run/fal-ai/kling-video/v3'), false);
  assert.equal(may('https://queue.fal.run/bytedance/seedance-2.5/%2e%2e/%2e%2e/fal-ai/kling-video'), false);
  for (const url of ['https://queue.fal.run/fal-ai/veo3/x%2F..', 'https://queue.fal.run/bytedance/seedance-2.5/x%2f..%2f..%2fveo3', 'https://ws.fal.run/fal-ai/veo3', 'https://rest.alpha.fal.ai/keys', 'https://api.fal.ai/v1/x', 'https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-fast%2F..%2Fgemini-3-pro:generateContent']) assert.equal(may(url), false, url);
  const omni = 'https://generativelanguage.googleapis.com/v1beta/interactions?key=x';
  assert.deepEqual([may(omni), mayLeave(rules, omni, 'POST', 'veo-3.1-x'), mayLeave(rules, omni, 'POST', 'gemini-omni')], [false, true, false]);
  assert.equal(may('https://generativelanguage.googleapis.com/upload/v1beta/files?key=x'), true);
  assert.equal(may('https://rest.alpha.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3'), true);
  assert.equal(may('https://api.dev.runwayml.com/v1/text_to_video'), true);
  assert.equal(may('https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-fast:predictLongRunning'), true);
  assert.equal(may('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent'), false);
  assert.equal(may('https://api.x.ai/v1/videos/generations'), false);
  assert.equal(may('https://runwayml.com.evil.test/v1/text_to_video'), false);
  assert.equal(may('https://api.x.ai/v1/videos/abc', 'GET'), true);
  assert.equal(may('https://mock.invalid/x', 'GET'), false);
  assert.equal(mayLeave(readCeiling({ PROVIDER_MODE: 'mock' }), 'https://example.com/', 'GET'), false);
  assert.equal(mayLeave(readCeiling({ PROVIDER_MODE: 'mixed', LIVE_ROUTE_ALLOWLIST: 'fal' }), 'https://api.search.brave.com/res/v1/web/search?q=x', 'GET'), false, 'a paid search');
});

test('a job is all in its id, so it can be collected after the app was closed', async () => {
  const spec = { kind: 'video', seconds: 7.5, width: 1280, height: 720, count: 1, outcome: 'ok', readyAt: 1_800_000_000_000, seed: '0a1b', model: 'fal-ai/Kling v3!' };
  const id = writeId(spec);
  assert.match(id, /^[a-z0-9-]{1,128}$/);
  assert.deepEqual(readId(`/v1/tasks/${id}`), { ...spec, id, model: 'fal-ai-kling-v3' });
  assert.equal(readId('/v1/tasks/mock-v-1'), null);

  const asked = Date.now();
  const started = await parsed(post(FAL, { prompt: 'a cat', duration: '8', aspect_ratio: '9:16', resolution: '720p' }), { now: asked });
  assert.equal((await parsed({ url: started.body.status_url }, { now: asked })).body.status, 'IN_PROGRESS');
  assert.equal((await parsed({ url: started.body.status_url }, later)).body.status, 'COMPLETED');
  const { video } = (await parsed({ url: started.body.response_url }, later)).body;
  assert.deepEqual([video.width, video.height, readId(video.url).seconds], [720, 1280, 8]);
});

test('the tags of a prompt make it fail as a provider would', async () => {
  assert.deepEqual(await answerFor(post(FAL, { prompt: 'x [[mock:ambiguous]]' }), {}), { lost: true });
  const result = async (tag) => { const { body } = await parsed(post(FAL, { prompt: `x [[mock:${tag}]]` }), {}); return parsed({ url: body.response_url }, later); };
  assert.equal((await result('fail=moderation')).status, 422);
  assert.equal((await result('fail=server')).status, 500);
  assert.equal((await answerFor(post(FAL, { prompt: 'x [[mock:fail=quota]]' }), {})).status, 403);
  const asked = Date.now();
  const slow = await parsed(post(FAL, { prompt: 'x [[mock:slow]]' }), { now: asked });
  assert.equal((await parsed({ url: slow.body.status_url }, { now: asked + 30_000 })).body.status, 'IN_PROGRESS');
  assert.equal((await parsed({ url: slow.body.status_url }, { now: asked + 61_000 })).body.status, 'COMPLETED');
  const chosen = await parsed(post(FAL, { prompt: 'x [[mock:slow=20]]' }), { now: asked });
  assert.equal((await parsed({ url: chosen.body.status_url }, { now: asked + 21_000 })).body.status, 'COMPLETED');
  assert.match((await parsed(post('https://api.dev.runwayml.com/v1/uploads', { filename: 'video.mp4', type: 'ephemeral' }), {})).body.runwayUri, /^runway:/);
  const runway = await parsed(post('https://api.dev.runwayml.com/v1/text_to_video', { promptText: 'x [[mock:fail=moderation]]', ratio: '1280:720', duration: 5 }), {});
  const task = await parsed({ url: `https://api.dev.runwayml.com/v1/tasks/${runway.body.id}` }, later);
  assert.deepEqual([task.body.status, task.body.failureCode], ['FAILED', 'SAFETY.INPUT.TEXT']);
});

test('each provider answers in its own way with as many files as were asked', async () => {
  const images = await parsed(post('https://queue.fal.run/fal-ai/nano-banana-2', { prompt: 'x', num_images: 3 }), {});
  assert.equal((await parsed({ url: images.body.response_url }, later)).body.images.length, 3);
  const veo = await parsed(post('https://generativelanguage.googleapis.com/v1beta/models/veo-3.1:predictLongRunning', { instances: [{ prompt: 'x' }], parameters: { durationSeconds: 8, aspectRatio: '16:9' } }), {});
  const done = await parsed({ url: `https://generativelanguage.googleapis.com/v1beta/${veo.body.name}` }, later);
  assert.equal(readId(done.body.response.generateVideoResponse.generatedSamples[0].video.uri).seconds, 8);
  const replicate = await parsed(post('https://api.replicate.com/v1/models/kwaivgi/kling-v3-video/predictions', { input: { prompt: 'x', duration: 10 } }), {});
  assert.equal(readId((await parsed({ url: replicate.body.urls.get }, later)).body.output).seconds, 10);
  const xai = await parsed(post('https://api.x.ai/v1/videos/generations', { prompt: 'x', duration: 6 }), {});
  assert.equal((await parsed({ url: `https://api.x.ai/v1/videos/${xai.body.request_id}` }, later)).body.video.duration, 6);
  assert.deepEqual(fillSchema({ type: 'OBJECT', properties: { title: { type: 'STRING' }, kind: { enum: ['a', 'b'] }, shots: { type: 'ARRAY', minItems: 2, items: { type: 'INTEGER' } } } }), { title: 'Mock title', kind: 'a', shots: [1, 1] });
  const pinned = await parsed(post('https://api.replicate.com/v1/predictions', { version: 'a'.repeat(64), input: { prompt: 'x', num_outputs: 2 } }), {});
  assert.equal((await parsed({ url: pinned.body.urls.get }, later)).body.output.length, 2);
  const pinnedOutput = async (version, input) => { const { body } = await parsed(post('https://api.replicate.com/v1/predictions', { version, input }), {}); return (await parsed({ url: body.urls.get }, later)).body.output; };
  // The versions of src/services/replicateService.ts: a new one there has to be told here.
  const versionOf = (name) => new RegExp(`${name}:([0-9a-f]{64})`).exec(fs.readFileSync(path.join(__dirname, '../../../src/services/replicateService.ts'), 'utf8'))[1];
  assert.match(await pinnedOutput(versionOf('rife-video-interpolation'), { video: 'x' }), /\.mp4/);
  const speech = await parsed(post('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent', {}), {});
  assert.ok(Buffer.from(speech.body.candidates[0].content.parts[0].inlineData.data, 'base64').includes('AI Video Studio mock media'));
  const upload = await answerFor(post('https://generativelanguage.googleapis.com/upload/v1beta/files?key=x', {}), {});
  assert.match(upload.headers['x-goog-upload-url'], /mock\.invalid/);
});

test('the files have the length and size asked for, and say what they are', () => inFolder(async (folder) => {
  const spec = { seconds: 2, width: 320, height: 180, count: 1, outcome: 'ok', readyAt: 0, seed: '0a1b', model: 'kling' };
  await Promise.all([['video', 'mp4'], ['image', 'png'], ['audio', 'mp3']].map(async ([kind, extension]) => {
    const file = path.join(folder, `take.${extension}`);
    fs.writeFileSync(file, (await makeMedia(ffmpeg, { ...spec, kind })).body);
    assert.equal(await isMockFile(file), true, kind);
    const facts = await readMediaFacts(ffmpeg, file);
    if (kind !== 'audio') assert.deepEqual([facts.width, facts.height], [320, 180]);
    if (kind !== 'image') assert.ok(Math.abs(facts.duration - 2) < 0.1, `${kind}: ${facts.duration}`);
  }));
  fs.writeFileSync(path.join(folder, 'real.png'), Buffer.alloc(200_000, 7));
  fs.writeFileSync(path.join(folder, 'empty.png'), '');
  assert.equal(await isMockFile(path.join(folder, 'real.png')), false);
  assert.equal(await isMockFile(path.join(folder, 'empty.png')), false);
}));

test('nothing goes out in the mock mode, not even what the mock does not know', async () => {
  const sent = [];
  const respond = createResponder({ rules: readCeiling({ PROVIDER_MODE: 'mock' }), ffmpeg, goOut: async ({ url }) => { sent.push(url); return new Response('real'); } });
  const ask = (url, init) => respond(new Request(url, init));
  assert.equal((await ask('https://api.dropboxapi.com/2/files/list', { method: 'POST', body: '{}' })).status, 501);
  assert.equal((await ask('https://example.com/page')).status, 501);
  assert.equal((await ask(FAL, { method: 'POST', body: '{"prompt":"[[mock:ambiguous]]"}' })).type, 'error');
  const start = await (await ask(FAL, { method: 'POST', body: '{"prompt":"x","duration":1,"resolution":"360p"}' })).json();
  const file = `https://mock.invalid/${start.request_id}/0.mp4`;
  const whole = await ask(file);
  const bytes = Buffer.from(await whole.arrayBuffer());
  const part = await ask(file, { headers: { range: 'bytes=10-19' } });
  assert.deepEqual([part.status, part.headers.get('content-range')], [206, `bytes 10-19/${bytes.length}`]);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(10, 20));
  assert.equal((await ask(`https://mock.invalid/${start.request_id}/3.mp4`)).status, 404);
  assert.deepEqual(sent, []);
});

test('mixed sends the upload a provider asked for, and nothing that names a mock file or uses the made-up key', async () => {
  const sent = [];
  const respond = createResponder({ rules: readCeiling({ PROVIDER_MODE: 'mixed', LIVE_ROUTE_ALLOWLIST: 'fal:bytedance/*' }), ffmpeg, goOut: async (request) => { sent.push([request.method, request.url, request.redirect]); return new Response('{"upload_url":"https://signed.example.com/a"}'); } });
  const ask = (url, init) => respond(new Request(url, init));
  assert.equal((await ask('https://signed.example.com/a', { method: 'PUT', body: 'x' })).status, 501);
  assert.equal((await ask(FAL, { method: 'POST', body: '{"image_url":"https://mock.invalid/x"}' })).status, 422);
  assert.equal((await ask('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': 'mock-key' } })).status, 200);
  assert.deepEqual(sent, []);
  await ask('https://rest.fal.ai/storage/upload/initiate', { method: 'POST', body: '{}' });
  await ask('https://signed.example.com/a', { method: 'PUT', body: 'x' });
  await ask(FAL, { method: 'POST', body: '{"prompt":"x"}' });
  assert.deepEqual(sent.map(([method, , redirect]) => [method, redirect]), [['POST', 'error'], ['PUT', 'error'], ['POST', 'error']]);
});

test('an address of somebody else cannot ask for more than this mode makes', () => {
  assert.equal(readId('/mock-v-6000-9998x9998-1-ok-0-0001-x/0.mp4'), null);
  assert.equal(readId('/mock-v-50-1281x720-1-ok-0-0001-x/0.mp4'), null);
  assert.equal(readId('/mock-v-9999-1280x720-1-ok-0-0001-x/0.mp4').seconds, 120);
});

test('more files at once than can be made are refused, not kept waiting in memory', async () => {
  const job = (seed) => ({ kind: 'image', seconds: 0.5, width: 64, height: 64, count: 1, outcome: 'ok', readyAt: 0, seed: seed.toString(16).padStart(4, '0'), model: 'x' });
  const made = await Promise.allSettled(Array.from({ length: 60 }, (_, index) => makeMedia(ffmpeg, job(index))));
  assert.equal(made.filter(({ status }) => status === 'fulfilled').length, 52);
  assert.equal((await makeMedia(ffmpeg, job(99))).type, 'image/png');
});

test('the server asks through the same answers, and reaches only this computer', () => inFolder(async (folder) => {
  const target = { fetch: async (input) => new Response(`real ${input.url ?? input}`) };
  const warned = [];
  const mode = createProviderMode({ env: { PROVIDER_MODE: 'mock' }, folder, ffmpeg, warn: (text) => warned.push(text) });
  mode.guardFetch(target);
  assert.equal((await target.fetch('https://fal.ai/pricing')).status, 501);
  assert.equal(await (await target.fetch('http://127.0.0.1:8188/x')).text(), 'real http://127.0.0.1:8188/x');
  await assert.rejects(target.fetch('http://example.com/'), /Nothing was sent/);
  await assert.rejects(target.fetch(FAL, { method: 'POST', body: '[[mock:ambiguous]]' }), /fetch failed/);
  assert.throws(() => mode.refuse('A local agent'), /off in the mock mode/);
  assert.equal(mode.staysHere('wss://example.com/'), false);
  assert.equal(mode.staysHere('http://localhost:8188/'), true);
}));

test('the choice counts from the next start and never lifts the ceiling', () => inFolder(async (folder) => {
  const start = (env = {}) => {
    const handlers = {};
    const mode = createProviderMode({ env, folder, ffmpeg, warn: () => undefined });
    mode.register({ handle: (name, run) => { handlers[name] = run; } });
    return { mode, handlers };
  };
  const first = start();
  assert.deepEqual(first.handlers['providerMode:choose'](null, 'mock'), { mode: 'live', ceiling: 'live', chosen: 'mock' });
  assert.throws(() => first.handlers['providerMode:choose'](null, 'mixed'), /Not a mode/);
  const second = start();
  assert.equal(second.mode.mode, 'mock');
  for (const damaged of ['{"mode":', 'null', '{"mode":"mokc"}']) {
    fs.writeFileSync(path.join(folder, 'provider-mode.json'), damaged);
    assert.equal(start().mode.mode, 'mock', damaged);
  }
  second.handlers['providerMode:choose'](null, 'live');
  assert.equal(start().mode.mode, 'live');
  assert.equal(start({ PROVIDER_MODE: 'mock' }).mode.mode, 'mock');
  const mixed = start({ PROVIDER_MODE: 'mixed', LIVE_ROUTE_ALLOWLIST: 'fal:a/*,fal:b/*,runway' }).mode;
  assert.deepEqual([mixed.mode, mixed.live], ['mixed', ['fal:a/*', 'fal:b/*', 'runway:*']]);
  assert.deepEqual([first.mode.mode, first.mode.live], ['live', []]);
}));

test('the live mode installs nothing', () => inFolder(async (folder) => {
  const mode = createProviderMode({ env: {}, folder, ffmpeg });
  const real = () => undefined;
  const target = { fetch: real };
  mode.guardFetch(target);
  mode.refuse('A local agent');
  assert.equal(target.fetch, real);
  assert.equal(mode.staysHere('http://example.com/'), true);
}));

test('voices can be described, made and copied, and end (#175)', async () => {
  const media = async (job, index) => makeMedia(ffmpeg, job, index);
  const runway = 'https://api.dev.runwayml.com/v1/voices';
  const preview = await parsed(post(`${runway}/preview`, { prompt: 'A calm voice', model: 'x' }), { media });
  assert.match(preview.body.url, /\.mp3/);
  assert.ok(preview.body.durationSecs > 0);
  assert.equal((await answerFor(post(`${runway}/preview`, { prompt: 'x [[mock:fail=moderation]]' }), { media })).status, 422);
  const made = await parsed(post(runway, { name: 'Vera', from: {} }), {});
  assert.deepEqual(await parsed({ url: `${runway}/${made.body.id}` }, {}).then(({ body }) => [body.id, body.status]), [made.body.id, 'READY']);
  assert.equal((await answerFor({ url: `${runway}/${made.body.id}`, method: 'DELETE' }, {})).status, 204);
  const eleven = 'https://api.elevenlabs.io/v1';
  const { text, previews: [first] } = (await parsed(post(`${eleven}/text-to-voice/design`, { voice_description: 'x' }), { media })).body;
  assert.ok(Buffer.from(first.audio_base_64, 'base64').length > 1000);
  assert.ok(first.generated_voice_id);
  assert.ok(text.length >= 100, 'the page wants 100 characters before it makes the voice');
  assert.ok((await parsed(post(`${eleven}/text-to-voice`, { generated_voice_id: 'mock' }), {})).body.voice_id);
  assert.ok((await parsed(post(`${eleven}/voices/add`, {}), {})).body.voice_id);
});
