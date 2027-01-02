// Keys and requests to the providers (#119). Nothing leaves: `sendOnce` is the internet of these tests.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { LookupAddress } from 'node:dns';
import { createServer, globalAgent } from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createProviderMode } from './services/mock/mock-gate.js';
import { KEPT_KEY, KEY_OWNERS } from '../src/backend/providerKeys.ts';
import paidJobsModule from './services/paid-jobs.js';
import { createKeys, type Keys } from './keys.ts';
import { PROVIDER_API_HOST } from '../src/utils/providerMedia.ts';
import { isPublicAddress, publicLookup, sendLocal, type SendOnce } from './outside.ts';
import type { Page } from './pages.ts';
import { createRelay, hideIn, PROVIDER_RULES, type RelayRequest } from './relay.ts';

const KEY = 'real-fal-key:a+b/c';
const folderOf = (t: TestContext) => { const folder = mkdtempSync(join(tmpdir(), 'studio-server-keys-')); t.after(() => rmSync(folder, { recursive: true, force: true })); return folder; };
const setUp = async (t: TestContext, answer: (sent: Parameters<SendOnce>[0], keys: Keys) => Promise<Response> = async () => Response.json({}), { mode = {} as NodeJS.ProcessEnv, env = { STUDIO_FAL_API_KEY: KEY, STUDIO_HIGGSFIELD_API_KEY: 'id-one:secret', STUDIO_GEMINI_API_KEY: 'google+key' } as NodeJS.ProcessEnv } = {}) => {
  const folder = folderOf(t);
  const sent: Array<{ url: string; method: string; headers: Record<string, string>; body: string }> = [];
  const providerMode = createProviderMode({ env: mode, folder, ffmpeg: '', warn: () => {} });
  const keys = await createKeys({ folder, env });
  const server = { isClosing: false };
  const paidJobs = paidJobsModule.createPaidJobs({ dataFolder: folder });
  const { relay } = createRelay({
    keys,
    paidJobs,
    isClosing: () => server.isClosing,
    inMode: providerMode.through,
    readFile: async (address) => { if (!address.startsWith('ours/')) throw new Error('Not ours'); return Buffer.from(`file ${address}`); },
    mediaRoot: () => 'http://127.0.0.1:4310/api/v1/projects',
    assertLocal: async (url) => { if (!url.startsWith('http://127.0.0.1:')) throw new Error('Not allowed'); },
    sendOnce: async (request) => { sent.push({ url: request.url.href, method: request.method, headers: request.headers, body: Buffer.from(request.body ?? []).toString() }); return answer(request, keys); },
  });
  return { keys, sent, server, paidJobs, ask: (url: string, asked: Partial<RelayRequest> = {}, body = '') => relay({ url, method: 'GET', headers: {}, ...asked }, Buffer.from(body), {} as Page) };
};
const refused = (work: Promise<unknown>, reason: RegExp) => assert.rejects(work, (error: Error) => error.constructor.name === 'Refused' && reason.test(error.message));

test('paid work leaves once with its record, which knows what became of it (#127)', async (t) => {
  let reply: () => Response = () => Response.json({}, { status: 429 });
  const { sent, paidJobs, ask, server } = await setUp(t, async () => reply());
  const jobId = 'paid-job-0001';
  const post = (more: Partial<RelayRequest> = {}) => ask('https://queue.fal.run/fal-ai/wan', { method: 'POST', jobId, ...more }, '{}');
  await refused(post(), /not recorded/);
  await paidJobs.begin({ jobId, provider: 'fal', label: 'x', kind: 'video' });
  await refused(ask('https://queue.fal.run/fal-ai/wan', { method: 'DELETE', jobId }), /does not send this/);
  assert.equal((await post()).response.status, 429);
  server.isClosing = true;
  await refused(post(), /stopping/);
  server.isClosing = false;
  reply = () => { throw new TypeError('cut'); };
  await assert.rejects(post(), /cut/);
  assert.equal((await paidJobs.get(jobId))!.state, 'unknown', 'without a word of the page');
  reply = () => Response.json({ request_id: '1' });
  await assert.rejects(post(), (error: Error) => error.constructor.name === 'Error' && /sent before/.test(error.message)); // a refusal would be taken for one that is not paid
  assert.deepEqual(sent.map(({ headers }) => headers['idempotency-key']), [jobId, jobId]);
  // The status of the work, and what is not paid, go as always.
  for (const more of [{ method: 'GET' }, { jobId: undefined }]) assert.equal((await post(more)).response.status, 200);
  assert.equal(sent.at(-1)!.headers['idempotency-key'], undefined);
});

