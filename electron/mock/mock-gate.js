/**
 * The mock mode in the desktop app (#124): while it is on, main answers every https request of the windows itself, so
 * there is no way around it for a page, a video element or a library. In the live mode nothing of this is installed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { ARGUMENT, MOCK_HOST, MOCK_KEY, liveRoutes, mayLeave, namesModelInside, readCeiling, saferOf } = require('./provider-mode');
const { PRICE_PAGES } = require('../price-pages');
const { makeMedia, readId } = require('./mock-media');
const { answerFor } = require('./mock-providers');

const pricePages = new Set(Object.values(PRICE_PAGES));
const FILE = 'provider-mode.json';
const HEADERS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*', 'cache-control': 'no-store' };
/** Enough for the takes of a few shots; the rest is made again. */
const KEPT_BYTES = 128 * 1024 * 1024;

/** No file is no choice. One that cannot be read may have said "mock", so it counts as that. */
const readChoice = (folder) => {
  let text;
  try { text = fs.readFileSync(path.join(folder, FILE), 'utf8'); } catch (error) { return error.code === 'ENOENT' ? undefined : 'mock'; }
  try { const { mode } = JSON.parse(text); return mode === 'live' ? 'live' : 'mock'; } catch { return 'mock'; }
};
const writeChoice = (folder, mode) => {
  const file = path.join(folder, FILE);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ mode }));
  fs.renameSync(`${file}.tmp`, file);
};

const createMediaStore = (ffmpeg) => {
  const kept = new Map();
  let size = 0;
  return async (job, index) => {
    const key = `${job.id}/${index}`;
    let making = kept.get(key);
    if (!making) {
      making = makeMedia(ffmpeg, job, index);
      kept.set(key, making);
      try { size += (await making).body.length; } catch (error) { kept.delete(key); throw error; }
      for (const [old, file] of kept) {
        if (size <= KEPT_BYTES || old === key) break;
        kept.delete(old);
        size -= (await file.catch(() => ({ body: '' }))).body.length;
      }
    }
    return making;
  };
};

/** The part of a file a player asks for. */
const fileResponse = ({ type, body }, range) => {
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? [];
  const headers = { ...HEADERS, 'content-type': type, 'accept-ranges': 'bytes' };
  if (from === undefined || Number(from) >= body.length) return new Response(body, { headers: { ...headers, 'content-length': String(body.length) } });
  const last = Math.min(body.length - 1, to ? Number(to) : Infinity);
  const part = body.subarray(Number(from), last + 1);
  return new Response(part, { status: 206, headers: { ...headers, 'content-length': String(part.length), 'content-range': `bytes ${from}-${last}/${body.length}` } });
};

const isHere = (address) => { try { const { hostname, protocol } = new URL(address); return /^(blob|data|file|devtools|chrome|about):$/.test(protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname); } catch { return false; } };

const problem = (status, message) => new Response(JSON.stringify({ error: { message }, detail: message, message }), { status, headers: { ...HEADERS, 'content-type': 'application/json' } });
/** Reading with the made-up key would only be refused there. */
const hasMockKey = ({ url, headers }) => url.includes(`key=${MOCK_KEY}`) || ['authorization', 'x-goog-api-key', 'x-api-key', 'xi-api-key'].some((name) => headers.get(name)?.endsWith(MOCK_KEY));
/** What Gemini says of a file it received; the others only look at the status. */
const UPLOADED = JSON.stringify({ file: { name: 'files/mock', uri: `https://${MOCK_HOST}/upload`, state: 'ACTIVE' } });

