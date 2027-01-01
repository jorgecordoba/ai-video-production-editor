// The local server over real HTTP: the contract of every backend, and who and what it refuses (#116).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import https from 'node:https';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync, promises as fsPromises } from 'node:fs';
import { once } from 'node:events';
import { createServer as createHttpServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import ffmpegPath from 'ffmpeg-static';
import { contract, operations, testBackendContract, usable } from '../src/backend/backendContract.ts';
import { connectHttpBackend, takeStreamOf, type HttpConnection } from '../src/backend/httpAdapter.ts';
import { HTTP_EVENTS, HTTP_OPERATIONS } from '../src/backend/httpOperations.ts';
import type { BackendQuestion } from '../src/backend/client.ts';
import { createGuards } from './guards.ts';
import { rangeOf, readWhole } from './media.ts';
import { eventOf } from './operations.ts';
import { createRoots } from './roots.ts';
import { formParts, startStudioServer } from './studioServer.ts';

// Not the one of the user, which their agents read.
process.env.STUDIO_CONNECT_FILE = join(tmpdir(), `studio-connect-${process.pid}.json`);

type Server = Awaited<ReturnType<typeof startStudioServer>>;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAAAAAA6mKC9AAAADUlEQVR42mNgGAXIAAABEAABf80DtQAAAABJRU5ErkJggg==', 'base64');
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
const until = async (check: () => unknown, what: string) => { for (let time = 0; time < 200; time += 1) { if (await check()) return; await wait(20); } assert.fail(what); };

const makeFolders = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'studio-server-')));
  const dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<html><head></head><body>the page</body></html>');
  writeFileSync(join(dist, 'assets/app.js'), 'export {};');
  const films = join(root, 'films');
  mkdirSync(films);
  return { root, dist, films, dataFolder: join(root, 'data') };
};

/** A request as written, also with headers a browser would never let a page change. */
const raw = (origin: string, method: string, path: string, headers: Record<string, string> = {}, body?: string) => new Promise<{ status: number; headers: IncomingHttpHeaders; text: string }>((resolve, reject) => {
  const { hostname, port } = new URL(origin);
  const sent = httpRequest({ hostname, port, method, path, headers }, (response) => {
    const parts: Buffer[] = [];
    response.on('data', (part) => parts.push(part));
    response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, text: Buffer.concat(parts).toString() }));
  });
  sent.on('error', reject);
  sent.end(body);
});
const signIn = async (server: Server) => {
  const { headers } = await raw(server.origin, 'GET', server.startAddress().slice(server.origin.length));
  return { cookie: headers['set-cookie']![0].split(';')[0], key: headers.location!.split('=')[1] };
};
/** What the browser adds to the requests of the page. */
const asPage = (server: Server, cookie: string): typeof fetch => (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), cookie, origin: server.origin, 'sec-fetch-site': 'same-origin' } });
/** Pages that a failed test leaves open connect again for ever, and the run would not end (#230). */
const pages: Array<{ close: () => void }> = [];
after(() => { for (const { close } of pages) close(); });
const open = async (server: Server, { cookie, key }: { cookie: string; key: string }) => {
  const page = await connectHttpBackend(`${server.origin}/api/v1`, key, asPage(server, cookie));
  pages.push(page);
  return page;
};

testBackendContract('HTTP', async (approvedFolder) => {
  const { root, dist, dataFolder } = makeFolders();
  const server = await startStudioServer({ dataFolder, dist, roots: [approvedFolder], port: 0, env: {}, agents: true });
  const { client, close } = await open(server, await signIn(server));
  const picks: string[] = [];
  client.consent!.onQuestion(({ questionId, pick }) => { const path = pick && picks.shift(); void client.consent!.answer({ questionId, accepted: Boolean(path), ...(path ? { path } : {}) }); });
  const channel = Object.fromEntries(Object.entries(eventOf).map(([name, event]) => [event, name]));
  await wait(50); // its stream opens
  return { client, pick: (path) => { picks.push(path); }, emit: (event, value) => server.broadcast(channel[event], value), close: async () => { close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); } };
});

test('the contract has every operation and event of the server, and the server those of the contract', () => {
  const later = (entry: any) => entry['x-planned'];
  const own = ['events.stream', 'media.read', 'session.open', 'session.start', 'calls.answer', 'calls.stop', 'providers.request', 'mcp.message'];
  assert.deepEqual([...operations.values()].filter((entry) => !later(entry)).map((entry) => entry.operationId).sort(), [...HTTP_OPERATIONS, ...own].sort());
  assert.deepEqual(Object.entries(contract['x-events']).filter(([, entry]) => !later(entry)).map(([name]) => name).sort(), [...HTTP_EVENTS, 'calls.onDone'].sort());
});