test('the key is put in for its own provider only, in the header or the address, and never comes back', async (t) => {
  const { sent, ask } = await setUp(t, async ({ url }) => (url.hostname === 'queue.fal.run'
    ? new Response(`{"echo":"${KEY}","id":"7"}`, { status: 201, headers: { 'content-type': 'application/json', 'set-cookie': 'a=b', 'x-fal-request-id': KEY } })
    : new Response(null, { headers: { 'x-goog-upload-url': `${url.href}&upload_id=1` } })));
  const { response } = await ask('https://queue.fal.run/fal-ai/wan', { method: 'POST', headers: { Authorization: `Key ${KEPT_KEY}`, Cookie: 'x=y', Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' } }, '{"prompt":"x"}');
  assert.deepEqual(sent[0], { url: 'https://queue.fal.run/fal-ai/wan', method: 'POST', headers: { authorization: `Key ${KEY}`, 'content-type': 'application/json' }, body: '{"prompt":"x"}' });
  assert.equal(response.status, 201);
  assert.deepEqual([response.headers.get('set-cookie'), response.headers.get('x-fal-request-id')], [null, KEPT_KEY]);
  assert.deepEqual(await response.json(), { echo: KEPT_KEY, id: '7' });

  // Google's address for a file has the key of the first request in it.
  const start = await ask(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${KEPT_KEY}`, { method: 'POST' });
  assert.equal(sent[1].url, 'https://generativelanguage.googleapis.com/upload/v1beta/files?key=google%2Bkey');
  const next = start.response.headers.get('x-goog-upload-url')!;
  assert.doesNotMatch(next, /google(%2B|\+)key/);
  await ask(next, { method: 'POST' }, 'bytes');
  assert.equal(new URL(sent[2].url).searchParams.get('key'), 'google+key');

  // Other hosts, also those that look like it, get none, and one without a key is not asked.
  for (const url of ['https://fal.media/a.png', 'https://queue.fal.run.evil.example/a', 'https://evil.example/?u=queue.fal.run']) await refused(ask(url, { headers: { Authorization: `Key ${KEPT_KEY}` } }), /gets no API key/);
  await refused(ask('https://api.x.ai/v1/videos/1', { headers: { Authorization: `Bearer ${KEPT_KEY}` } }), /xai API key is missing/);
  assert.equal(sent.length, 3);
});

test('only the work of the list leaves; reading may go to any public address, and nowhere at home', async (t) => {
  const { sent, ask } = await setUp(t);
  for (const [method, url] of [['POST', 'https://evil.example/x'], ['DELETE', 'https://api.replicate.com/v1/predictions'], ['POST', 'https://api.replicate.com/v1/deployments'], ['POST', 'https://api.elevenlabs.io/v1/user/subscription'], ['PUT', 'https://queue.fal.run/a/b'], ['POST', 'https://queue.fal.run/a%2f..%2fb/c'], ['POST', 'https://api.search.brave.com/res/v1/web/search'], ['POST', 'https://api.dropboxapi.com/2/files/delete_v2']]) await refused(ask(url, { method }), /does not send this/);
  for (const url of ['http://example.com/a.png', 'https://localhost/a', 'https://192.168.1.1/a', 'https://router.lan/a', 'https://example.com:8443/a', 'https://user:pass@example.com/a']) await assert.rejects(ask(url), url);
  for (const wrong of [{ method: 'TRACE' }, { url: 'nothing' }, { url: 7 }]) await refused(ask('https://example.com/a', wrong as Partial<RelayRequest>), /not a request/);
  assert.deepEqual(sent, []);
  await ask('https://commons.wikimedia.org/w/api.php?x=1');
  // What the services of the app send today.
  for (const [method, url] of [['POST', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent'], ['POST', 'https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-generate-preview:predictLongRunning'], ['POST', 'https://generativelanguage.googleapis.com/v1beta/interactions'], ['PUT', 'https://queue.fal.run/fal-ai/wan/requests/a-1/cancel'], ['POST', 'https://api.replicate.com/v1/models/black-forest-labs/flux-2/predictions'], ['POST', 'https://api.dev.runwayml.com/v1/image_to_video'], ['DELETE', 'https://api.dev.runwayml.com/v1/tasks/a-1'], ['PATCH', 'https://api.dev.runwayml.com/v1/voices/a-1'], ['POST', 'https://api.elevenlabs.io/v1/text-to-speech/abc?output_format=mp3'], ['POST', 'https://api.elevenlabs.io/v1/voices/abc/edit'], ['POST', 'https://api.x.ai/v1/images/generations'], ['POST', 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks'], ['POST', 'https://api.higgsfield.ai/kling-video/v3/pro'], ['POST', 'https://api.machgen.ai/api/v0/generate'], ['POST', 'https://api.ltx.video/v2/video-to-video-hdr'], ['POST', 'https://api.sand.ai/v1/assets'], ['POST', 'https://api.wavespeed.ai/api/v3/sand-ai/magi-2/image-to-video']]) await ask(url, { method }, '{}');
  assert.equal(sent.length, 18);
  assert.deepEqual(Object.keys(PROVIDER_RULES).sort(), [...KEY_OWNERS].sort());
});

test('a server that is stopping sends no more work, and says that it did not', async (t) => {
  const { sent, server, ask } = await setUp(t);
  server.isClosing = true;
  await refused(ask('https://queue.fal.run/fal-ai/wan', { method: 'POST' }, '{}'), /server is stopping/);
  assert.deepEqual(sent, []);
});

test('a redirect is followed only when reading, without the key, and not to a private address', async (t) => {
  const { sent, ask } = await setUp(t, async ({ url }) => (url.hostname === 'cdn.example.com' ? new Response('video') : new Response(null, { status: 302, headers: { location: url.pathname === '/loop' ? '/loop' : url.searchParams.get('to') ?? 'https://cdn.example.com/v.mp4' } })));
  const { response, url } = await ask('https://queue.fal.run/a/b', { headers: { Authorization: `Key ${KEPT_KEY}`, 'X-Own': '1', Range: 'bytes=0-' } });
  assert.deepEqual([await response.text(), url, sent[1].headers], ['video', 'https://cdn.example.com/v.mp4', { range: 'bytes=0-' }]);
  await refused(ask('https://example.com/?to=https://127.0.0.1/admin'), /this computer/);
  await assert.rejects(ask('https://example.com/loop'), /not followed/);
  await assert.rejects(ask('https://queue.fal.run/a/b', { redirect: 'error' }), /not followed/);
  await assert.rejects(ask('https://queue.fal.run/a/b', { method: 'POST' }, '{}'), (error: Error) => error.constructor.name === 'Error' && /not followed/.test(error.message));
  assert.equal(sent.filter(({ method }) => method === 'POST').length, 1);
});

test('names that lead to this computer or its network are refused at the connection', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'x']) assert.equal(isPublicAddress(address), false, address);
  for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(isPublicAddress(address), true, address);
  const look = (found: LookupAddress[]) => new Promise((resolve) => { publicLookup(((_name: string, _options: object, done: (error: null, found: LookupAddress[]) => void) => done(null, found)) as never)('a.example', { all: true }, (error, addresses) => resolve(error ? (error as NodeJS.ErrnoException).code : addresses)); });
  assert.equal(await look([{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]), 'EPRIVATE');
  assert.deepEqual(await look([{ address: '8.8.8.8', family: 4 }]), [{ address: '8.8.8.8', family: 4 }]);
});

test('files of the project are read here, and only those the request names', async (t) => {
  const { sent, ask } = await setUp(t);
  const marker = (n: number) => `studio-file-00000000-0000-4000-8000-00000000000${n}`;
  const text = (address: string) => Buffer.from(`file ${address}`).toString('base64');
  const file = (n: number, address: string) => ({ marker: marker(n), address, digest: createHash('sha256').update(text(address)).digest('hex') });
  await ask('https://queue.fal.run/a/b', { method: 'POST', files: [file(1, 'ours/a.png'), file(2, 'ours/bb.png')] }, JSON.stringify({ b: marker(2), a: `data:image/png;base64,${marker(1)}`, again: marker(2), text: marker(3) }));
  assert.deepEqual(JSON.parse(sent[0].body), { b: text('ours/bb.png'), a: `data:image/png;base64,${text('ours/a.png')}`, again: text('ours/bb.png'), text: marker(3) });
  await refused(ask('https://queue.fal.run/a/b', { method: 'POST', files: [{ ...file(1, 'ours/a.png'), digest: createHash('sha256').update(text('ours/b.png')).digest('hex') }] }, marker(1)), /changed/);
  await refused(ask('https://queue.fal.run/a/b', { method: 'POST', files: [file(1, 'ours/a.png')] }, 'nothing'), /no place/);
  await refused(ask('https://queue.fal.run/a/b', { method: 'POST', files: [file(1, 'ours/a.png'), file(1, 'ours/a.png')] }, marker(1)), /not well named/);
  await refused(ask('https://queue.fal.run/a/b', { method: 'POST', files: [{ ...file(1, 'ours/a.png'), marker: 'a' }] }, 'a'), /no name/);
  await refused(ask('https://queue.fal.run/a/b', { method: 'POST', files: [file(1, '/etc/passwd')] }, marker(1)), /Not ours/);
  await refused(ask('https://queue.fal.run/a/b', { method: 'POST' }, '{"image_url":"http://127.0.0.1:4310/api/v1/projects/p/files/a.png"}'), /provider cannot open/);
  assert.equal(sent.length, 1);
});

test('a file goes to the address that the provider gave for it, and to no other', async (t) => {
  const storage = 'https://bucket.storage.example.com/up?sign=1';
  const { sent, ask } = await setUp(t, async ({ url }) => (url.pathname === '/files/generate-upload-url' ? Response.json({ upload_url: storage, public_url: 'https://cdn.example.com/a' }) : new Response(null)));
  await refused(ask(storage, { method: 'PUT' }, 'x'), /does not send this/);
  const ticket = await ask('https://api.higgsfield.ai/files/generate-upload-url', { method: 'POST', headers: { Authorization: `Key ${KEPT_KEY}` } }, '{}');
  assert.equal((await ticket.response.json()).upload_url, storage);
  await ask(storage, { method: 'PUT', headers: { 'Content-Type': 'image/png' } }, 'bytes');
  assert.deepEqual([sent[1].body, sent[1].headers], ['bytes', { 'content-type': 'image/png' }]);
  await refused(ask(`${storage}2`, { method: 'PUT' }, 'x'), /does not send this/);
  await refused(ask(storage, { method: 'DELETE' }), /does not send this/);
});

test('a form goes to the address that Runway gave for a file, without the key (#284)', async (t) => {
  const store = 'https://store.example.com/';
  const { sent, ask } = await setUp(t, async ({ url }) => (url.pathname === '/v1/uploads' ? Response.json({ uploadUrl: store, fields: { key: 'a' }, runwayUri: 'runway://a', other: 'https://other.example.com/' }) : new Response(null)), { env: { STUDIO_RUNWAY_API_KEY: KEY } });
  await refused(ask(store, { method: 'POST' }, 'x'), /does not send this/);
  await ask('https://api.dev.runwayml.com/v1/uploads', { method: 'POST', headers: { Authorization: `Bearer ${KEPT_KEY}` } }, '{}');
  await ask(store, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=x' } }, 'form');
  assert.deepEqual([sent[1].url, sent[1].body, sent[1].headers], [store, 'form', { 'content-type': 'multipart/form-data; boundary=x' }]);
  await refused(ask(store, { method: 'PUT' }, 'x'), /does not send this/);
  await refused(ask('https://other.example.com/', { method: 'POST' }, 'x'), /does not send this/);
});

test('in the mock mode and in a test run nothing leaves and no key is used', async (t) => {
  for (const mode of [{ PROVIDER_MODE: 'mock' }, { STUDIO_TEST_MODE: '1', PROVIDER_MODE: 'live' }, { STUDIO_TEST_MODE: 'yes', LIVE_ROUTE_ALLOWLIST: 'fal', PROVIDER_MODE: 'mixed' }]) {
    const { sent, ask } = await setUp(t, undefined, { mode });
    const { response } = await ask('https://queue.fal.run/fal-ai/wan/v2.7/text-to-video', { method: 'POST', headers: { Authorization: `Key ${KEPT_KEY}` } }, '{"prompt":"x"}');
    assert.match((await response.json()).request_id, /^mock-/);
    assert.deepEqual(sent, []);
  }
  // A large answer that was paid comes whole.
  const paid = await setUp(t, async () => new Response(`"${'A'.repeat(34 * 1024 * 1024)}"`, { headers: { 'content-type': 'application/json' } }), { mode: { PROVIDER_MODE: 'mixed', LIVE_ROUTE_ALLOWLIST: 'fal' } });
  assert.equal((await (await paid.ask('https://queue.fal.run/fal-ai/wan', { method: 'POST' }, '{}')).response.text()).length, 34 * 1024 * 1024 + 2);
  // The mixed mode sends its routes, with the key.
  const { sent, ask } = await setUp(t, undefined, { mode: { PROVIDER_MODE: 'mixed', LIVE_ROUTE_ALLOWLIST: 'fal:fal-ai/wan' } });
  await ask('https://queue.fal.run/fal-ai/wan', { method: 'POST', headers: { Authorization: `Key ${KEPT_KEY}` } }, '{}');
  await ask('https://queue.fal.run/fal-ai/other', { method: 'POST', headers: { Authorization: `Key ${KEPT_KEY}` } }, '{}');
  assert.deepEqual(sent.map(({ url, headers }) => [url, headers.authorization]), [['https://queue.fal.run/fal-ai/wan', `Key ${KEY}`]]);
});

test('a program of this computer is reached by its address, and led nowhere else', async (t) => {
  const seen: string[] = [];
  const program = createServer((request, answer) => {
    seen.push(`${request.method} ${request.url} ${request.headers.cookie ?? ''}`);
    if (request.url === '/away') { answer.writeHead(302, { location: 'http://127.0.0.1:1/' }); answer.end(); return; }
    let size = 0; request.on('data', (part) => { size += part.length; }); request.on('end', () => { answer.setHeader('content-type', 'application/json'); answer.end(JSON.stringify({ size })); });
  });
  await new Promise<void>((resolve) => { program.listen(0, '127.0.0.1', resolve); });
  t.after(() => program.close());
  const { ask } = await setUp(t);
  const at = `http://127.0.0.1:${(program.address() as AddressInfo).port}`;
  assert.deepEqual(await (await ask(`${at}/upload/image`, { method: 'POST', headers: { cookie: 'a=b' } }, 'image')).response.json(), { size: 5 });
  assert.equal((await ask(`${at}/away`)).response.status, 302);
  assert.deepEqual(seen, ['POST /upload/image ', 'GET /away ']);
  await refused(ask('http://192.168.1.20:8188/'), /Not allowed/);
});

test('a key is hidden also when it comes in two parts', async () => {
  const hidden = async (...parts: string[]) => new Response(new Response(null).body ?? new ReadableStream<Uint8Array>({ start: (out) => { parts.forEach((part) => out.enqueue(new TextEncoder().encode(part))); out.close(); } }).pipeThrough(hideIn('secret-1', '***'))).text();
  assert.equal(await hidden('a secret-1 b', ' sec', 'ret', '-1secret-1', ' secr'), 'a *** b ****** secr');
  assert.equal(await hidden('sesecret-1'), 'se***');
});

test('an answer does not show the key it was asked with, also when that was changed meanwhile', async (t) => {
  const { ask, keys } = await setUp(t, async ({ url }, all) => { await all.set('gemini', 'the-new-key'); return new Response('{}', { headers: { 'x-goog-upload-url': `https://generativelanguage.googleapis.com/upload?key=${url.searchParams.get('key')}` } }); }, { env: {} });
  await keys.set('gemini', 'the-old-key');
  const { response } = await ask(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(KEPT_KEY)}`, { method: 'POST' }, '{}');
  assert.match(response.headers.get('x-goog-upload-url')!, /keeps-this-key$/);
});

test('a key is hidden in every form an answer may repeat it', async (t) => {
  const key = 'id-1234:se/cret+99';
  const { ask } = await setUp(t, async () => new Response(JSON.stringify({ raw: key, half: 'se/cret+99', address: encodeURIComponent(key) }).replace('se/cret', 'se\\/cret'), { status: 400, statusText: `Bad ${key}` }), { env: { STUDIO_FAL_API_KEY: key } });
  const { response } = await ask('https://queue.fal.run/fal-ai/wan', { method: 'POST', headers: { Authorization: `Key ${KEPT_KEY}` } }, '{}');
  assert.doesNotMatch(`${response.statusText} ${await response.text()}`, /cret/);
  const drawn = await setUp(t, async () => new Response(`<svg>${key}</svg>`, { headers: { 'content-type': 'image/svg+xml' } }), { env: { STUDIO_FAL_API_KEY: key } });
  assert.doesNotMatch(await (await drawn.ask('https://queue.fal.run/a')).response.text(), /cret/);
  const failing = await setUp(t, async () => { throw new Error(`no route to /?key=${encodeURIComponent(key)}`); }, { env: { STUDIO_FAL_API_KEY: key } });
  await assert.rejects(failing.ask('https://queue.fal.run/a'), (error: Error) => /no route/.test(error.message) && !/cret/.test(error.message));
});

test('keys are kept in a file of the user only, in turn, and one given at the start is not changed', async (t) => {
  const folder = folderOf(t);
  const file = join(folder, 'provider-keys.json');
  const env: NodeJS.ProcessEnv = { STUDIO_XAI_API_KEY: 'given-key-1', FAL_API_KEY: 'of-another-program', STUDIO_RUNWAY_API_KEY_FILE: join(folder, 'secret') };
  writeFileSync(join(folder, 'secret'), 'mounted-key\n');
  const keys = await createKeys({ folder, env });
  assert.deepEqual(Object.keys(env), ['FAL_API_KEY'], 'the programs it starts do not get them');
  assert.deepEqual(keys.status(), { xai: 'environment', runway: 'environment' });
  assert.equal(keys.get('runway'), 'mounted-key');
  await Promise.all([keys.set('fal', ' fal-key-1 '), keys.set('gemini', 'gemini-key'), keys.set('fal', 'fal-key-2')]);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { fal: 'fal-key-2', gemini: 'gemini-key' });
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  await assert.rejects(keys.set('xai', 'another-key'), /given where the server is started/);
  await assert.rejects(keys.set('nobody', 'another-key'), /no such provider/);
  for (const wrong of ['', 'short', 'with a space', 'line\r\nX-Other: 1', 'ñññññññññ', `${KEPT_KEY}abc`, 7]) await assert.rejects(keys.set('fal', wrong), /API key|Clear the field/);
  await keys.remove('gemini');
  chmodSync(file, 0o644);
  const again = await createKeys({ folder, env: {} });
  assert.deepEqual(again.status(), { fal: 'stored' });
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600, 'closed again');
  writeFileSync(file, '{');
  await assert.rejects(createKeys({ folder, env: {} }), /cannot be read/);
});

test('on Windows the file gets permissions of its own before it has a key', async (t) => {
  const folder = folderOf(t);
  const ran: Array<[string, string[], string]> = [];
  const run = async (program: string, args: string[]) => { ran.push([program, args, existsSync(args[0]) ? readFileSync(args[0], 'utf8') : '']); return { stdout: '"pc\\me","S-1-5-21-1-2-3-1001"\r\n' }; };
  const keys = await createKeys({ folder, env: { SystemRoot: '/win' }, platform: 'win32', run });
  await keys.set('fal', 'fal-key-1');
  assert.deepEqual([ran[1][0], ran[1][1].slice(1), ran[1][2]], [join('/win', 'System32', 'icacls.exe'), ['/inheritance:r', '/grant:r', '*S-1-5-21-1-2-3-1001:F'], '']);
  const failing = await createKeys({ folder: folderOf(t), env: {}, platform: 'win32', run: async () => ({ stdout: '' }) });
  await assert.rejects(failing.set('fal', 'fal-key-1'), /not saved/);
  assert.deepEqual(failing.status(), {});
  assert.deepEqual(readdirSync(folder), ['provider-keys.json']);
});

test('work whose connection was lost is not said to have never left, and an answer that changes the protocol ends (#270)', async (t) => {
  const server = createServer(() => undefined); // it never answers
  server.on('upgrade', (_request, socket) => socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n'));
  const sockets = new Set<Socket>();
  server.on('connection', (socket) => { sockets.add(socket); socket.on('error', () => undefined); });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => { sockets.forEach((socket) => socket.destroy()); server.close(); });
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  await assert.rejects(sendLocal({ url, method: 'GET', headers: { connection: 'Upgrade', upgrade: 'x' } }), /without an answer/);

  const create = globalAgent.createConnection;
  t.mock.method(globalAgent, 'createConnection', function connect(this: typeof globalAgent, ...args: Parameters<typeof create>) {
    const socket = create.apply(this, args) as Socket;
    socket.once('connect', () => setImmediate(() => socket.destroy(Object.assign(new Error('lost'), { code: 'EHOSTUNREACH' }))));
    return socket;
  });
  await assert.rejects(sendLocal({ url, method: 'POST', headers: {} }), (error: NodeJS.ErrnoException) => error.code === 'EHOSTUNREACH');
  t.mock.restoreAll();
  t.mock.method(globalAgent, 'createConnection', () => {
    const socket = new Socket();
    (socket as { connecting: boolean }).connecting = true;
    setImmediate(() => socket.destroy(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })));
    return socket;
  });
  await assert.rejects(sendLocal({ url, method: 'POST', headers: {} }), /could not be reached/);
});

test('no provider of the keys can be the place of an upload (#270)', () => {
  const hosts = { gemini: 'generativelanguage.googleapis.com', fal: 'queue.fal.run', huggingface: 'huggingface.co', byteplus: 'ark.ap-southeast.bytepluses.com', runway: 'api.dev.runwayml.com', replicate: 'api.replicate.com', elevenlabs: 'api.elevenlabs.io', xai: 'api.x.ai', higgsfield: 'api.higgsfield.ai', machgen: 'api.machgen.ai', ltx: 'api.ltx.video', sandai: 'api.sand.ai', wavespeed: 'api.wavespeed.ai', brave: 'api.search.brave.com', unsplash: 'api.unsplash.com' };
  assert.deepEqual(Object.keys(hosts).sort(), Object.keys(PROVIDER_RULES).sort());
  for (const [owner, host] of Object.entries(hosts)) {
    assert.match(host, PROVIDER_RULES[owner as keyof typeof PROVIDER_RULES].host);
    assert.match(host, PROVIDER_API_HOST);
  }
});
