/**
 * Each provider from a page of the local server (#119): the services as they are, their requests over real HTTP to the
 * server, and what it would send. Nothing leaves: `sendOnce` is the internet of this test.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { connectHttpBackend, type HttpConnection } from '../src/backend/httpAdapter.ts';
import { installKeptKeys, moveKeysToServer } from '../src/backend/pageKeys.ts';
import { KEY_OWNERS, PROVIDER_KEYS, type KeyOwner } from '../src/backend/providerKeys.ts';
import { noteFileRead, relayedFetch } from '../src/backend/providerTransport.ts';
import { writeId } from './services/mock/mock-media.js';
import { startStudioServer } from './studioServer.ts';

const keyOf = (owner: KeyOwner) => (owner === 'higgsfield' ? 'higgsfield-id:secret' : `the-real-${owner}-key`);
const IMAGE = { base64: 'QUJD', mimeType: 'image/png' };
type Case = { service: string; run: (service: any) => Promise<unknown>; url: RegExp; header: [string, string]; };
const CASES: Partial<Record<KeyOwner, Case>> = {
  runway: { service: 'runwayService', run: ({ generateSpeechWithRunway }) => generateSpeechWithRunway({ model: 'eleven_multilingual_v2', promptText: 'Hello', voice: { type: 'runway-preset', presetId: 'Maya' } }), url: /^https:\/\/api\.dev\.runwayml\.com\/v1\//, header: ['authorization', 'Bearer '] },
  gemini: { service: 'geminiService', run: ({ generateImageWithNano }) => generateImageWithNano('A lamp', '16:9'), url: /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[\w.-]+:generateContent$/, header: ['x-goog-api-key', ''] },
  fal: { service: 'falAiService', run: ({ runFalQueue }) => runFalQueue('fal-ai/wan', { prompt: 'x' }), url: /^https:\/\/queue\.fal\.run\/fal-ai\/wan$/, header: ['authorization', 'Key '] },
  replicate: { service: 'replicateService', run: ({ generateImageWithZImage }) => generateImageWithZImage('A lamp'), url: /^https:\/\/api\.replicate\.com\/v1\//, header: ['authorization', 'Bearer '] },
  elevenlabs: { service: 'elevenLabsService', run: ({ generateSpeechWithElevenLabs }) => generateSpeechWithElevenLabs('Hello', { voiceId: 'abc' }), url: /^https:\/\/api\.elevenlabs\.io\/v1\//, header: ['xi-api-key', ''] },
  higgsfield: { service: 'higgsfieldService', run: ({ runHiggsfieldQueue }) => runHiggsfieldQueue('soul/image', { prompt: 'x' }), url: /^https:\/\/api\.higgsfield\.ai\/soul\/image$/, header: ['authorization', 'Key '] },
  xai: { service: 'xaiService', run: ({ generateImageWithGrok }) => generateImageWithGrok('A lamp'), url: /^https:\/\/api\.x\.ai\/v1\/images\/generations$/, header: ['authorization', 'Bearer '] },
  byteplus: { service: 'byteplusService', run: ({ generateImageWithBytePlusSeedream, BYTEPLUS_MODELS }) => generateImageWithBytePlusSeedream('A lamp', { model: BYTEPLUS_MODELS.SEEDREAM_55 }), url: /^https:\/\/ark\.ap-southeast\.bytepluses\.com\/api\/v3\/images\/generations$/, header: ['authorization', 'Bearer '] },
  machgen: { service: 'machgenService', run: ({ uploadToMachgen }) => uploadToMachgen(IMAGE), url: /^https:\/\/api\.machgen\.ai\/api\/v0\/upload$/, header: ['authorization', 'Bearer '] },
  ltx: { service: 'ltxService', run: ({ createLtxVideoToVideoHdrClient }) => createLtxVideoToVideoHdrClient().submitVideoToHdr('https://cdn.example.com/a.mp4'), url: /^https:\/\/api\.ltx\.video\/v2\/video-to-video-hdr$/, header: ['authorization', 'Bearer '] },
  sandai: { service: 'magi2Service', run: ({ runMagi2 }) => runMagi2('A lamp', { host: 'sandai' }), url: /^https:\/\/api\.sand\.ai\/compatible\/ark\/api\/v3\/contents\/generations\/tasks$/, header: ['authorization', 'Bearer '] },
  wavespeed: { service: 'magi2Service', run: ({ runMagi2 }) => runMagi2('A lamp', { host: 'wavespeed' }), url: /^https:\/\/api\.wavespeed\.ai\/api\/v3\//, header: ['authorization', 'Bearer '] },
  brave: { service: 'braveSearchService', run: async ({ searchBrave }) => { throw new Error((await searchBrave('lamps')).error); }, url: /^https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search\?/, header: ['x-subscription-token', ''] },
  unsplash: { service: 'unsplashService', run: ({ searchUnsplashPhotos }) => searchUnsplashPhotos('lamps'), url: /^https:\/\/api\.unsplash\.com\/search\/photos\?/, header: ['authorization', 'Client-ID '] },
};

/** Every place of the services that starts paid work (`submitPaid`). */
const PAID: Array<[string, (service: any) => Promise<unknown>]> = [
  ['runwayService', (s) => s.generateSpeechWithRunway({ model: 'eleven_v4', promptText: 'Hello' })],
  ['runwayService', (s) => s.previewRunwayVoice('Deep', 'm')],
  ['runwayService', (s) => s.createRunwayVoice({ name: 'x' })],
  ['geminiService', (s) => s.generateImageWithNano('A lamp')],
  ['geminiService', (s) => s.generateImageWithGemini3Pro('A lamp', '16:9', '1K')],
  ['geminiService', (s) => s.generateImageWithReferences('A lamp', [IMAGE])],
  ['geminiService', (s) => s.editImage('A lamp', IMAGE)],
  ['geminiService', (s) => s.generateVideoWithGeminiOmni('A lamp', { aspectRatio: '16:9', resolution: '720p', durationSeconds: 5 })],
  ['falAiService', (s) => s.runFalQueue('fal-ai/wan', { prompt: 'x' })],
  ['replicateService', (s) => s.generateImageWithZImage('A lamp')],
  ['replicateService', (s) => s.startFastFluxLoraTraining({ destination: 'a/b', inputImagesUrl: 'https://cdn.example.com/a.zip', triggerWord: 'x' })],
  ['elevenLabsService', (s) => s.generateSpeechWithElevenLabs('Hello', { voiceId: 'abc' })],
  ['elevenLabsService', (s) => s.designElevenLabsVoice({ model_id: 'm' })],
  ['elevenLabsService', (s) => s.cloneElevenLabsVoice({ name: 'x', files: [{ blob: new Blob(['x']), name: 'a.wav' }] })],
  ['higgsfieldService', (s) => s.runHiggsfieldQueue('soul/image', { prompt: 'x' })],
  ['xaiService', (s) => s.generateImageWithGrok('A lamp')],
  ['xaiService', (s) => s.generateVideoWithGrok({ prompt: 'A lamp' })],
  ['byteplusService', (s) => s.generateImageWithBytePlusSeedream('A lamp')],
  ['byteplusService', (s) => s.generateVideoWithBytePlusSeedance25('A lamp')],
  ['machgenService', (s) => s.generateImageWithMachgen('HiDream-O1-Image', 'A lamp')],
  ['ltxService', (s) => s.createLtxVideoToVideoHdrClient().submitVideoToHdr('https://cdn.example.com/a.mp4')],
  ['magi2Service', (s) => s.runMagi2('A lamp', { host: 'sandai' })],
  ['magi2Service', (s) => s.runMagi2('A lamp', { host: 'wavespeed' })],
];