test('a film is made with an original outside the project only after a yes to it (#268)', async (t) => {
  const { root, films, dataFolder, dist } = makeFolders();
  const server = await startStudioServer({ dataFolder, dist, roots: [films], port: 0, env: {} });
  const page = await open(server, await signIn(server));
  t.after(async () => { page.close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); });
  const run = (...args: string[]) => execFileSync(ffmpegPath as unknown as string, ['-v', 'error', ...args]);
  const folderPath = join(films, 'Film');
  const away = join(films, 'Elsewhere');
  for (const folder of [join(folderPath, 'media'), away]) mkdirSync(folder, { recursive: true });
  const solid = (color: string, file: string) => run('-f', 'lavfi', '-i', `color=${color}:s=32x32:r=24`, '-t', '0.2', '-pix_fmt', 'yuv420p', file);
  solid('red', join(folderPath, 'media/a.mp4'));
  solid('blue', join(away, 'a.mov'));
  const url = (file: string) => pathToFileURL(file).href;
  const sourceUrl = url(join(away, 'a.mov'));
  const project = { version: 3, mediaItems: [{ id: 'm', name: 'a', type: 'video', path: 'media/a.mp4', url: url(join(folderPath, 'media/a.mp4')), sourceUrl }], timelineTracks: [{ id: 'v1', type: 'video' }], timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v1', start: 0, end: 0.2 }] };
  writeFileSync(join(folderPath, 'project.json'), JSON.stringify(project));
  await page.client.project!.loadProject({ folderPath, ask: true });

  const asked: BackendQuestion[] = [];
  let answer: object = { accepted: false };
  let isSlow = false;
  page.client.consent!.onQuestion((question) => { asked.push(question); if (!isSlow) void page.client.consent!.answer({ questionId: question.questionId, accepted: true, ...answer } as never); });
  /** Which one was used: the colour of its first frame. */
  const film = async (more = {}) => {
    const made = await page.client.project!.exportFilm({ folderPath, project, settings: { filename: 'f', width: 32, height: 32, fps: 24, quality: 'small' }, jobId: randomUUID(), ...more } as never);
    if (!made.ok) return made.cancelled ? 'cancelled' : made.error;
    const [red, green, blue] = run('-i', made.outputPath!, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-');
    return green > 128 ? 'shown' : red > blue ? 'copy' : 'original';
  };
  assert.equal(await film(), 'cancelled');
  assert.match(asked[0].detail!, /Elsewhere[\\/]a\.mov/);
  assert.equal(existsSync(join(folderPath, 'exports')) && readdirSync(join(folderPath, 'exports')).length > 0, false, 'no film');
  // Cancelled while the question is open: the answer that comes later allows nothing.
  isSlow = true;
  const waiting = film({ jobId: 'waits' });
  await until(() => asked.length === 2, 'the question');
  assert.deepEqual(await page.client.project!.cancelExport!({ jobId: 'waits' }), { ok: true });
  assert.equal(await waiting, 'cancelled');
  isSlow = false;
  await page.client.consent!.answer({ questionId: asked[1].questionId, accepted: true, remember: true });
  answer = { remember: false };
  assert.equal(await film(), 'copy');
  answer = { remember: true };
  assert.equal(await film(), 'original');
  assert.equal(await film({ outside: [sourceUrl] }), 'original');
  assert.equal(asked.length, 4, 'a yes lasts until the server stops');

  // A link in the project that leads to another place once the question was read.
  solid('lime', join(away, 'shown.mov'));
  const link = join(folderPath, 'media/link.mov');
  symlinkSync(join(away, 'shown.mov'), link);
  project.mediaItems[0].sourceUrl = url(link);
  isSlow = true;
  const swapped = film({ outside: [url(link)] });
  await until(() => asked.length === 5, 'the question of the link');
  assert.match(asked[4].detail!, /leads to .*shown\.mov/);
  rmSync(link);
  symlinkSync(join(away, 'a.mov'), link);
  await page.client.consent!.answer({ questionId: asked[4].questionId, accepted: true, remember: true });
  assert.equal(await swapped, 'shown', 'not where the link leads now');
  isSlow = false;
  rmSync(link);

  // The only file of a clip, in the folder of another project that is open: nothing of it is on the screen.
  const other = join(films, 'Client');
  mkdirSync(other);
  solid('blue', join(other, 'cut.mp4'));
  writeFileSync(join(other, 'project.json'), JSON.stringify({ version: 3 }));
  await page.client.project!.loadProject({ folderPath: other, ask: true });
  await page.client.project!.loadProject({ folderPath, ask: true });
  const only = url(join(other, 'cut.mp4'));
  project.mediaItems[0] = { ...project.mediaItems[0], path: 'media/missing.mp4', url: '', sourceUrl: only };
  answer = { remember: false };
  assert.match(String(await film({ outside: [only] })), /missing or offline/);
  assert.match(asked.at(-1)!.detail!, /Client[\\/]cut\.mp4/);
});

test('in a container, the files for Resolve name the media as the computer around it does, and the desktop app gives its settings (#122)', async (t) => {
  const { root, films, dataFolder, dist } = makeFolders();
  const store = join(root, 'desktop/Local Storage/leveldb');
  mkdirSync(store, { recursive: true });
  for (const [name, text] of Object.entries(JSON.parse(readFileSync(new URL('../tests/fixtures/desktop-storage.json', import.meta.url), 'utf8')))) writeFileSync(join(store, name), gunzipSync(Buffer.from(text as string, 'base64')));
  const start = (more = {}) => startStudioServer({ dataFolder, dist, roots: [films], port: 0, env: { STUDIO_DESKTOP_DATA: join(root, 'desktop') }, hostRoot: 'D:\\Films', ...more });
  await assert.rejects(start({ roots: [films, dist] }), /one folder/);
  await assert.rejects(start({ hostRoot: 'Films' }), /full path/);
  const server = await start({ listen: '0.0.0.0' });
  const session = await signIn(server);
  const page = await open(server, session);
  t.after(async () => { page.close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); });
  assert.match(server.origin, /^http:\/\/127\.0\.0\.1:/, 'its address is the one of this computer, wherever it listens');
  assert.equal((await raw(server.origin, 'GET', '/', { host: '192.168.1.5:4310' })).status, 403);
  assert.deepEqual(page.client.hostFolder, { here: films, there: 'D:\\Films' });

  const folderPath = join(films, 'My film');
  mkdirSync(join(folderPath, 'media'), { recursive: true });
  writeFileSync(join(folderPath, 'media/a ñ.png'), PNG);
  const project = { version: 3, mediaItems: [{ id: 'm', name: 'a', type: 'image', path: 'media/a ñ.png', url: pathToFileURL(join(folderPath, 'media/a ñ.png')).href }], timelineTracks: [{ id: 'v', type: 'video' }], timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v', start: 0, end: 1 }] };
  writeFileSync(join(folderPath, 'project.json'), JSON.stringify(project));
  await page.client.project!.loadProject({ folderPath, ask: true });
  const write = (hostFolder: string) => page.client.handoff!.write({ folderPath, project, formats: ['fcpxml', 'otio'], settings: { filename: 'film', width: 64, height: 36, fps: 24 }, hostFolder } as never);
  const read = (files: string[]) => files.map((file) => readFileSync(join(folderPath, file), 'utf8'));
  for (const text of read((await write('')).files).slice(0, 2)) {
    assert.ok(text.includes('file:///D:/Films/My%20film/media/a%20%C3%B1.png'), text);
    assert.ok(!text.includes(films), 'no path of the container');
  }
  assert.ok(read((await write('E:\\Other')).files)[0].includes('file:///E:/Other/media/a%20%C3%B1.png'), 'the one the user writes wins');

  const seen = await page.client.desktop!.look();
  assert.deepEqual([...seen.keys].sort(), ['fal', 'gemini', 'huggingface']);
  const taken = await page.client.desktop!.take({ preferences: true, keys: ['gemini'] });
  assert.equal(taken.preferences.ui_theme_v1, 'light');
  assert.doesNotMatch(JSON.stringify([seen, taken]), /made-up/);
  const saved = JSON.parse(readFileSync(join(dataFolder, 'provider-keys.json'), 'utf8'));
  assert.deepEqual(saved, { gemini: 'made-up-new-key' }, 'only the one that was chosen');
});

test('the files of a save are where they came, not copied, with every byte (#155)', async () => {
  const form = new FormData();
  const bytes = new Uint8Array(100_000).map((_, index) => index % 251);
  bytes.set(Buffer.from('\r\n--not the end\r\n\r\n--'), 500);
  form.set('request', JSON.stringify({ name: 'ñ "quoted"' }));
  form.set('asset-0', new Blob([bytes]));
  form.set('asset-1', new Blob([]));
  const sent = new Response(form);
  const type = sent.headers.get('content-type')!;
  const body = Buffer.from(await sent.arrayBuffer());
  const parts = formParts(body, type)!;
  assert.deepEqual([...parts.keys()], ['request', 'asset-0', 'asset-1']);
  assert.equal(JSON.parse(parts.get('request')!.toString()).name, 'ñ "quoted"');
  assert.ok(parts.get('asset-0')!.equals(bytes));
  assert.equal(parts.get('asset-0')!.buffer, body.buffer);
  assert.equal(parts.get('asset-1')!.length, 0);
  for (const cut of [0, 10, 80, body.length / 2, body.length - 5]) assert.equal(formParts(body.subarray(0, cut), type), null, `cut at ${cut}`);
  assert.equal(formParts(body, 'multipart/form-data'), null);
  assert.equal(formParts(Buffer.from('--b\r\nx: y\r\n\r\nz\r\n--b--'), 'multipart/form-data; boundary=b'), null, 'a part without a name');
  assert.equal(formParts(Buffer.from(`--b${'\r\nContent-Disposition: form-data; name="a"\r\n\r\n\r\n--b'.repeat(20_001)}--`), 'multipart/form-data; boundary=b'), null, 'too many parts');
});

test('a page that was open when the server was started again goes on with it, once its new address is opened in the browser (#152)', async (t) => {
  const { root, films, dataFolder, dist } = makeFolders();
  const folderPath = join(films, 'Kept');
  mkdirSync(join(folderPath, 'media'), { recursive: true });
  writeFileSync(join(folderPath, 'project.json'), '{"version":3,"name":"before"}');
  writeFileSync(join(folderPath, 'media/a.png'), PNG);
  const start = (port = 0, env = {}) => startStudioServer({ dataFolder, dist, roots: [films], port, env, agents: false });
  let server = await start();
  const port = Number(new URL(server.origin).port);
  let session = await signIn(server); // the cookie and the key that this browser has
  const page = await connectHttpBackend(`${server.origin}/api/v1`, session.key, (input, init) => asPage(server, session.cookie)(input, init), () => session.key);
  t.after(async () => { page.close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); });
  const { project: api, session: life } = page.client;
  const said: string[] = [];
  life!.onEnd((reason) => said.push(reason ?? 'ended'));
  life!.onBack(() => said.push('back'));
  const { projectId } = await api!.loadProject({ folderPath, ask: true });
  const media = () => asPage(server, session.cookie)(`${server.origin}/api/v1/projects/${projectId}/files/media/a.png`, {}).then(({ status }) => status);
  assert.equal(await media(), 200);
  // Something in it asks the user each time that a server opens it: the answer cannot wait for the page to be back.
  let questions = 0;
  page.client.consent!.onQuestion(({ questionId }) => { questions += 1; void page.client.consent!.answer({ questionId, accepted: false }); });
  mkdirSync(join(films, 'elsewhere'));
  symlinkSync(join(films, 'elsewhere'), join(folderPath, 'media/linked'));
  const save = (name: string) => api!.saveProject({ folderPath, project: { version: 3, name } });
  const nameNow = () => JSON.parse(readFileSync(join(folderPath, 'project.json'), 'utf8')).name;
  const again = async (env = {}) => { await server.close(); server = await start(port, env); };

  await again();
  await assert.rejects(save('no session'), /no session/);
  assert.deepEqual(said, ['ended']);

  // What waits is sent after the page has shown its project, and only once.
  let [shown, isRefused] = [0, false];
  life!.beforeGoingOn(async ({ project }) => {
    await wait(50);
    if (!shown) assert.equal(nameNow(), 'before');
    if (isRefused) throw new Error('The user said no.');
    const { saveCount } = await project!.loadProject({ folderPath, ask: true });
    await project!.adoptProject!({ folderPath, saveCount: saveCount! });
    shown += 1;
  });
  session = await signIn(server);
  await Promise.all([save('after'), api!.statProject({ folderPath }), page.comeBack()]);
  assert.equal(nameNow(), 'after');
  assert.equal(shown, 1);
  assert.equal(questions, 1);
  assert.deepEqual(said, ['ended', 'back']);
  assert.equal(await media(), 200, 'the addresses that the page has are still good');
  const heard: unknown[] = [];
  page.client.localAi?.onStreamEvent?.((event) => heard.push(event));
  await wait(100);
  server.broadcast('localAi:streamEvent', { id: 'one' });
  await until(() => heard.length, 'the events of the new server');
  await wait(50);
  assert.equal(heard.length, 1, 'by one stream');

  // In another mode, what this page shows as a test would be paid.
  await again({ PROVIDER_MODE: 'mock' });
  session = await signIn(server);
  await assert.rejects(save('other mode'));
  await assert.rejects(save('other mode'));
  assert.equal(nameNow(), 'after');
  assert.equal(said.length, 3, 'said once');
  assert.match(said[2], /in the mock mode, and this page was opened in the live mode/);

  // Nothing is sent when the server does not know what is open here.
  await again();
  session = await signIn(server);
  isRefused = true;
  await assert.rejects(save('not shown'));
  assert.equal(said[3], 'The user said no.');
  isRefused = false;
  await save('the same mode');
  assert.equal(nameNow(), 'the same mode');
});

