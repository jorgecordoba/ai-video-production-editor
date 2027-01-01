/** The local server (#116): the page, the services of the app over HTTP, their events, and the media of the projects. README.md says what each file does. */
import packageInfo from '../package.json' with { type: 'json' };
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serve, type ServerType } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { setBroadcast } from './services/broadcast.js';
import { messageOfError } from './services/disk-errors.js';
import { isLocalWebUrl } from './services/file-access.js';
import { ffmpegBinaryPath } from './services/ffmpeg-handler.js';
import localAgents from './services/local-agents.js';
import agentWriter from './services/agent-writer.js';
import studioMcp from './services/studio-mcp-server.js';
import { createProviderMode } from './services/mock/mock-gate.js';
import { createStudioServices } from './services/studio-services.js';
import { mapAddresses } from '../src/utils/fileUrl.ts';
import { hostFolderOf } from '../src/utils/hostFolder.ts';
import { API, createGuards, Refused } from './guards.ts';
import { createDesktopSettings, desktopFolders } from './desktopSettings.ts';
import { createKeys } from './keys.ts';
import { createMedia, mediaSecret, readWhole } from './media.ts';
import { channelOf, isForAgents, placesOf } from './operations.ts';
import type { SendOnce } from './outside.ts';
import { createPages, createQuestions, type Page } from './pages.ts';
import { createPdfPrinter } from './pdf.ts';
import { createRelay, MOCK_FOLDER, type RelayRequest } from './relay.ts';
import { createRoots } from './roots.ts';

const MB = 1024 * 1024;
const MOST_JSON = 256 * MB;
const MOST_FILES = 2048 * MB;
/** After this the page gets a number instead of the answer, and is told when it is there: the browser has only six connections. */
const SLOW_MS = 1500;
const MOST_CALLS = 500;
const MOST_PARTS = 20_000;
/** For what is only a few words. */
const SMALL = MB;

const PAGE_TYPES: Record<string, string | undefined> = { __proto__: null as never, html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', ico: 'image/x-icon', webp: 'image/webp', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', json: 'application/json', wasm: 'application/wasm', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav' };
/** Nothing is sent to a provider from the page: that goes through the server, which has the keys (relay.ts). Pictures and players may show a public address. */
const PAGE_POLICY = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "connect-src 'self' blob: data:",
  "img-src 'self' https: blob: data:", "media-src 'self' https: blob: data:", "font-src 'self' data:", "worker-src 'self' blob:", "frame-src 'self' blob:",
  "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
const EVERY_ANSWER = { 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer' };

export type ServerOptions = {
  /** Settings of the app: what was allowed, the mode, the voice samples. */
  dataFolder: string;
  /** The folders where projects may be. */
  roots: string[];
  /** 0: any that is free. */
  port?: number;
  /** The built page. */
  dist: string;
  openPath?: (folder: string) => Promise<string>;
  /** Claude Code, Codex and Antigravity of this computer, and `/mcp`. */
  agents?: boolean;
  /** The first of `roots` as the computer around this container sees it: for the files that DaVinci Resolve opens there. */
  hostRoot?: string;
  /** The address it listens on. Its own (127.0.0.1) unless it is in a container, which publishes the port there. */
  listen?: string;
  /** Only tests change these. `sendOnce`: how a request leaves this computer. */
  sendOnce?: SendOnce;
  graceMs?: number;
  slowMs?: number;
  env?: NodeJS.ProcessEnv;
};

const errorAnswer = (status: number, message: string) => Response.json({ error: { message } }, { status });
const messageOf = messageOfError;

/** The body, refused as soon as it is longer than it may be. */
const readBody = async (request: Request, most: number): Promise<Buffer> => {
  const tooLong = () => new Refused(413, `This is too large to send: ${Math.round(most / MB)} MB at most.`);
  if (Number(request.headers.get('content-length') ?? 0) > most) throw tooLong();
  const length = Number(request.headers.get('content-length') ?? NaN);
  // Once in memory, not in parts and then whole: a save can bring hundreds of MB (#155).
  const whole = Number.isInteger(length) && length > 0 ? Buffer.allocUnsafeSlow(length) : null;
  const parts: Uint8Array[] = [];
  let size = 0;
  if (request.body) for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > (whole ? length : most)) throw tooLong();
    if (whole) whole.set(part, size - part.length); else parts.push(part);
  }
  if (whole && size < length) throw new Refused(400, 'The request ended before its end.');
  return whole ?? Buffer.concat(parts);
};