describe('every provider works from a page of the local server', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'studio-providers-')));
  const g = globalThis as any;
  const ownFetch = globalThis.fetch;
  const browser = new Map<string, string>(KEY_OWNERS.map((owner) => [PROVIDER_KEYS[owner], keyOf(owner)]));
  class FakeStorage { getItem(name: string) { return browser.get(name) ?? null; } setItem(name: string, value: string) { browser.set(name, value); } removeItem(name: string) { browser.delete(name); } }
  const sent: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const heard: string[] = [];
  let server: Awaited<ReturnType<typeof startStudioServer>>;
  let page: HttpConnection;

  before(async () => {
    const films = join(root, 'films');
    mkdirSync(join(root, 'dist'));
    mkdirSync(films);
    server = await startStudioServer({
      dataFolder: join(root, 'data'), dist: join(root, 'dist'), roots: [films], port: 0, env: {},
      sendOnce: async ({ url, headers, body }) => { sent.push({ url: url.href, headers, body: Buffer.from(body ?? []).toString() }); return Response.json({ error: { message: 'No such thing today' }, detail: 'No such thing today', message: 'No such thing today', errors: ['No such thing today'] }, { status: 422 }); },
    });
    const start = new URL(server.startAddress());
    const { cookie, key } = await new Promise<{ cookie: string; key: string }>((resolve) => { httpRequest(start, ({ headers }) => resolve({ cookie: headers['set-cookie']![0].split(';')[0], key: headers.location!.split('=')[1] })).end(); });
    const asPage: typeof fetch = async (input, init) => {
      const answer = await ownFetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), cookie, origin: server.origin, 'sec-fetch-site': 'same-origin' } });
      if (!String(input).endsWith('/events')) { const text = `${JSON.stringify([...answer.headers])}${Buffer.from(answer.headers.get('x-studio-relay') ?? '', 'base64url')}${await answer.clone().text()}`; heard.push(text); }
      return answer;
    };
    page = await connectHttpBackend(`${server.origin}/api/v1`, key, asPage);
    const storage = new FakeStorage();
    installKeptKeys(FakeStorage.prototype, await moveKeysToServer(storage, page.client.providers!, page.keys));
    g.localStorage = storage;
    g.window = globalThis;
    g.studioBackend = { paidJobs: page.client.paidJobs };
    g.fetch = relayedFetch(page.ask, server.origin, asPage);
  });
  after(async () => { g.fetch = ownFetch; page.close(); await new Promise((resolve) => { setTimeout(resolve, 50); }); await server.close(); rmSync(root, { recursive: true, force: true }); });

  const load = async (name: string) => {
    const outfile = join(root, `${name}.mjs`);
    // Each bundle has its own copy of the transport, which in the app is one.
    await build({ stdin: { contents: `export * from './src/services/${name}.ts'; import { sendThroughServer } from './src/backend/providerTransport.ts'; sendThroughServer(true);`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'process.env.API_KEY': '""', 'import.meta.env': '{}' }, banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } });
    return import(pathToFileURL(outfile).href);
  };

  test('the keys that were in the browser are in the server, and only there', () => {
    assert.deepEqual([...browser.keys()], []);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(root, 'data/provider-keys.json'), 'utf8'))).sort(), [...KEY_OWNERS].sort());
    assert.deepEqual([...Object.keys(CASES), 'huggingface'].sort(), [...KEY_OWNERS].sort(), 'each one is tried below; huggingface in studioServer.test.ts');
  });

  for (const [owner, { service, run, url, header: [name, lead] }] of Object.entries(CASES) as Array<[KeyOwner, Case]>) test(`${owner}: its request leaves with its key, and its answer comes back`, async () => {
    sent.length = 0;
    await assert.rejects(run(await load(service)), /No such thing today|\b422\b/);
    const [first] = sent;
    assert.match(first.url, url);
    assert.equal(first.headers[name], `${lead}${keyOf(owner)}`);
    for (const { headers } of sent) assert.ok(!Object.keys(headers).some((header) => /^(origin|cookie|referer|sec-|x-studio)/.test(header)), 'nothing of the page goes with it');
  });

  test('each paid request carries its record, so that the server sends it once (#127)', async () => {
    const services = new Map(await Promise.all([...new Set(PAID.map(([name]) => name))].map(async (name) => [name, await load(name)] as const)));
    const calls = readdirSync(join(process.cwd(), 'src/services')).filter((name) => /^(?!paidSubmit).*(?<!test)\.ts$/.test(name)).flatMap((name) => [...readFileSync(join(process.cwd(), 'src/services', name), 'utf8').matchAll(/\b(submitPaid|sendPaid)(<[^(]*>)?\(\s*[^)]/g)]);
    // Three are not below: `sendPaid` itself, and Veo and Imagen, which Google shut down.
    assert.equal(calls.length - 3, PAID.length - 1, 'a new place that pays has to be in PAID too (MAGI-2 has two hosts in one place)');
    for (const [name, run] of PAID) {
      sent.length = 0;
      await assert.rejects(run(services.get(name)), /No such thing today|\b422\b/, `${name} ${run}`);
      assert.match(sent.at(-1)!.headers['idempotency-key'] ?? '', /^[\da-f-]{36}$/, `${name} ${run}`);
    }
    assert.deepEqual(await page.client.paidJobs!.open({ folderPath: '' }), [], 'they were refused');
  });

  test('no answer of the server has a key in it', () => {
    assert.ok(heard.length > KEY_OWNERS.length);
    for (const owner of KEY_OWNERS) assert.ok(!heard.some((text) => text.includes(keyOf(owner))), owner);
  });

  test('a large file of the project is read by the server, and the whole request reaches the provider', async () => {
    const folderPath = join(root, 'films/one');
    await page.client.project!.initFolder({ folderPath });
    const bytes = new Uint8Array(12 * 1024 * 1024).fill(7);
    await page.client.project!.saveProject({ folderPath, project: { version: 3, name: 'one' }, assets: [{ relativePath: 'media/images/a ñ.png', data: bytes }] });
    const { projectId } = await page.client.project!.loadProject({ folderPath });
    const address = `${server.origin}/api/v1/projects/${projectId}/files/media/images/${encodeURIComponent('a ñ.png')}`;
    const base64 = Buffer.from(bytes).toString('base64');
    noteFileRead(base64, address);
    sent.length = 0;
    const asked = await fetch('https://queue.fal.run/fal-ai/wan', { method: 'POST', body: JSON.stringify({ image_url: `data:image/png;base64,${base64}` }) });
    assert.equal(asked.status, 422);
    assert.deepEqual(JSON.parse(sent[0].body), { image_url: `data:image/png;base64,${base64}` });
    // Not a file of the project, whatever its address says.
    writeFileSync(join(root, 'secret.png'), 'x');
    const other = 'QUJE'.repeat(30_000);
    for (const wrong of [`${server.origin}/api/v1/projects/${projectId}/files/..%2f..%2fsecret.png`, pathToFileURL(join(root, 'secret.png')).href, join(root, 'data/provider-keys.json')]) {
      noteFileRead(other, wrong);
      await assert.rejects(fetch('https://queue.fal.run/fal-ai/wan', { method: 'POST', body: other }), Error, wrong);
    }
    assert.equal(sent.length, 1);
    await assert.rejects(page.client.project!.readFile!({ filePath: join(root, 'data/provider-keys.json') }), /outside|keys/);
  });

  test('the page can change a key and forget it, and hears of the changes of another tab', async () => {
    const heardKeys: unknown[] = [];
    page.client.providers!.onKeys((keys) => { heardKeys.push(keys); });
    for (let tries = 0; !heardKeys.length && tries < 100; tries += 1) { await page.client.providers!.setKey({ provider: 'fal', key: 'another-fal-key' }); await new Promise((resolve) => { setTimeout(resolve, 20); }); }
    assert.equal((heardKeys[0] as any).fal, 'stored');
    assert.equal((await page.client.providers!.deleteKey({ provider: 'fal' })).fal, undefined);
    await assert.rejects(page.client.providers!.setKey({ provider: 'fal', key: 'no' }), /not an API key/);
    await assert.rejects(fetch('https://queue.fal.run/fal-ai/wan', { method: 'POST', headers: { Authorization: 'Key studio-server:keeps-this-key' }, body: '{}' }), /fal API key is missing.*Nothing was sent/);
  });
});