test('work that was sent before its page went away is lost, not refused: it may be paid', async (t) => {
  const { root, films, ...folders } = makeFolders();
  const sent: string[] = [];
  const server = await startStudioServer({ ...folders, roots: [films], port: 0, env: { STUDIO_FAL_API_KEY: 'fal-key-1' }, graceMs: 20, slowMs: 60, sendOnce: async ({ url }) => { sent.push(url.href); await wait(150); return Response.json({}); } });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const { cookie, key } = await signIn(server);
  const about = Buffer.from(JSON.stringify({ url: 'https://queue.fal.run/fal-ai/wan', method: 'POST', headers: {} })).toString('base64url');
  const { status, headers } = await raw(server.origin, 'POST', '/api/v1/providers/request', { cookie, 'x-studio-key': key, origin: server.origin, 'sec-fetch-site': 'same-origin', 'x-studio-request': '1', 'x-studio-page': 'a-page-without-events', 'x-studio-relay': about }, '{}');
  assert.deepEqual(sent, ['https://queue.fal.run/fal-ai/wan']);
  assert.equal(status, 200);
  assert.match(JSON.parse(Buffer.from(String(headers['x-studio-relay']), 'base64url').toString()).lost, /page was closed/);
});

test('a request that the page stops ends at the provider too, soon or late, and many names fit in one', async (t) => {
  const { root, films, ...folders } = makeFolders();
  let [sent, stopped] = [0, 0];
  const server = await startStudioServer({ ...folders, roots: [films], port: 0, env: { STUDIO_FAL_API_KEY: 'fal-key-1' }, slowMs: 100, sendOnce: ({ signal }) => new Promise((_resolve, reject) => { sent += 1; signal!.addEventListener('abort', () => { stopped += 1; reject(signal!.reason); }); }) });
  const page = await open(server, await signIn(server));
  t.after(async () => { page.close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); });
  for (const after of [0, 200]) {
    const before = sent;
    const stopping = new AbortController();
    const asking = page.ask({ url: 'https://queue.fal.run/fal-ai/wan', method: 'POST', headers: {} }, new Blob(['{}']), stopping.signal);
    asking.catch(() => undefined);
    await until(() => sent > before, 'it left');
    await wait(after);
    stopping.abort();
    await assert.rejects(asking);
  }
  await until(() => stopped === 2, 'both ended');
  // The page stops it when it has only the start of the answer that says that it will come later.
  const session = await signIn(server);
  const cut = await connectHttpBackend(`${server.origin}/api/v1`, session.key, async (input, init) => {
    const reply = await asPage(server, session.cookie)(input, init);
    return reply.status === 202 ? Object.assign(reply, { json: () => { cutting.abort(); return Promise.reject(new Error('cut')); } }) : reply;
  });
  pages.push(cut);
  const cutting = new AbortController();
  await assert.rejects(cut.ask({ url: 'https://queue.fal.run/fal-ai/wan', method: 'POST', headers: {} }, new Blob(['{}']), cutting.signal));
  await until(() => stopped === 3, 'that one too');
  cut.close();
  const { answer } = await page.ask({ url: 'https://queue.fal.run/fal-ai/wan', method: 'POST', headers: {}, files: Array.from({ length: 100 }, () => ({ marker: `studio-file-${randomUUID()}`, address: `${server.origin}/api/v1/projects/p/files/media/images/a%20long%20name%20of%20a%20picture.png`, digest: '0'.repeat(64) })) }, new Blob(['{}']));
  assert.match((answer as { refused: string }).refused, /no place/);
});

test('a test run reaches no other computer of the network', async (t) => {
  const { root, films, ...folders } = makeFolders();
  const server = await startStudioServer({ ...folders, roots: [films], port: 0, env: { STUDIO_TEST_MODE: '1' } });
  const page = await open(server, await signIn(server));
  t.after(async () => { page.close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); });
  const { answer } = await page.ask({ url: 'http://192.168.1.20:8188/prompt', method: 'POST', headers: {}, redirect: 'follow' }, new Blob(['{}']));
  assert.match((answer as { refused: string }).refused, /not used in the mock mode/);
});

test('an answer that waits for the user frees its connection, and many can wait at once', async (t) => {
  const own = makeFolders();
  const quick = await startStudioServer({ dataFolder: own.dataFolder, dist: own.dist, roots: [own.films], port: 0, env: {}, slowMs: 30 });
  const visitor = await signIn(quick);
  const statuses: number[] = [];
  const send = asPage(quick, visitor.cookie);
  const slow = await connectHttpBackend(`${quick.origin}/api/v1`, visitor.key, async (input, init) => { const reply = await send(input, init); statuses.push(reply.status); return reply; });
  t.after(async () => { slow.close(); await wait(50); await quick.close(); rmSync(own.root, { recursive: true, force: true }); });
  const questions: string[] = [];
  slow.client.consent!.onQuestion(({ questionId }) => questions.push(questionId));
  const waiting = Array.from({ length: 12 }, () => slow.client.project!.selectFolder());
  await until(() => questions.length === 12 && statuses.filter((status) => status === 202).length === 12, 'all are asked, and their connections are free');
  for (const questionId of questions) await slow.client.consent!.answer({ questionId, accepted: false });
  assert.deepEqual(await Promise.all(waiting), Array(12).fill(null));
});