/** What a request gets in this mode. `goOut` sends it for real. */
const createResponder = ({ rules, ffmpeg, goOut, log = () => undefined }) => {
  const media = createMediaStore(ffmpeg);
  /** Where a provider said that a file should be sent. */
  const uploads = new Set();
  const send = async (request) => {
    if (rules.mode === 'live' || /^(GET|HEAD|OPTIONS)$/.test(request.method) || isHere(request.url)) return goOut(request);
    const body = Buffer.from(await request.arrayBuffer());
    // It would be paid, and the provider cannot read the file.
    if (body.includes(MOCK_HOST)) return problem(422, 'This work uses a mock file by its address, which a real provider cannot open. Nothing was sent.');
    // A redirect could lead the work to a route that is not in the list.
    const response = await goOut(new Request(request.url, { method: request.method, headers: request.headers, body, signal: request.signal, redirect: 'error' }));
    if (/\/storage\/upload\/initiate$/.test(new URL(request.url).pathname) && response.ok) {
      const { upload_url: to } = await response.clone().json().catch(() => ({}));
      if (typeof to === 'string' && uploads.size < 1000) try { uploads.add(new URL(to).href); } catch { /* not an address */ }
    }
    return response;
  };
  return async (request) => {
    const { url, method } = request;
    const inside = rules.mode === 'mixed' && method === 'POST' && namesModelInside(url) ? (await request.clone().json().catch(() => null))?.model : null;
    if (isHere(url) || (mayLeave(rules, url, method, typeof inside === 'string' ? inside.replace(/^models\//, '') : null) && !hasMockKey(request))) return send(request);
    if (method === 'PUT' && uploads.has(url)) return goOut(new Request(request, { redirect: 'error' }));
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    try {
      const { hostname, pathname } = new URL(url);
      if (hostname === MOCK_HOST) {
        const job = readId(pathname);
        const index = Number(/\/(\d)\.\w+$/.exec(pathname)?.[1] ?? 0);
        if (job && job.outcome === 'ok' && index < job.count) return fileResponse(await media(job, index), request.headers.get('range'));
        const isUpload = pathname === '/upload';
        return new Response(isUpload ? UPLOADED : 'Not a mock file.', { status: isUpload ? 200 : 404, headers: { ...HEADERS, 'content-type': isUpload ? 'application/json' : 'text/plain' } });
      }
      const answer = await answerFor({ url, method, body: request.body ? await request.text() : '' }, { media });
      if (answer?.lost) return Response.error();
      if (answer) return new Response(answer.status === 204 ? null : answer.body, { status: answer.status, headers: { ...HEADERS, 'content-type': answer.type, ...answer.headers } });
      if (!pricePages.has(url)) log(`${method} ${hostname}${pathname}`); // read on every start: without them the prices written in the app count
      return problem(501, `Mock mode does not know this request to ${hostname}. Nothing was sent.`);
    } catch (error) {
      return problem(500, `Mock mode could not answer: ${error.message}`);
    }
  };
};

/** Read once at the start: a mode that changed under work in progress would lose track of what was real. */
const createProviderMode = ({ env = process.env, folder, ffmpeg, warn = console.warn }) => {
  const ceiling = readCeiling(env);
  ceiling.problems.forEach((problem) => warn(`[provider mode] ${problem}`));
  const rules = saferOf(ceiling, readChoice(folder));
  const isLive = rules.mode === 'live';
  const log = (what) => warn(`[mock mode] no answer for ${what}`);
  return {
    mode: rules.mode,
    argument: `${ARGUMENT}${[rules.mode, ...liveRoutes(rules)].join(',')}`,
    /** For every session: windows of web pages have their own. */
    install: (session) => {
      if (isLive) return;
      session.protocol.handle('https', createResponder({ rules, ffmpeg, log, goOut: (request) => session.fetch(request, { bypassCustomProtocolHandlers: true }) }));
    },
    /** http, ws and wss are not answered: they stay on this computer. */
    allowsAddress: (address) => isLive || /^https:/i.test(address) || isHere(address),
    /** What main asks for itself gets the same answers. */
    guardFetch: (target = globalThis) => {
      if (isLive) return;
      const real = target.fetch;
      const respond = createResponder({ rules, ffmpeg, log, goOut: (request) => real(request) });
      target.fetch = async (input, init) => {
        const request = new Request(input, init);
        if (isHere(request.url)) return real(request);
        if (!/^https:/i.test(request.url)) throw new TypeError('Mock mode: only https is answered. Nothing was sent.');
        const response = await respond(request);
        if (response.type === 'error') throw new TypeError('fetch failed');
        return response;
      };
    },
    /** For what main sends for a page: `goOut` is used only for what may leave. */
    through: (goOut) => (isLive ? goOut : createResponder({ rules, ffmpeg, log, goOut })),
    /** For what does not pass through Chromium or fetch. */
    staysHere: (address) => isLive || isHere(address),
    /** Programs that reach their own services on the user's account. */
    refuse: (what) => { if (!isLive) throw new Error(`${what} is off in the ${rules.mode} mode. Nothing was sent.`); },
    register: (ipcMain) => {
      ipcMain.handle('providerMode:get', () => ({ mode: rules.mode, ceiling: ceiling.mode, chosen: saferOf(ceiling, readChoice(folder)).mode }));
      ipcMain.handle('providerMode:choose', (_event, mode) => {
        if (!['mock', 'live'].includes(mode)) throw new Error('Not a mode.');
        writeChoice(folder, mode);
        return { mode: rules.mode, ceiling: ceiling.mode, chosen: saferOf(ceiling, mode).mode };
      });
    },
  };
};
module.exports = { createProviderMode, createResponder };
