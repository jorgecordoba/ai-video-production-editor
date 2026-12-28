/**
 * Each provider from a page of the local server (#119): the services as they are, their requests over real HTTP to the
 * server, and what it would send. Nothing leaves: `sendOnce` is the internet of this test.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
    g.fetch = relayedFetch(page.ask, server.origin, asPage);
  });
  after(async () => { g.fetch = ownFetch; page.close(); await new Promise((resolve) => { setTimeout(resolve, 50); }); await server.close(); rmSync(root, { recursive: true, force: true }); });

  const load = async (name: string) => {
    const outfile = join(root, `${name}.mjs`);
    await build({ entryPoints: [join(process.cwd(), 'src/services', `${name}.ts`)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'process.env.API_KEY': '""', 'import.meta.env': '{}' }, banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } });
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