test('a tab without a stream hears its events too, and one in the background is not taken as closed (#236)', async () => {
  const { root, ...folders } = makeFolders();
  const server = await startStudioServer({ ...folders, roots: [folders.films], port: 0, env: {}, graceMs: 1500 }); // a tab asks every second
  const session = await signIn(server);
  const good = () => ({ cookie: session.cookie, 'x-studio-key': session.key, 'sec-fetch-site': 'same-origin' });
  const page = await connectHttpBackend(`${server.origin}/api/v1`, session.key, asPage(server, session.cookie), undefined, async () => null);
  pages.push(page);
  const heard: unknown[] = [];
  page.client.localAi!.onStreamEvent((event) => { heard.push(event); });
  await wait(100);
  server.broadcast('localAi:streamEvent', { id: 'one' });
  await until(() => heard.length, 'an event without a stream');
  await wait(1200);
  assert.equal(heard.length, 1, 'each one once');
  page.close();
  // By hand: what is told while the tab is in the background waits for it, longer than for a closed one.
  const id = 'a-page-in-the-background';
  const ask = async (once: string, last = '') => (await raw(server.origin, 'GET', '/api/v1/events', { ...good(), 'x-studio-page': id, 'x-studio-once': once, ...(last ? { 'last-event-id': last } : {}) })).text;
  await ask('hidden');
  server.broadcast('localAi:streamEvent', { id: 'two' });
  await wait(1800);
  const missed = await ask('shown');
  assert.match(missed, /"two"/);
  assert.doesNotMatch(await ask('shown', /id: (\S+)/.exec(missed)![1]), /"two"/);
  // A question waits however much is said after it.
  void raw(server.origin, 'POST', '/api/v1/project/selectFolder', { ...good(), 'x-studio-page': id, origin: server.origin, 'x-studio-request': '1' }).catch(() => undefined);
  await wait(100);
  for (let count = 0; count < 2100; count += 1) server.broadcast('localAi:streamEvent', { id: 'many' });
  assert.match(await ask('shown'), /consent\.onQuestion/);
  await wait(1800);
  assert.doesNotMatch(await ask('shown'), /event: /, 'a tab in front that asks no more has gone');
  await server.close();
  rmSync(root, { recursive: true, force: true });
});