/** The parts of a form by name, where they are in `body` and not copied. Null: it is not a form as browsers write them. */
export const formParts = (body: Buffer, type: string): Map<string, Buffer> | null => {
  const [, quoted, plain] = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type) ?? [];
  const line = Buffer.from(`\r\n--${quoted ?? plain}`);
  if (line.length < 5 || !body.subarray(0, line.length - 2).equals(line.subarray(2))) return null;
  const parts = new Map<string, Buffer>();
  for (let at = line.length - 2; ;) {
    if (body.toString('latin1', at, at + 2) === '--') return parts;
    const head = body.indexOf('\r\n\r\n', at);
    const end = head < 0 ? -1 : body.indexOf(line, head + 2);
    if (end < 0 || head - at > 4096) return null;
    const [, name] = /^content-disposition:[^\r\n]*;\s*name="([^"\r\n]*)"/im.exec(body.toString('utf8', at, head)) ?? [];
    if (name === undefined || parts.has(name) || parts.size >= MOST_PARTS) return null;
    parts.set(name, body.subarray(Math.min(head + 4, end), end));
    at = end + line.length;
  }
};

/** What the page sent: JSON, or a form with the JSON in `request` and the bytes in parts of their own. */
const payloadOf = async (request: Request, mostJson = MOST_JSON) => {
  const type = request.headers.get('content-type') ?? '';
  if (/^application\/json\b/i.test(type)) {
    const text = (await readBody(request, mostJson)).toString('utf8');
    if (!text) return undefined;
    try { return JSON.parse(text); } catch { throw new Refused(400, 'The request is not JSON.'); }
  }
  if (/^multipart\/form-data\b/i.test(type)) {
    if (mostJson < MOST_JSON) throw new Refused(415, 'This request is JSON.');
    const form = formParts(await readBody(request, MOST_FILES), type);
    if (!form) throw new Refused(400, 'The form cannot be read.');
    let payload: any;
    try { payload = JSON.parse(form.get('request')!.toString('utf8')); } catch { throw new Refused(400, 'The form has no request.'); }
    const data = form.get('data');
    if (data) payload.data = data;
    if (Array.isArray(payload?.assets)) for (const [index, asset] of payload.assets.entries()) {
      if (typeof asset?.data === 'string') continue;
      asset.data = form.get(`asset-${index}`);
      if (!asset.data) throw new Refused(400, 'A file came without its content.');
    }
    return payload;
  }
  if (type) throw new Refused(415, 'Requests are JSON or a form.');
  return undefined;
};