test('a request that is lost is not sent again by any tab nor after a restart, and only the user clears it (#127)', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'studio-providers-')));
  const folderPath = join(root, 'films/one');
  mkdirSync(join(root, 'dist'));
  mkdirSync(folderPath, { recursive: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sent: string[] = [];
  const FAL = 'https://queue.fal.run/fal-ai/wan';
  const start = async (mode: NodeJS.ProcessEnv) => {
    const server = await startStudioServer({ dataFolder: join(root, 'data'), dist: join(root, 'dist'), roots: [join(root, 'films')], port: 0, env: { STUDIO_FAL_API_KEY: 'a-fal-key', ...mode }, sendOnce: async ({ url }) => { sent.push(url.href); return Response.json({ request_id: 'again' }); } });
    const { cookie, key } = await new Promise<{ cookie: string; key: string }>((resolve) => { httpRequest(server.startAddress(), ({ headers }) => resolve({ cookie: headers['set-cookie']![0].split(';')[0], key: headers.location!.split('=')[1] })).end(); });
    const own: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), cookie, origin: server.origin, 'sec-fetch-site': 'same-origin' } });
    const pages: HttpConnection[] = [];
    const tab = async () => { const page = await connectHttpBackend(`${server.origin}/api/v1`, key, own); pages.push(page); return { page, jobs: page.client.paidJobs!, own, fetch: relayedFetch(page.ask, server.origin, own) }; };
    return { tab, origin: server.origin, close: async () => { pages.forEach((page) => page.close()); await new Promise((resolve) => { setTimeout(resolve, 50); }); await server.close(); } };
  };
  const jobId = 'lost-job-0001';
  const post = (ask: typeof fetch) => ask(FAL, { method: 'POST', headers: { 'X-Studio-Paid-Job': jobId }, body: '{"prompt":"A cat [[mock:ambiguous]]"}' });
  const listed = async (jobs: { open: (about: { folderPath: string }) => Promise<Array<{ jobId: string; state: string }>> }) => (await jobs.open({ folderPath })).map((job) => `${job.jobId} ${job.state}`);

  const first = await start({ PROVIDER_MODE: 'mock' });
  try {
    const [one, two] = [await first.tab(), await first.tab()];
    assert.equal((await one.jobs.begin({ jobId, provider: 'fal', label: 'fal · Wan', kind: 'video', folderPath })).isNew, true);
    await assert.rejects(post(one.fetch), /connection was lost/);
    assert.deepEqual(await listed(one.jobs), [`${jobId} unknown`], 'the server wrote it, whatever the page does');
    for (const { fetch: again } of [one, two]) await assert.rejects(post(again), /sent before, so it was not sent again/);
    // What this mode made, used before any save wrote it in the project.
    const frame = `${first.origin}/api/v1/projects/mock-media/files/${writeId({ kind: 'video', seconds: 20, width: 1280, height: 720, count: 1, outcome: 'ok', readyAt: 1, seed: 'abcd', model: 'take' })}/0.mp4`;
    const base64 = Buffer.from(await (await one.own(frame)).arrayBuffer()).toString('base64');
    noteFileRead(base64, frame);
    assert.ok(base64.length > 100_000, 'too small to be sent by its address');
    const filmed = await one.fetch(FAL, { method: 'POST', body: JSON.stringify({ prompt: 'It moves', image_url: `data:video/mp4;base64,${base64}` }) });
    assert.match(JSON.stringify(await filmed.json()), /IN_QUEUE/);
  } finally { await first.close(); }
  // In the live mode, where anything that leaves is counted.
  for (let time = 0; time < 2; time += 1) {
    const next = await start({ PROVIDER_MODE: 'live' });
    try {
      const { jobs, fetch: again } = await next.tab();
      assert.deepEqual(await listed(jobs), [`${jobId} unknown`]);
      assert.equal((await jobs.begin({ jobId, provider: 'fal', label: 'fal · Wan', kind: 'video', folderPath })).isNew, false);
      await assert.rejects(post(again), /sent before, so it was not sent again/);
      if (time) { await jobs.checked({ jobIds: [jobId] }); assert.deepEqual(await listed(jobs), []); await assert.rejects(post(again), /not sent again/); }
    } finally { await next.close(); }
  }
  assert.deepEqual(sent, []);
});