describe('the server', () => {
  const folders = makeFolders();
  const { films, root } = folders;
  let server: Server;
  let session = { cookie: '', key: '' };
  let page: HttpConnection;
  let asked: BackendQuestion[] = [];
  let answer: (question: BackendQuestion) => { accepted: boolean; remember?: boolean; path?: string } | null = () => ({ accepted: false });
  const good = () => ({ cookie: session.cookie, 'x-studio-key': session.key, origin: server.origin, 'sec-fetch-site': 'same-origin', 'x-studio-request': '1', 'x-studio-page': 'a-page-of-the-tests-1', 'content-type': 'application/json' });
  const makeProject = async (name: string) => {
    const folderPath = join(films, name);
    await page.client.project!.initFolder({ folderPath });
    await page.client.project!.saveProject({ folderPath, project: { version: 3, name }, assets: [{ relativePath: 'media/images/a ñ #1 50%.png', data: new Uint8Array(PNG) }] });
    return folderPath;
  };

  before(async () => {
    server = await startStudioServer({ ...folders, roots: [films], port: 0, env: {}, graceMs: 200, slowMs: 1000 }); // a save on a slow disk is not "slow" (#230)
    session = await signIn(server);
    page = await open(server, session);
    page.client.consent!.onQuestion((question) => {
      asked.push(question);
      const given = answer(question);
      if (given) void page.client.consent!.answer({ questionId: question.questionId, ...given }).catch(() => undefined);
    });
    await wait(50);
  });
  after(async () => { page.close(); await wait(50); await server.close(); rmSync(root, { recursive: true, force: true }); });

  test('only the page of the app is answered: its address, its origin, its session and its header', async () => {
    const post = (headers: Record<string, string>) => raw(server.origin, 'POST', '/api/v1/providerMode/get', headers, '').then(({ status }) => status);
    assert.equal(await post(good()), 200);
    const { port } = new URL(server.origin);
    for (const host of [`localhost:${port}`, 'evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port}.evil.example`]) assert.ok([400, 403].includes(await post({ ...good(), host })), `Host: ${host}`); // 400: not even a name
    for (const origin of ['https://evil.example', 'null', `http://localhost:${port}`, 'http://127.0.0.1:8188', `${server.origin}.evil.example`]) assert.equal(await post({ ...good(), origin }), 403, `Origin: ${origin}`);
    for (const site of ['cross-site', 'same-site', 'none', '']) assert.equal(await post({ ...good(), 'sec-fetch-site': site }), 403, `Sec-Fetch-Site: ${site}`);
    for (const name of ['origin', 'sec-fetch-site', 'x-studio-request']) { const { [name as 'origin']: _left, ...rest } = good(); assert.equal(await post(rest), 403, `without ${name}`); }
    for (const wrong of ['', `studio_session_${port}=`, `studio_session_${port}=x`, `${session.cookie}x`, session.cookie.replace('studio_session', 'other'), session.cookie.replace(port, '1')]) assert.equal(await post({ ...good(), cookie: wrong }), 401, `Cookie: ${wrong}`);
    // The browser gives the cookie to any program of 127.0.0.1: alone it is no session.
    for (const wrong of ['', 'x', session.cookie.split('=')[1]]) {
      assert.equal(await post({ ...good(), 'x-studio-key': wrong }), 401, `Key: ${wrong}`);
      assert.equal((await raw(server.origin, 'GET', '/api/v1/events', { ...good(), 'x-studio-key': wrong })).status, 401);
    }
    // Pictures and players cannot send a header, but the browser says where they are.
    const { 'x-studio-request': _request, 'x-studio-key': _key, ...reading } = good();
    assert.equal((await raw(server.origin, 'GET', '/api/v1/projects/none/files/a.png', { ...reading, 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await raw(server.origin, 'GET', '/api/v1/projects/none/files/a.png', reading)).status, 404);
    // Nor the page itself under another name, and no permission for other sites.
    assert.equal((await raw(server.origin, 'GET', '/', { host: 'evil.example' })).status, 403);
    const asking = await raw(server.origin, 'OPTIONS', '/api/v1/providerMode/get', { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-studio-request' });
    assert.ok(asking.status >= 400);
    assert.equal(asking.headers['access-control-allow-origin'], undefined);
  });

  test('a start address opens one session, and is no use after it or too late', async () => {
    const address = server.startAddress().slice(server.origin.length);
    const first = await raw(server.origin, 'GET', address);
    assert.equal(first.status, 303);
    assert.match(first.headers.location!, /^\/#studio-key=[\w-]{43}$/);
    assert.match(first.headers['set-cookie']![0], /; HttpOnly; SameSite=Strict; Path=\/api\/v1$/);
    const second = await raw(server.origin, 'GET', address);
    assert.deepEqual([second.status, second.headers['set-cookie']], [403, undefined]);
    assert.equal((await raw(server.origin, 'GET', '/api/v1/session?start=guess')).status, 403);
    let now = 0;
    const guards = createGuards('127.0.0.1:1', () => now);
    // Two servers in one browser, which tells no port from another in its cookies (#175).
    assert.notEqual(first.headers['set-cookie']![0].split('=')[0], guards.openSession(guards.startAddress().split('start=')[1]).cookie.split('=')[0]);
    const code = new URL(guards.startAddress()).searchParams.get('start')!;
    now = 31 * 60_000;
    assert.throws(() => guards.openSession(code), /used already, or is too old/);
  });

  test('the page is given with a policy that lets it reach only this server', async () => {
    const { headers, text } = await raw(server.origin, 'GET', '/');
    assert.match(text, /<meta name="studio-backend" content="\/api\/v1">/);
    assert.match(String(headers['content-security-policy']), /connect-src 'self' blob: data:;.*frame-ancestors 'none'/);
    assert.equal((await raw(server.origin, 'GET', '/assets/app.js')).headers['x-content-type-options'], 'nosniff');
    for (const path of ['/../data/provider-mode.json', '/%2e%2e/data', '/assets/..%2f..%2fdata', '/package.json', '/assets', '/%zz']) assert.ok([400, 404].includes((await raw(server.origin, 'GET', path)).status), path);
  });

  test('nothing outside the approved folders is used, by its name or through a link', async () => {
    const outside = join(root, 'outside');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'project.json'), '{"version":3}');
    symlinkSync(outside, join(films, 'way-out'));
    symlinkSync(join(root, 'nowhere yet'), join(films, 'dangling'));
    for (const folderPath of [outside, `${films}/../outside`, join(films, 'way-out'), join(films, 'way-out/new'), join(films, 'dangling'), '/', 'films', `${films}2`]) {
      for (const run of [
        () => page.client.project!.loadProject({ folderPath, ask: true }), () => page.client.project!.initFolder({ folderPath }), () => page.client.project!.probeFolder({ folderPath }),
        () => page.client.project!.saveProject({ folderPath, project: { version: 3 } }), () => page.client.folders!.browse({ path: folderPath }), () => page.client.localModels!.remove({ root: folderPath, files: ['project.json'] }),
      ]) await assert.rejects(run(), /outside the folders this server may use|full path|cannot be used/, folderPath);
    }
    assert.ok(existsSync(join(outside, 'project.json')));
    assert.ok(!existsSync(join(root, 'nowhere yet')));
  });

  test('a folder of the approved ones is not readable until the user opens it', async () => {
    const private_ = join(films, 'taxes');
    mkdirSync(private_);
    writeFileSync(join(private_, 'a.png'), PNG);
    await assert.rejects(page.client.project!.readFile({ filePath: join(private_, 'a.png') }), /outside the project and the folders you opened/);
    await assert.rejects(page.client.project!.readProjectFile({ folderPath: private_, relativePath: 'a.png' }), /outside the project/);
    // An agent, or a project, that names it: only after a yes.
    asked = [];
    await assert.rejects(page.client.studioTools!.allowFiles({ imagePath: join(private_, 'a.png') }), /did not allow/);
    assert.match(asked[0].detail!, /taxes/);
    answer = () => ({ accepted: true });
    await page.client.studioTools!.allowFiles({ imagePath: join(private_, 'a.png') });
    assert.equal((await page.client.project!.readFile({ filePath: join(private_, 'a.png') })).length, PNG.length);
    answer = () => ({ accepted: false });
  });

  test('media are given by parts, and only as media', async () => {
    const folderPath = await makeProject('Media');
    const bytes = Buffer.alloc(5 * 1024 * 1024, 'abcdefgh');
    writeFileSync(join(folderPath, 'media/videos/take.mp4'), bytes);
    writeFileSync(join(folderPath, 'media/images/x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    writeFileSync(join(folderPath, 'media/images/empty.png'), '');
    const { projectId } = await page.client.project!.loadProject({ folderPath });
    assert.match(projectId!, /^[\w-]{22}$/);
    assert.equal((await page.client.project!.loadProject({ folderPath: `${folderPath}/` })).projectId, projectId, 'the same for the folder');
    const { 'x-studio-request': _request, 'content-type': _type, ...player } = good();
    const get = (path: string, headers = {}) => fetch(`${server.origin}/api/v1/projects/${projectId}/files/${path}`, { headers: { ...player, ...headers } });
    const image = await get(encodeURIComponent('media/images/a ñ #1 50%.png').replaceAll('%2F', '/'));
    assert.deepEqual([image.status, image.headers.get('content-type'), Buffer.from(await image.arrayBuffer()).equals(PNG)], [200, 'image/png', true]);
    assert.match(image.headers.get('content-security-policy')!, /sandbox/);
    assert.equal((await get('media/images/a%20%C3%B1%20%231%2050%25.png', { 'if-none-match': image.headers.get('etag')! })).status, 304);

    const middle = await get('media/videos/take.mp4', { range: 'bytes=1000003-1000010' });
    assert.deepEqual([middle.status, middle.headers.get('content-range'), await middle.text()], [206, `bytes 1000003-1000010/${bytes.length}`, bytes.subarray(1000003, 1000011).toString()]);
    // "The rest" comes in parts, and they add up to the file.
    const hash = createHash('sha1');
    let at = 0;
    for (let part = 0; at < bytes.length; part += 1) {
      const response = await get('media/videos/take.mp4', { range: `bytes=${at}-` });
      const body = Buffer.from(await response.arrayBuffer());
      assert.equal(response.headers.get('content-range'), `bytes ${at}-${at + body.length - 1}/${bytes.length}`);
      hash.update(body);
      at += body.length;
      assert.ok(part < 3);
    }
    assert.equal(hash.digest('hex'), createHash('sha1').update(bytes).digest('hex'));
    assert.equal((await get('media/videos/take.mp4', { range: 'bytes=99999999-' })).status, 416);
    assert.equal((await get('media/images/empty.png')).status, 200);
    assert.deepEqual([rangeOf('bytes=-5', 10), rangeOf('bytes=3-1', 10), rangeOf('bytes=0-1,4-5', 10), rangeOf('bytes=-0', 10), rangeOf('bytes=8-99', 10), rangeOf('bytes=0-', 0)], [{ from: 5, to: 9 }, 'none', null, 'none', { from: 8, to: 9 }, 'none']);

    const drawing = await get('media/images/x.svg');
    assert.deepEqual([drawing.headers.get('content-type'), drawing.headers.get('content-disposition')], ['application/octet-stream', 'attachment']);
    for (const path of ['../Media/project.json', '..%2f..%2fdist%2findex.html', 'media/%2e%2e/%2e%2e/taxes/a.png', 'media%5c..%5c..%5cx.png', 'media//images/x.svg', 'media/%00.png', 'media', '%zz', '']) assert.ok([403, 404].includes((await get(path)).status), path);
    assert.equal((await fetch(`${server.origin}/api/v1/projects/AAAAAAAAAAAAAAAAAAAAAA/files/a.png`, { headers: player })).status, 404);
  });

  test('a folder changed for a link in the middle of a save is not followed (#276)', async (t) => {
    const folderPath = await makeProject('Swapped');
    const away = join(root, 'away from it');
    mkdirSync(away, { recursive: true });
    await page.client.project!.loadProject({ folderPath, ask: true });
    const swap = (folder: string) => { renameSync(join(folderPath, folder), join(folderPath, `${folder} before`)); symlinkSync(away, join(folderPath, folder)); };
    const rename = fsPromises.rename;
    let isSwapped = false;
    t.mock.method(fsPromises, 'rename', async (from: string, to: string) => {
      await rename(from, to);
      if (!isSwapped && String(to).endsWith('one.png')) { isSwapped = true; swap('media/images'); }
    });
    const assets = ['one.png', 'two.pth'].map((name) => ({ relativePath: `media/images/${name}`, data: new Uint8Array(PNG) }));
    await assert.rejects(page.client.project!.saveProject({ folderPath, project: { version: 3 }, assets }), /leads to another place now/);
    assert.ok(isSwapped);
    assert.deepEqual(readdirSync(away), []);
    t.mock.restoreAll();

    // The folder of the project itself, after its files and before its project.json.
    const whole = await makeProject('Swapped whole');
    await page.client.project!.loadProject({ folderPath: whole, ask: true });
    isSwapped = false;
    t.mock.method(fsPromises, 'rename', async (from: string, to: string) => {
      await rename(from, to);
      if (!isSwapped && String(to).endsWith('last.png')) { isSwapped = true; renameSync(whole, `${whole} before`); symlinkSync(away, whole); }
    });
    await assert.rejects(page.client.project!.saveProject({ folderPath: whole, project: { version: 3 }, assets: [{ relativePath: 'media/images/last.png', data: new Uint8Array(PNG) }] }));
    assert.ok(isSwapped);
    assert.deepEqual(readdirSync(away), []);
  });

  test('a folder that is not a project yet is not taken over through its links (#275)', async () => {
    const folderPath = join(films, 'Given to me');
    mkdirSync(folderPath);
    symlinkSync(join(root, 'nowhere', 'p.json'), join(folderPath, 'project.backup.json'));
    assert.equal((await page.client.project!.probeFolder({ folderPath })).exists, true, 'a link with that name is seen, not followed');
  });

  test('a file of the project that is a link out of it is not played, unless the user said yes when it was opened', async () => {
    const folderPath = await makeProject('Links');
    const disk = join(films, 'other disk');
    mkdirSync(join(disk, 'deep'), { recursive: true });
    writeFileSync(join(disk, 'deep/b.png'), PNG);
    symlinkSync(disk, join(folderPath, 'media/linked'));
    const get = async () => {
      const { projectId } = await page.client.project!.loadProject({ folderPath, ask: true });
      return fetch(`${server.origin}/api/v1/projects/${projectId}/files/media/linked/deep/b.png`, { headers: good() });
    };
    asked = [];
    assert.equal((await get()).status, 403);
    assert.match(asked[0].detail!, /media\/linked \(leads to .*other disk\)/);
    answer = () => ({ accepted: true });
    assert.equal((await get()).status, 200);
    asked = [];
    assert.equal((await get()).status, 200);
    assert.equal(asked.length, 0, 'one yes is enough');
    // The link now leads somewhere else: that is another question.
    answer = () => ({ accepted: false });
    renameSync(join(folderPath, 'media/linked'), join(folderPath, 'media/before'));
    mkdirSync(join(films, 'third/deep'), { recursive: true });
    writeFileSync(join(films, 'third/deep/b.png'), PNG);
    symlinkSync(join(films, 'third'), join(folderPath, 'media/linked'));
    assert.equal((await get()).status, 403);
  });

  test('a project whose folder was moved or deleted while it was open is not made again (#175)', async () => {
    const folderPath = await makeProject('Moved away');
    const page = await open(server, session);
    try {
    await page.client.project!.loadProject({ folderPath, ask: true });
    const project = { version: 3, turn: 1 };
    await page.client.project!.saveProject({ folderPath, project });
    renameSync(folderPath, `${folderPath} renamed`);
    const task = { taskId: 't1', kind: 'video' as const, label: 'x', startedAt: '2026-12-29T10:00:00Z', duration: 5 };
    await assert.rejects(page.client.project!.saveProject({ folderPath, project: { ...project, turn: 2 } }), /not there any more: .*Moved away.*nothing was saved/);
    await assert.rejects(page.client.project!.writeTasks!({ folderPath, journal: { version: 1, shots: [], video: [task] } } as never), /not there any more/);
    await assert.rejects(page.client.project!.writeProjectFile({ folderPath, relativePath: 'scripts/script.txt', data: 'x' }), /not there any more/);
    await assert.rejects(page.client.project!.stagePull({ folderPath, relativePath: 'media/images/a.png', data: new Uint8Array(PNG) }), /not there any more/);
    await assert.rejects(page.client.project!.applyPull({ folderPath, relativePaths: ['media/images/a.png'], stamp: 'one' } as never), /not there any more/);
    for (const made of [await page.client.project!.exportFilm({ folderPath, project, settings: {}, jobId: 'x' } as never), await page.client.project!.exportStoryboardPdf({ folderPath, html: '<p>x</p>' } as never)]) assert.match(String((made as { error?: string }).error), /not there any more/);
    assert.equal(existsSync(folderPath), false);
    renameSync(`${folderPath} renamed`, folderPath);
    // Moved while a write of it is on its way.
    for (const write of [
      () => page.client.project!.writeProjectFile({ folderPath, relativePath: '.aivp-lock.json', data: '{}' }),
      () => page.client.project!.writeTasks!({ folderPath, journal: { version: 1, shots: [], video: [task] } } as never),
    ]) {
      const looks = fsPromises.stat;
      let times = 0;
      fsPromises.stat = (async (path: string, ...rest: never[]) => {
        const found = await looks(path, ...rest);
        if (path === folderPath && (times += 1) === 1) renameSync(folderPath, `${folderPath} renamed`);
        return found;
      }) as never;
      try { await assert.rejects(write(), /not there any more|ENOENT/); } finally { fsPromises.stat = looks; }
      assert.equal(existsSync(folderPath), false);
      renameSync(`${folderPath} renamed`, folderPath);
    }
    await page.client.project!.saveProject({ folderPath, project: { ...project, turn: 3 } });
    } finally { page.close(); }
  });

  test('a tab that lost its connection, or waits at a question, does not get a save for its own', async () => {
    const folderPath = await makeProject('Late tab');
    const other = await open(server, session);
    // By hand, a page whose stream was away for longer than the server waits.
    const headers = { ...good(), 'x-studio-page': 'a-page-that-slept-long' };
    const post = (path: string, body: object) => raw(server.origin, 'POST', `/api/v1/project/${path}`, headers, JSON.stringify(body));
    assert.equal((await post('loadProject', { folderPath, ask: true })).status, 200);
    await wait(400);
    assert.equal((await post('saveProject', { folderPath, project: { version: 3, turn: 1 } })).status, 200, 'nobody else saved');
    await other.client.project!.loadProject({ folderPath, ask: true });
    await other.client.project!.saveProject({ folderPath, project: { version: 3, turn: 2 } });
    await wait(400);
    assert.match((await post('saveProject', { folderPath, project: { version: 3, turn: 3 } })).text, /saved in another window/);
    // Read before the question about its links, saved by the other one meanwhile.
    mkdirSync(join(films, 'linked from late'), { recursive: true });
    symlinkSync(join(films, 'linked from late'), join(folderPath, 'media/late'));
    asked = [];
    answer = () => null;
    const loading = page.client.project!.loadProject({ folderPath, ask: true });
    await until(() => asked.length, 'it is asked');
    await other.client.project!.saveProject({ folderPath, project: { version: 3, turn: 4 } });
    await page.client.consent!.answer({ questionId: asked[0].questionId, accepted: false });
    assert.equal((await loading).project.turn, 2);
    answer = () => ({ accepted: false });
    await assert.rejects(page.client.project!.saveProject({ folderPath, project: { version: 3, turn: 5 } }), /saved in another window/);
    // A save that waits for the user does not hold the others of its project.
    const drafts = join(films, 'drafts of late');
    mkdirSync(drafts);
    symlinkSync(drafts, join(folderPath, 'drafts'));
    asked = [];
    answer = () => null;
    const waiting = other.client.project!.saveProject({ folderPath, project: { version: 3, turn: 6 }, assets: [{ relativePath: 'drafts/script.md', data: 'Mine' }] });
    const question = await new Promise<string>((done) => { other.client.consent!.onQuestion(({ questionId }) => done(questionId)); });
    assert.equal((await page.client.project!.loadProject({ folderPath, ask: false })).project.turn, 4);
    await other.client.consent!.answer({ questionId: question, accepted: false });
    await waiting;
    assert.deepEqual(readdirSync(drafts), []);
    assert.equal((await page.client.project!.loadProject({ folderPath, ask: false })).project.turn, 6);
    answer = () => ({ accepted: false });
    other.close();
  });

  test('a question is for the page that caused it, and is answered once', async () => {
    const other = await open(server, session);
    const seen: BackendQuestion[] = [];
    other.client.consent!.onQuestion((question) => seen.push(question));
    await wait(50);
    asked = [];
    answer = () => null;
    const picking = page.client.project!.selectFolder();
    await until(() => asked.length, 'it is asked');
    const { questionId } = asked[0];
    await assert.rejects(other.client.consent!.answer({ questionId, accepted: true, path: films }), /not open any more/);
    // What cannot be used is refused, and the user can choose again.
    await assert.rejects(page.client.consent!.answer({ questionId, accepted: true, path: root }), /outside the folders/);
    await assert.rejects(page.client.consent!.answer({ questionId, accepted: true, path: join(films, 'missing') }), /does not exist/);
    await assert.rejects(page.client.consent!.answer({ questionId, accepted: 'yes' as never }), /yes or a no/);
    const twice = await Promise.allSettled([1, 2].map(() => page.client.consent!.answer({ questionId, accepted: true, path: films })));
    assert.deepEqual(twice.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
    assert.equal(await picking, films);
    assert.equal(seen.length, 0);
    other.close();
  });

  test('a folder that is only a place does not say that agents may use it, and one to keep files in does (#257)', async () => {
    const messages: string[] = [];
    answer = (question) => { messages.push(question.message); return { accepted: true, path: films }; };
    await page.client.project!.selectFolder();
    await page.client.project!.selectFolder({ isLibrary: true });
    assert.equal(messages[0], '');
    assert.match(messages[1], /agents can also read the files/);
    answer = () => ({ accepted: false });
  });

  test('a link to a computer that nobody allowed is outside, and is not followed (#258)', async () => {
    const asked: string[] = [];
    const linked = await createRoots({ roots: [films], linkHost: (path) => { asked.push(path); return path.includes('shared') ? 'evil' : ''; } });
    await assert.rejects(linked.assertInside(join(films, 'shared', 'a.mp4')), /outside the folders/);
    assert.ok(asked.length);
  });

  test('when a page goes, its questions are a no; a stream that breaks for a moment loses nothing', async () => {
    const other = await open(server, session);
    let questions = 0;
    other.client.consent!.onQuestion(() => { questions += 1; });
    await wait(50);
    const left = other.client.project!.selectFolder();
    left.catch(() => undefined);
    await until(() => questions, 'it is asked');
    other.close();
    await wait(400);
    // Its events, by hand: the stream is cut, something is told meanwhile, and it goes on from the last one.
    const id = 'a-page-that-comes-back';
    const headers = { ...good(), 'x-studio-page': id };
    const read = async (extra = {}) => {
      const stop = new AbortController();
      const reader = (await fetch(`${server.origin}/api/v1/events`, { headers: { ...headers, ...extra }, signal: stop.signal })).body!.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      void (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) return; text += value; } } catch { /* cut */ } })();
      await wait(60);
      return { text: () => text, stop: () => stop.abort() };
    };
    const first = await read();
    server.broadcast('localAi:streamEvent', { id: 'one' });
    await until(() => first.text().includes('"one"'), 'the first event');
    const last = /id: (\S+)/.exec(first.text())![1];
    first.stop();
    await wait(50);
    server.broadcast('localAi:streamEvent', { id: 'two' });
    const second = await read({ 'last-event-id': last });
    await until(() => second.text().includes('"two"'), 'what was told meanwhile');
    assert.doesNotMatch(second.text(), /"one"/);
    // A question without a stream that comes late does not take the stream away (#236).
    assert.match((await raw(server.origin, 'GET', '/api/v1/events', { ...headers, 'x-studio-once': 'shown' })).text, /"two"/);
    await wait(400);
    server.broadcast('localAi:streamEvent', { id: 'after' });
    await until(() => second.text().includes('"after"'), 'the stream goes on');
    second.stop();
    await wait(400);
    const third = await read({ 'last-event-id': last });
    assert.doesNotMatch(third.text(), /"two"/, 'the page had gone');
    server.broadcast('localAi:streamEvent', { id: 'three' });
    await until(() => third.text().includes('"three"'), 'a page that comes back late hears again');
    third.stop();
  });

  test('only a few tabs of a browser keep a stream, and one that goes away leaves its place (#236)', async () => {
    const held = new Set<string>();
    const request = async (name: string, _options: unknown, work: (lock: object | null) => unknown) => {
      if (held.has(name)) return work(null);
      held.add(name);
      try { return await work({ name }); } finally { held.delete(name); }
    };
    const takeStream = takeStreamOf({ request } as never);
    const taken = await Promise.all([1, 2, 3, 4].map(() => takeStream()));
    assert.ok(taken.every(Boolean) && held.size === 4);
    assert.equal(await takeStream(), null);
    taken[1]!();
    await wait(10);
    assert.ok(await takeStream());
  });

  test('two tabs that save the same project leave a whole one, and the late one is told', async () => {
    const folderPath = await makeProject('Two tabs');
    const other = await open(server, session);
    const save = (client: HttpConnection['client'], tab: string, turn: number) => client.project!.saveProject({ folderPath, project: { version: 3, name: tab, turn, filler: tab.repeat(50_000) } });
    /** As the page does: it reads the project, and then works with it. */
    const load = async (client: HttpConnection['client']) => {
      const loaded = await client.project!.loadProject({ folderPath, ask: true });
      await client.project!.adoptProject!({ folderPath, saveCount: loaded.saveCount! });
      return loaded;
    };
    await load(other.client);
    const saved = await Promise.allSettled(Array.from({ length: 10 }, (_, turn) => [save(page.client, 'one', turn), save(other.client, 'two', turn)]).flat());
    const refused = saved.filter((result) => result.status === 'rejected');
    assert.ok(refused.length >= 9 && refused.length < 20, `${refused.length} refused`);
    for (const { reason } of refused) assert.match(reason.message, /saved in another window/);
    const { project } = await load(page.client);
    assert.equal(project.filler, project.name.repeat(50_000));
    // Whoever opens it again goes on, and then it is the other one who is late.
    await save(page.client, 'one', 11);
    await assert.rejects(save(other.client, 'two', 12), /saved in another window/);
    // Read again, but the user chose another thing: this window still has the old one.
    await other.client.project!.loadProject({ folderPath, ask: true });
    await assert.rejects(save(other.client, 'two', 12), /saved in another window/);
    assert.equal((await load(other.client)).project.turn, 11);
    await save(other.client, 'two', 13);
    // Through a link it is the same project, and project.json written alone or by a pull is a save too.
    const link = join(films, 'Two tabs link');
    symlinkSync(folderPath, link);
    await assert.rejects(page.client.project!.saveProject({ folderPath: link, project: { version: 3 } }), /saved in another window/);
    await assert.rejects(page.client.project!.writeProjectFile({ folderPath, relativePath: 'project.json', data: '{"version":3}' }), /saved in another window/);
    await assert.rejects(page.client.project!.applyPull({ folderPath, relativePaths: ['media/images/a.png'], stamp: 's1' }), /saved in another window/);
    assert.equal((await load(page.client)).project.turn, 13);
    // A pull puts its project.json with its files, in one step.
    await page.client.project!.clearPull!({ folderPath });
    await page.client.project!.stagePull!({ folderPath, relativePath: 'media/images/pulled.png', data: new Uint8Array(PNG) });
    await assert.rejects(page.client.project!.applyPull!({ folderPath, relativePaths: ['media/images/pulled.png'], stamp: 's2', project: '{' }));
    assert.ok(!existsSync(join(folderPath, 'media/images/pulled.png')), 'nothing is moved for a project.json that cannot be read');
    assert.deepEqual(await page.client.project!.applyPull!({ folderPath, relativePaths: ['media/images/pulled.png'], stamp: 's2', project: '{"version":3,"turn":14}' }), []);
    await assert.rejects(save(other.client, 'two', 15), /saved in another window/);
    assert.equal((await load(other.client)).project.turn, 14);
    // Each window has its own pull, also of the same file.
    await load(page.client);
    const pull = (client: HttpConnection['client'], bytes: number[]) => client.project!.stagePull!({ folderPath, relativePath: 'media/images/both.png', data: new Uint8Array(bytes) });
    await page.client.project!.clearPull!({ folderPath });
    await pull(page.client, [1]);
    await other.client.project!.clearPull!({ folderPath });
    await pull(other.client, [2]);
    assert.deepEqual(await page.client.project!.applyPull!({ folderPath, relativePaths: ['media/images/both.png'], stamp: 's3', project: '{"version":3,"turn":16}' }), []);
    assert.deepEqual([...readFileSync(join(folderPath, 'media/images/both.png'))], [1]);
    other.close();
  });

  test('a link of a project out of the approved folders is not used, not even with a yes', async () => {
    const folderPath = await makeProject('Way out');
    const away = join(root, 'away');
    mkdirSync(away);
    writeFileSync(join(away, 'b.png'), PNG);
    writeFileSync(join(away, 'm.safetensors'), 'weights');
    symlinkSync(away, join(folderPath, 'media/away'));
    answer = () => ({ accepted: true });
    asked = [];
    const { projectId } = await page.client.project!.loadProject({ folderPath, ask: true });
    assert.equal((await fetch(`${server.origin}/api/v1/projects/${projectId}/files/media/away/b.png`, { headers: good() })).status, 403);
    await assert.rejects(page.client.studioTools!.allowFiles({ imagePath: join(folderPath, 'media/away/b.png') }));
    await assert.rejects(page.client.project!.readFile({ filePath: join(folderPath, 'media/away/b.png') }), /outside/);
    await assert.rejects(page.client.project!.saveProject({ folderPath, project: { version: 3 }, assets: [{ relativePath: 'media/away/new.png', data: new Uint8Array(PNG) }] }), /outside/);
    assert.ok(!existsSync(join(away, 'new.png')));
    assert.ok(asked.every(({ detail }) => !detail?.includes(away)), 'nothing is asked that cannot be given');
    // The storyboard PDF goes to exports/.
    rmSync(join(folderPath, 'exports'), { recursive: true, force: true });
    symlinkSync(join(away, 'not yet'), join(folderPath, 'exports'));
    assert.equal((await page.client.project!.exportStoryboardPdf({ folderPath, html: '<p>x</p>' } as never)).ok, false);
    await assert.rejects(page.client.project!.stagePull({ folderPath, relativePath: 'media/away/pulled.png', data: new Uint8Array(PNG) }), /outside/);
    assert.ok(!existsSync(join(away, 'not yet')));
    // Nor by the models of the local AI, nor where a pull keeps what it replaces.
    await assert.rejects(page.client.localModels!.remove({ root: folderPath, files: ['media/away/m.safetensors'] }), /outside/);
    assert.deepEqual(await page.client.localModels!.check({ root: folderPath, files: ['media/away/m.safetensors'] }), { 'media/away/m.safetensors': { exists: false } });
    assert.ok(existsSync(join(away, 'm.safetensors')));
    symlinkSync(away, join(folderPath, 'conflicts'));
    await assert.rejects(page.client.project!.applyPull({ folderPath, relativePaths: ['media/images/x.png'], stamp: 's1' }), /outside/);
    await assert.rejects(page.client.project!.statProjectPath!({ folderPath, relativePath: 'media/away/b.png' }), /outside/);
    answer = () => ({ accepted: false });
  });

  test('a pipe is never read, and a private file is neither shown nor taken', { skip: process.platform === 'win32' }, async () => {
    const folderPath = await makeProject('Pipes');
    // No program may start here, but a socket is as little a file as a pipe.
    const socket = createServer().listen(join(folderPath, 'media/images/pipe.png'));
    await once(socket, 'listening');
    const { projectId } = await page.client.project!.loadProject({ folderPath });
    assert.equal((await fetch(`${server.origin}/api/v1/projects/${projectId}/files/media/images/pipe.png`, { headers: good() })).status, 404);
    await assert.rejects(readWhole(join(folderPath, 'media/images/pipe.png'), () => undefined));
    await assert.rejects(page.client.project!.readFile({ filePath: join(folderPath, 'media/images/pipe.png') }), /not a file|ENXIO/);
    await assert.rejects(page.client.project!.prepareVideoForEditing({ filePath: join(folderPath, 'media/images/pipe.png') }), /not a video file/);
    socket.close();
    mkdirSync(join(films, '.ssh'), { recursive: true });
    writeFileSync(join(films, '.ssh/key.json'), '{}');
    symlinkSync(join(films, '.ssh/key.json'), join(films, 'harmless.json'));
    writeFileSync(join(films, 'plain.json'), '{}');
    const shown = (await createRoots({ roots: [films], isPrivate: (path) => path.includes('/.ssh/') }).then((roots) => roots.browse(films, ['json']))).folders.map(({ name }) => name);
    assert.ok(shown.includes('plain.json') && !shown.includes('harmless.json'), String(shown));
  });

  test('what waits has an end: too much work at once is refused before it starts', async () => {
    answer = () => null;
    asked = [];
    let left = 520;
    const many = Array.from({ length: left }, () => page.client.project!.selectFolder().then((value) => value, (error: Error) => error.message).finally(() => { left -= 1; }));
    await until(() => asked.length >= left, 'each is asked or refused');
    assert.ok(asked.length <= 500, `${asked.length} questions`);
    answer = () => ({ accepted: false }); // for one that is asked late
    for (const { questionId } of [...asked]) await page.client.consent!.answer({ questionId, accepted: false }).catch(() => undefined);
    const results = await Promise.all(many);
    assert.ok(results.filter((result) => typeof result === 'string').length >= 20, 'the rest is refused');
    answer = () => ({ accepted: false });
    assert.ok(await page.client.providerMode!.get());
  });

  test('a request that is not well made is refused, and the server goes on', async () => {
    const post = (path: string, body: string, headers = {}) => raw(server.origin, 'POST', `/api/v1${path}`, { ...good(), ...headers }, body);
    assert.equal((await post('/project/statProject', '{')).status, 400);
    assert.equal((await post('/project/statProject', 'null')).status, 400);
    assert.equal((await post('/project/statProject', '[]')).status, 400);
    assert.equal((await post('/project/statProject', '{}', { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await post('/project/saveProject', 'x', { 'content-type': 'multipart/form-data; boundary=b' })).status, 400);
    assert.equal((await post('/project/nothing', '{}')).status, 404);
    assert.equal((await post('/project/constructor', '{}')).status, 404);
    assert.equal((await post('/providerMode/get', '', { 'x-studio-page': '' })).status, 400);
    const long = await new Promise<number>((resolve, reject) => {
      const { hostname, port } = new URL(server.origin);
      const sent = httpRequest({ hostname, port, method: 'POST', path: '/api/v1/project/statProject', headers: { ...good(), 'content-length': String(300 * 1024 * 1024) } }, (response) => { resolve(response.statusCode!); sent.destroy(); });
      sent.on('error', reject);
      sent.write('{');
    });
    assert.equal(long, 413);
    assert.equal((await post('/providerMode/get', '')).status, 200);
    const failed = JSON.parse((await post('/project/statProject', '{')).text);
    assert.ok(usable(contract.components.responses.Failed.content['application/json'].schema)(failed));
  });

  test('the local AI bridge is not a way back into this server', async () => {
    const url = `${server.origin}/api/v1/providerMode/get`;
    for (const address of [url, url.replace('127.0.0.1', 'localhost'), url.replace('127.0.0.1', '127.0.0.2'), url.replace('127.0.0.1', '[::1]'), url.replace('127.0.0.1', '0.0.0.0')]) await assert.rejects(page.client.localAi!.request({ url: address, method: 'POST' }), /the app itself/, address);
  });

  test('a program of this computer that is not at a usual address is asked about, once', async () => {
    const seen: string[] = [];
    const programs = await Promise.all([1, 2].map(async () => { const program = createHttpServer((request, reply) => { seen.push(`${request.method} ${request.url}`); reply.end('{}'); }); program.listen(0, '127.0.0.1'); await once(program, 'listening'); return program; }));
    const [first, second] = programs.map((program) => `http://127.0.0.1:${(program.address() as { port: number }).port}`);
    const get = (url: string) => page.ask({ url, method: 'GET', headers: {}, redirect: 'follow' });
    asked = [];
    answer = ({ message }) => ({ accepted: message.includes(first.slice(7)) });
    assert.equal(((await get(`${first}/a`)).answer as { status: number }).status, 200);
    assert.equal(((await get(`${first}/b`)).answer as { status: number }).status, 200);
    assert.match(((await get(`${second}/c`)).answer as { refused: string }).refused, /not allowed the app to connect/);
    assert.deepEqual(seen, ['GET /a', 'GET /b']);
    assert.equal(asked.length, 2);
    // The same one, written in other ways.
    for (const name of ['[::ffff:127.0.0.1]', 'localhost.']) assert.match(((await get(`${second.replace('127.0.0.1', name)}/d`)).answer as { refused: string }).refused, /not allowed the app to connect/, name);
    await assert.rejects(page.client.localAi!.request({ url: `${second}/e`, method: 'GET' }), /not allowed the app to connect/);
    assert.equal(seen.length, 2);
    answer = () => ({ accepted: false });
    programs.forEach((program) => program.close());
  });

  test('a model is downloaded with the Hugging Face token of the server, whatever the page says', async (t) => {
    const heads: Array<Record<string, string>> = [];
    t.mock.method(https, 'get', (_url: URL, { headers }: { headers: Record<string, string> }) => { heads.push(headers); throw new Error('Not today'); });
    const download = () => page.client.localModels!.download({ id: 'm', url: 'https://huggingface.co/a/b/resolve/main/m.safetensors', root: films, relativePath: 'vae/m.safetensors', token: 'of-the-page' });
    await download();
    await page.client.providers!.setKey({ provider: 'huggingface', key: 'hf_of_the_server' });
    await download();
    assert.deepEqual(heads.map(({ Authorization }) => Authorization), [undefined, 'Bearer hf_of_the_server']);
    await page.client.providers!.deleteKey({ provider: 'huggingface' });
  });

  test('the folder picker shows folders and projects, not hidden ones nor ways out', async () => {
    mkdirSync(join(films, '.ssh'), { recursive: true });
    const top = await page.client.folders!.browse({});
    assert.deepEqual(top.folders.map(({ path }) => path), [films]);
    const { folders: inside, parent } = await page.client.folders!.browse({ path: films });
    const names = inside.map(({ name }) => name);
    assert.equal(parent, null);
    assert.ok(names.includes('Media') && !names.includes('.ssh') && !names.includes('way-out') && !names.includes('dangling'));
    assert.equal(inside.find(({ name }) => name === 'Media')!.isProject, true);
    const made = await page.client.folders!.create({ path: films, name: 'New ñ' });
    assert.ok(existsSync(made.path));
    for (const name of ['../x', 'a/b', '', '.hidden', 'New ñ', ' x', 'x.']) await assert.rejects(page.client.folders!.create({ path: films, name }), Error, name);
    await assert.rejects(page.client.folders!.browse({ path: join(films, '.ssh') }), /keys or sign-in/);
  });
});