const answerOf = (value: unknown): Response => {
  if (value instanceof Uint8Array) return new Response(value as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': 'application/octet-stream' } });
  return value === undefined ? new Response(null, { status: 204 }) : Response.json(value);
};

export const startStudioServer = async ({ dataFolder, roots: rootFolders, port = 4310, dist, openPath, agents = false, hostRoot, listen = '127.0.0.1', graceMs, slowMs = SLOW_MS, env = process.env, sendOnce }: ServerOptions) => {
  if (hostRoot && rootFolders.length !== 1) throw new Error('STUDIO_HOST_PROJECTS_ROOT is for one folder of projects.');
  const around = hostRoot ? hostFolderOf(resolve(rootFolders[0]), hostRoot) : null;
  await mkdir(dataFolder, { recursive: true, mode: 0o700 });
  const keys = await createKeys({ folder: dataFolder, env });
  const providerMode = createProviderMode({ env, folder: dataFolder, ffmpeg: ffmpegBinaryPath });
  providerMode.guardFetch();

  const handlers = new Map<string, (event: { sender: Page }, payload: any) => unknown>();
  const ipc = {
    handle: (channel: string, handler: (event: { sender: Page }, payload: any) => unknown) => { handlers.set(channel, handler); },
    on: (channel: string, handler: (event: { sender: Page }, payload: any) => unknown) => { handlers.set(channel, handler); },
  };
  providerMode.register(ipc);

  const pages = createPages({ graceMs });
  const questions = createQuestions();
  setBroadcast((channel: string, payload: unknown) => { for (const page of pages.all()) page.send(channel, payload); });

  const ownFolders = ['voice-samples', 'media-cache'].map((name) => join(dataFolder, name));
  await Promise.all(ownFolders.map((folder) => mkdir(folder, { recursive: true })));

  type PickOptions = { kind: 'folder' | 'file' | 'save'; title?: string; message?: string; defaultPath?: string; filters?: Array<{ extensions: string[] }> };
  const pick = async (page: Page, { kind, title, message = '', defaultPath, filters }: PickOptions) => {
    const extensions = (filters ?? []).flatMap((filter) => filter.extensions).filter((extension) => extension !== '*');
    let chosen = '';
    const answer = await questions.ask(page, {
      title: title ?? (kind === 'folder' ? 'Choose a folder' : 'Choose a file'), message, accept: kind === 'save' ? 'Save' : 'Choose', pick: kind, extensions,
      ...(defaultPath ? { startFolder: dirname(defaultPath), fileName: basename(defaultPath) } : {}),
    }, async ({ path }) => {
      const full = await roots.assertInside(path);
      await roots.assertShown(kind === 'folder' ? full : dirname(full));
      const stats = await stat(full).catch(() => null);
      if (kind === 'file') services.fileAccess.assertReadable(full);
      if (kind === 'save') services.fileAccess.assertWritable(full);
      if (kind === 'folder' && !stats?.isDirectory()) throw new Error('This folder does not exist.');
      if (kind === 'file' && !stats?.isFile()) throw new Error('This file does not exist.');
      if (kind === 'save') {
        if (extensions.length && !extensions.includes(extname(full).slice(1).toLowerCase())) throw new Error(`The name has to end in .${extensions[0]}`);
        if (!(await stat(dirname(full)).catch(() => null))?.isDirectory()) throw new Error('This folder does not exist.');
        if (stats && !stats.isFile()) throw new Error('This name is taken by a folder.');
      }
      chosen = full;
    });
    if (!answer.accepted) return null;
    if (kind === 'save' && await stat(chosen).then(() => true, () => false)) {
      const { accepted } = await questions.ask(page, { title: 'Replace the file', message: 'There is already a file with this name. Replace it?', detail: chosen, accept: 'Replace' });
      if (!accepted) return null;
    }
    return chosen;
  };

  const services = createStudioServices({
    ipc,
    dataFolder,
    openRoots: [dist],
    documents: rootFolders[0],
    providerMode,
    ask: async (page: Page, { title, message, detail, buttons, checkboxLabel }: { title: string; message: string; detail?: string; buttons: [string, string]; checkboxLabel?: string }) => {
      const { accepted, remember } = await questions.ask(page, { title, message, detail, cancel: buttons[0], accept: buttons[1], ...(checkboxLabel ? { checkbox: checkboxLabel } : {}) });
      return accepted && (remember && checkboxLabel ? 'checked' : true);
    },
    pick,
    openPath: openPath ?? (async () => 'This server cannot open folders.'),
    printPdf: (html: string) => printPdf(html),
    version: packageInfo.version,
    windowOf: (page: Page | null) => { const open = page && pages.living(page.id); return open ? { webContents: open } : null; },
    foldersOf: (paths: string[]) => [...new Set(paths.map((path) => dirname(path)))].map((folderPath) => ({ folderPath, projectId: media.serve(folderPath) })),
    around,
    isInRoots: (real: string) => roots.holds(real),
  });
  const printPdf = createPdfPrinter({ assertReadable: services.assertReadable });
  const media = createMedia({ assertReadable: services.assertReadable, secret: await mediaSecret(dataFolder) });
  const roots = await createRoots({ roots: rootFolders, own: ownFolders, isPrivate: (path) => { try { services.fileAccess.assertWritable(path); return false; } catch { return true; } }, linkHost: (path) => services.fileAccess.unknownLinkOf(path) });

  let guards = createGuards('');
  let mediaRoot = '';

  /** An address of a served file, as the file it stands for. One that is not ours stays as it is, and is not found. */
  const asFile = (text: string) => {
    if (!text.startsWith(`${mediaRoot}/`)) return text;
    const [, id, path] = /^([\w-]+)\/files\/([^?#]+)/.exec(text.slice(mediaRoot.length + 1)) ?? [];
    const folder = id && media.folderOf(id);
    if (!folder) throw new Error('This file is not one of an open project.');
    try {
      const names = path.split('/').map(decodeURIComponent);
      if (names.some((name) => name === '' || name === '.' || name === '..' || /[\\/\0]/.test(name))) throw new Error();
      return pathToFileURL(join(folder, ...names)).href;
    } catch { throw new Error('This file is not one of an open project.'); }
  };
  /** In a page of HTML too. */
  const asFiles = (text: string) => { const root = `${mediaRoot.replace(/[.]/g, '\\.')}/[\\w-]+/files/`; return (mediaRoot && text.includes(mediaRoot) ? text.replaceAll(new RegExp(`(?<=")${root}[^"]+(?=")|${root}[^"'\\s<>)]+`, 'g'), (address) => asFile(address.replaceAll('&#39;', "'").replaceAll('&amp;', '&')).replaceAll('&', '&amp;')) : text); };

  const notAllowed = (url: string) => `You have not allowed the app to connect to the program at "${new URL(url).host}".`;
  let isClosing = false;
  const run = async (id: string, page: Page, sent: any) => {
    if (isClosing) throw new Error('The server is stopping.');
    if (!agents && isForAgents(id)) throw new Error('Local agents are off in this server.');
    // What is saved is written as it comes: the page turned its addresses back, and an old one that it could not stays readable as such.
    const change = id === 'project.exportStoryboardPdf' ? asFiles : id !== 'studioTools.reply' ? asFile
      : (text: string) => { try { return asFile(text); } catch { return text; } }; // an agent waits for this answer
    const payload = /^project\.(save|write|stage|addTasks)/.test(id) ? sent : mapAddresses(sent, change);
    for (const place of placesOf(id, payload)) await roots.assertInside(place);
    if (id.startsWith('localAi.') && typeof payload?.url === 'string' && isLocalWebUrl(payload.url)) {
      if (isThisServer(payload.url)) throw new Error('This address is the app itself.');
      if (!await services.programAllowed(payload.url, page)) throw new Error(notAllowed(payload.url));
    }
    if (id === 'localModels.download') payload.token = keys.get('huggingface'); // server/services/local-ai.js sends it to huggingface.co only
    const answer = await handlers.get(channelOf.get(id)!)!({ sender: page }, payload);
    if (id === 'project.loadProject') return { ...(answer as object), projectId: media.serve(payload.folderPath) };
    if (id === 'studioTools.reply') return undefined;
    return answer;
  };
  const { relay, mockMedia } = createRelay({
    paidJobs: services.paidJobs,
    keys,
    mediaRoot: () => mediaRoot,
    inMode: providerMode.through,
    readFile: async (address) => {
      // One that the mock mode made and no save has written yet: a new frame that is filmed at once.
      const made = `${mediaRoot}/${MOCK_FOLDER}/files/`;
      if (providerMode.mode !== 'live' && address.startsWith(made)) {
        const { status, body } = await mockMedia(address.slice(made.length), new Headers());
        if (status !== 200 || !body) throw new Refused(404, 'There is no such mock file.');
        return Buffer.from(await new Response(body as ReadableStream<Uint8Array>).arrayBuffer());
      }
      const file = asFile(address);
      if (file === address) throw new Refused(403, 'This file is not one of an open project.');
      return readWhole(await roots.assertInside(fileURLToPath(file)), services.assertReadable);
    },
    assertLocal: async (url, page) => {
      if (!isLocalWebUrl(url)) throw new Refused(403, 'Only https addresses are used outside this computer.');
      if (isThisServer(url)) throw new Refused(403, 'This address is the app itself.');
      if (!providerMode.staysHere(url)) throw new Refused(403, `Other computers are not used in the ${providerMode.mode} mode.`);
      if (!await services.programAllowed(url, page)) throw new Refused(403, notAllowed(url));
      if (!await services.networkAllowed(url, page)) throw new Refused(403, `You have not allowed the app to connect to "${new URL(url).hostname}".`);
    },
    sendOnce,
    isClosing: () => isClosing,
  });
  let ownPort = 0;
  const isThisServer = (address: string) => { try { const url = new URL(address); return Number(url.port || (url.protocol === 'https:' ? 443 : 80)) === ownPort && /^(127\.|0\.0\.0\.0|localhost|.*\.localhost|\[)/.test(url.hostname); } catch { return false; } };

  /** Answers that took long, until the page that asked comes for them. */
  const calls = new Map<string, { page: Page; answer: Promise<Response>; isDone: boolean; taken: () => void; stop: () => void; end: () => void }>();
  /** Requests for a provider that have no answer yet, by the name the page gave them. */
  const stops = new Map<string, { page: Page; stop: () => void }>();
  let running = 0;
  /** `whenGone`: the answer for a page that went away after it started. `stop`: ends it when nobody waits for it any more. */
  const soonOrLater = async (page: Page, start: () => Promise<Response>, { whenGone = () => errorAnswer(400, 'The page was closed.'), stop = () => {}, isStopped = (): boolean => false, callId = randomBytes(16).toString('base64url') } = {}) => {
    // Before it starts: what was refused must not happen later.
    if (running + [...calls.values()].filter((call) => call.isDone).length >= MOST_CALLS) return errorAnswer(429, 'Too much is being done at once. Try again in a moment.');
    running += 1;
    const work = start().finally(() => { running -= 1; });
    let timer: NodeJS.Timeout | undefined;
    const soon = await Promise.race([work, new Promise<null>((resolve) => { timer = setTimeout(resolve, slowMs, null); })]);
    clearTimeout(timer);
    if (soon) return soon;
    if (isStopped()) return whenGone();
    if (page.isDestroyed()) { stop(); return whenGone(); } // nobody would come for the answer
    const forget = () => { calls.delete(callId); stop(); };
    const call = { page, answer: work, isDone: false, end: stop, stop: () => { page.removeListener('destroyed', forget); forget(); }, taken: () => { page.removeListener('destroyed', forget); calls.delete(callId); } };
    calls.set(callId, call);
    page.once('destroyed', forget);
    void work.then(() => { call.isDone = true; page.tell('calls.onDone', { callId }); });
    return Response.json({ callId }, { status: 202 });
  };

  const app = new Hono();
  app.onError((error) => errorAnswer(error instanceof Refused ? error.status : 400, messageOf(error)));
  app.notFound(() => errorAnswer(404, 'There is nothing here.'));
  app.use('*', async (c, next) => {
    guards.assertHost(c.req.raw.headers);
    await next();
    for (const [name, value] of Object.entries(EVERY_ANSWER)) c.res.headers.set(name, value);
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store');
  });
  app.get(`${API}/session`, (c) => {
    const { cookie, page } = guards.openSession(c.req.query('start') ?? '');
    return new Response(null, { status: 303, headers: { Location: page, 'Set-Cookie': cookie } });
  });
  app.use(`${API}/*`, async (c, next) => { guards.assertPage(c.req.method, c.req.raw.headers, { isMedia: /^(GET|HEAD)$/.test(c.req.method) && c.req.path.startsWith(`${API}/projects/`) }); await next(); });

  const pageOf = (c: Context) => pages.open(c.req.header('x-studio-page') ?? '');
  /** What the page needs before it starts. */
  app.post(`${API}/session`, async () => {
    const state = await handlers.get('providerMode:get')!({ sender: null as never }, undefined) as { mode: string };
    return Response.json({ mode: state.mode, live: providerMode.live, agents, ...(around ? { hostFolder: around } : {}), keys: keys.status(), folders: ownFolders.map((folder) => ({ folderPath: folder, projectId: media.serve(folder) })) });
  });
  app.get(`${API}/events`, (c) => {
    const page = pageOf(c);
    const once = c.req.header('x-studio-once');
    if (once) return new Response(`: once\n\n${page.missed(c.req.header('last-event-id') ?? '', once === 'hidden')}`, { headers: { 'Content-Type': 'text/event-stream' } });
    let close = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const encoder = new TextEncoder();
        const stop = page.listen((text) => { try { controller.enqueue(encoder.encode(text)); } catch { /* closed */ } }, c.req.header('last-event-id') ?? '');
        controller.enqueue(encoder.encode(': open\n\n'));
        // Without a word for long, some programs in between close it.
        const beat = setInterval(() => { try { controller.enqueue(encoder.encode(':\n\n')); } catch { /* closed */ } }, 20_000);
        const end = () => { close(); try { controller.close(); } catch { /* closed */ } };
        page.once('destroyed', end);
        close = () => { clearInterval(beat); page.removeListener('destroyed', end); stop(); };
      },
      cancel: () => close(),
    });
    if (c.req.raw.signal.aborted) close(); else c.req.raw.signal.addEventListener('abort', () => close(), { once: true });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  app.get(`${API}/projects/:id/files/*`, async (c) => {
    const { pathname } = new URL(c.req.url);
    if (c.req.param('id') === MOCK_FOLDER && providerMode.mode !== 'live') {
      const { status, headers, body } = await mockMedia(pathname.slice(`${API}/projects/${MOCK_FOLDER}/files/`.length), c.req.raw.headers);
      return new Response(body, { status, headers: { ...Object.fromEntries(['content-type', 'content-length', 'content-range', 'accept-ranges'].flatMap((name) => (headers.has(name) ? [[name, headers.get(name)!]] : []))), 'Content-Security-Policy': "default-src 'none'; sandbox" } });
    }
    return media.read(c.req.param('id'), pathname.slice(`${API}/projects/${c.req.param('id')}/files/`.length), c.req.raw.headers, c.req.method === 'HEAD');
  });
  app.get(`${API}/calls/:id`, async (c) => {
    const id = c.req.param('id');
    const call = calls.get(id);
    if (!call || call.page !== pageOf(c)) throw new Refused(404, 'There is no such answer.');
    if (!call.isDone) return Response.json({ callId: id }, { status: 202 });
    call.taken();
    // It is still coming: a page that goes away in the middle stops it.
    c.req.raw.signal.addEventListener('abort', call.end, { once: true });
    return call.answer;
  });
  app.delete(`${API}/calls/:id`, (c) => {
    const page = pageOf(c);
    for (const waiting of [stops, calls]) { const one = waiting.get(c.req.param('id')); if (one?.page === page) one.stop(); }
    return c.body(null, 204);
  });
  app.post(`${API}/folders/browse`, async (c) => {
    const { path, extensions } = (await payloadOf(c.req.raw, SMALL)) ?? {};
    return Response.json(await roots.browse(path, Array.isArray(extensions) ? extensions.filter((entry) => typeof entry === 'string') : []));
  });
  app.post(`${API}/folders/create`, async (c) => {
    const { path, name } = (await payloadOf(c.req.raw, SMALL)) ?? {};
    return Response.json(await roots.create(path, name));
  });
  app.post(`${API}/consent/answer`, async (c) => {
    const page = pageOf(c);
    const { questionId, ...answer } = (await payloadOf(c.req.raw, SMALL)) ?? {};
    await questions.answer(page, String(questionId), answer);
    return new Response(null, { status: 204 });
  });
  app.post(`${API}/providers/status`, () => Response.json(keys.status()));
  for (const [name, change] of [['setKey', ({ provider, key }: any) => keys.set(provider, key)], ['deleteKey', ({ provider }: any) => keys.remove(provider)]] as const) app.post(`${API}/providers/${name}`, async (c) => {
    const status = await change((await payloadOf(c.req.raw, SMALL)) ?? {});
    for (const page of pages.all()) page.tell('providers.onKeys', status);
    return Response.json(status);
  });
  const desktop = createDesktopSettings({ folders: desktopFolders(env), keys, around, dataFolder });
  app.post(`${API}/desktop/look`, async () => Response.json(await desktop.look()));
  app.post(`${API}/desktop/take`, async (c) => {
    const taken = await desktop.take((await payloadOf(c.req.raw, SMALL)) ?? {});
    for (const page of pages.all()) page.tell('providers.onKeys', keys.status());
    return Response.json(taken);
  });
  /** What the provider answers, also a refusal, is inside a 200: only what the server itself refuses is an error here. */
  app.post(`${API}/providers/request`, async (c) => {
    pageOf(c);
    let asked: RelayRequest;
    try { asked = JSON.parse(Buffer.from(c.req.header('x-studio-relay') ?? '', 'base64url').toString('utf8')); } catch { throw new Refused(400, 'This is not a request.'); }
    const body = await readBody(c.req.raw, MOST_FILES);
    const said = (told: object, stream: BodyInit | null = null) => new Response(stream, { headers: { 'Content-Type': 'application/octet-stream', 'X-Studio-Relay': Buffer.from(JSON.stringify(told)).toString('base64url') } });
    const page = pageOf(c);
    const stopping = new AbortController();
    const stop = () => stopping.abort();
    c.req.raw.signal.addEventListener('abort', stop, { once: true });
    if (c.req.raw.signal.aborted) stop();
    const callId = String(asked?.callId ?? randomBytes(16).toString('base64url'));
    if (!/^[\w-]{16,64}$/.test(callId) || stops.has(callId) || calls.has(callId)) throw new Refused(400, 'This is not a request.');
    return soonOrLater(page, () => {
      stops.set(callId, { page, stop });
      return relay(asked, body, page, stopping.signal).finally(() => stops.delete(callId)).then(
        ({ response, url }) => said({ status: response.status, statusText: response.statusText, headers: [...response.headers], url }, response.body),
        (error) => said(error instanceof Refused ? { refused: error.message } : { lost: messageOf(error) }),
      );
    }, { stop, isStopped: () => stopping.signal.aborted, callId, whenGone: () => said({ lost: 'The page was closed for the server before there was an answer.' }) }); // it was sent, so it may be paid
  });
  app.post(`${API}/:group/:method`, async (c) => {
    const id = `${c.req.param('group')}.${c.req.param('method')}`;
    if (!channelOf.has(id)) throw new Refused(404, 'There is no such operation.');
    pageOf(c);
    const payload = await payloadOf(c.req.raw, id.startsWith('paidJobs.') ? SMALL : MOST_JSON);
    const page = pageOf(c); // again: it can go while a long one is sent
    return soonOrLater(page, () => run(id, page, payload).then((value) => (id === 'project.readProjectFile' && value === null ? new Response(null, { status: 204 }) : answerOf(value)), (error) => errorAnswer(error instanceof Refused ? error.status : 400, messageOf(error))));
  });

  // Only the files of the build, by the names they have now.
  const files = new Map((await readdir(dist, { recursive: true, withFileTypes: true }).catch(() => [])).filter((entry) => entry.isFile())
    .map((entry) => { const path = join(entry.parentPath, entry.name); return [`/${path.slice(dist.length + 1).split(sep).join('/')}`, path]; }));
  app.get('*', async (c) => {
    const { pathname } = new URL(c.req.url);
    const name = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    const path = files.get(name);
    if (!path) throw new Refused(404, name === '/index.html' ? 'The page is not built: run "npm run build:web".' : 'There is nothing here.');
    const headers: Record<string, string> = { 'Content-Type': PAGE_TYPES[extname(path).slice(1)] ?? 'application/octet-stream', 'Content-Security-Policy': providerMode.mode === 'mock' ? PAGE_POLICY.replaceAll(' https:', '') : PAGE_POLICY, 'Cache-Control': name.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-cache' };
    if (name !== '/index.html') return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, { headers });
    const html = await readFile(path, 'utf8');
    return new Response(html.replace('<head>', `<head>\n    <meta name="studio-backend" content="${API}">`), { headers });
  });

  /** Agents come in by another door, with a token that opens nothing else, and never through a browser (studio-mcp-server.js). */
  const doors = ((options: object, forPage: RequestListener) => createServer(options, (request, answer) => {
    if (agents && /^\/(mcp|api\/(tools|health))(?=[/?]|$)/.test(request.url ?? '')) void studioMcp.handleRequest(request, answer); else forPage(request, answer);
  })) as typeof createServer;
  const server = await new Promise<ServerType>((resolve, reject) => {
    const made = serve({ fetch: app.fetch, port, hostname: listen, serverOptions: { maxHeaderSize: 256 * 1024 }, createServer: doors }, () => resolve(made));
    made.once('error', reject);
  });
  ownPort = (server.address() as AddressInfo).port;
  guards = createGuards(`127.0.0.1:${ownPort}`);
  mediaRoot = `${guards.origin}${API}/projects`;
  if (agents) { studioMcp.attach(ownPort); localAgents.useChatsFolder(join(dataFolder, 'agents')); agentWriter.useWritersFolder(join(dataFolder, 'writers')); }

  return {
    origin: guards.origin,
    startAddress: () => guards.startAddress(),
    /** What a service tells every page. */
    broadcast: (channel: string, payload: unknown) => { for (const page of pages.all()) page.send(channel, payload); },
    close: async () => {
      isClosing = true;
      pages.closeAll();
      await services.dispose();
      pages.closeAll(); // one that connected again meanwhile
      await new Promise<void>((resolve) => { server.close(() => resolve()); (server as { closeAllConnections?: () => void }).closeAllConnections?.(); });
    },
  };
};
