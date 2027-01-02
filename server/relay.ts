/**
 * The requests of the page to the providers and to local AI programs (#119). The page writes them as it would send them,
 * with `KEPT_KEY` where a key goes. Here it is decided whether they may leave, the key is put in for the host it belongs
 * to, the files of the project are read from the disk, and the answer goes back without the key.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { wasRefused } from './services/paid-jobs.js';
import { MOCK_HOST } from './services/mock/provider-mode.js';
import { asksForKey, KEPT_KEY, type KeyOwner } from '../src/backend/providerKeys.ts';
import { isPublicHttpsUrl } from '../src/utils/publicUrl.ts';
import { Refused } from './guards.ts';
import type { Keys } from './keys.ts';
import type { Page } from './pages.ts';
import { createOutside, sendLocal, type SendOnce } from './outside.ts';

type Rule = { host: RegExp; changes: Array<[method: RegExp, path: RegExp]> };
const POST = /^POST$/;
/** Where each key may go, and what may be asked there besides reading. */
export const PROVIDER_RULES: Record<KeyOwner, Rule> = {
  gemini: { host: /^generativelanguage\.googleapis\.com$/, changes: [[POST, /^\/v1(beta|alpha)?\/models\/[\w.-]+:(generateContent|streamGenerateContent|predict|predictLongRunning|embedContent|batchEmbedContents|countTokens)$/], [POST, /^\/v1(beta|alpha)?\/interactions$/], [POST, /^\/upload\/v1beta\/files$/]] },
  fal: { host: /^queue\.fal\.run$/, changes: [[POST, /^\/[\w.-]+(\/[\w.-]+)+$/], [/^PUT$/, /^\/[\w.-]+(\/[\w.-]+)+\/requests\/[\w-]+\/cancel$/]] },
  replicate: { host: /^api\.replicate\.com$/, changes: [[POST, /^\/v1\/predictions(\/\w+\/cancel)?$/], [POST, /^\/v1\/models(\/[\w.-]+\/[\w.-]+\/(predictions|versions\/\w+\/trainings))?$/]] },
  runway: { host: /^api\.(dev\.)?runwayml\.com$/, changes: [[POST, /^\/v1\/[\w/-]+$/], [/^(PATCH|DELETE)$/, /^\/v1\/(voices|tasks)\/[\w-]+$/]] },
  elevenlabs: { host: /^api\.elevenlabs\.io$/, changes: [[POST, /^\/v1\/(text-to-speech|text-to-voice|voices)(\/[\w-]+)*$/], [/^DELETE$/, /^\/v1\/voices\/[\w-]+$/]] },
  huggingface: { host: /^huggingface\.co$/, changes: [] }, // only its downloads: localModels.download
  xai: { host: /^api\.x\.ai$/, changes: [[POST, /^\/v1\/(images|videos)\/\w+$/]] },
  byteplus: { host: /^ark\.ap-southeast\.bytepluses\.com$/, changes: [[POST, /^\/api\/v3\/(images\/generations|contents\/generations\/tasks)$/]] },
  higgsfield: { host: /^api\.higgsfield\.ai$/, changes: [[POST, /^\/[\w.-]+(\/[\w.-]+)*$/]] },
  machgen: { host: /^api\.machgen\.ai$/, changes: [[POST, /^\/api\/v0\/(upload|generate)$/]] },
  ltx: { host: /^api\.ltx\.video$/, changes: [[POST, /^\/v2\/[\w-]+$/]] },
  sandai: { host: /^api\.sand\.ai$/, changes: [[POST, /^\/(v1\/assets|compatible\/ark\/api\/v3\/contents\/generations\/tasks)$/]] },
  wavespeed: { host: /^api\.wavespeed\.ai$/, changes: [[POST, /^\/api\/v3\/[\w./-]+$/]] },
  brave: { host: /^api\.search\.brave\.com$/, changes: [] },
  unsplash: { host: /^api\.unsplash\.com$/, changes: [] },
};
const ownerOf = (url: URL) => (Object.keys(PROVIDER_RULES) as KeyOwner[]).find((owner) => PROVIDER_RULES[owner].host.test(url.hostname));

/** The rest is of the connection, or tells the page nothing: a cookie of a provider does not reach the browser. */
const GIVEN_BACK = /^(content-type|content-length|content-range|accept-ranges|last-modified|etag|date|retry-after|location|x-goog-upload-[\w-]+|x-request-id|x-fal-[\w-]+|x-ratelimit-[\w-]+|ratelimit[\w-]*|x-total(-count)?)$/;
const givenBack = (headers: Headers, hide = (text: string) => text) => {
  const back = new Headers();
  headers.forEach((value, name) => { if (GIVEN_BACK.test(name)) back.set(name, hide(value)); });
  return back;
};
const NOT_SENT = /^(host|cookie|origin|referer|connection|content-length|transfer-encoding|accept-encoding|proxy-.*|sec-.*|x-studio-.*)$/;
/** The media in the answers of the mock mode, and not the address for uploads. */
const MOCK_MEDIA = new RegExp(`https://${MOCK_HOST.replace('.', '\\.')}/(?!upload\\b)`, 'g');
/** In the place of the id of a project. */
export const MOCK_FOLDER = 'mock-media';
const MOST_FILLED = 1024 * 1024 * 1024;
const MOST_UPLOADS = 1000;
const MOST_NAMED = 200;
const MOST_TEXT = 32 * 1024 * 1024;

export type RelayRequest = {
  /** Of the page, to stop it with. */
  callId?: string;
  /** The record of the paid work that this request starts. */
  jobId?: string;
  url: string; method: string; headers: Record<string, string>; redirect?: string;
  /** Files of open projects: `marker` is in the body once or more, where the base64 of the file goes. */
  files?: Array<{ marker: string; address: string; digest: string }>;
};

/** Hides `secret` in a text that comes by parts; what may be the start of one waits for the next part. */
export const hideIn = (secret: string, instead: string) => {
  const wanted = Buffer.from(secret);
  let held = Buffer.alloc(0);
  return new TransformStream<Uint8Array, Uint8Array>({
    transform: (part, output) => {
      let text = held.length ? Buffer.concat([held, part]) : Buffer.from(part.buffer, part.byteOffset, part.length);
      for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted)) {
        output.enqueue(Buffer.concat([text.subarray(0, at), Buffer.from(instead)]));
        text = text.subarray(at + wanted.length);
      }
      let waits = Math.min(wanted.length - 1, text.length);
      while (waits && !text.subarray(text.length - waits).equals(wanted.subarray(0, waits))) waits -= 1;
      if (text.length > waits) output.enqueue(text.subarray(0, text.length - waits));
      held = Buffer.from(text.subarray(text.length - waits));
    },
    flush: (output) => { if (held.length) output.enqueue(held); },
  });
};

/** How an answer may repeat a key: as it is, in an address or in JSON; the secret half of one of two parts, also alone. */
const formsOf = (key = '') => [...new Set([key, key.slice(key.indexOf(':') + 1)].flatMap((text) => (text.length < 8 ? [] : [text, encodeURIComponent(text), text.replaceAll('/', '\\/')])))];

/** A value of the JSON that is an address of this server. One inside a longer text, as in a talk about the project, is only words. */
const namesOwnFile = (body: Buffer, mediaRoot: string) => {
  const wanted = `"${mediaRoot}/`;
  for (let at = body.indexOf(wanted); at >= 0; at = body.indexOf(wanted, at + 1)) if (body[at - 1] !== 0x5c) return true;
  return false;
};

/** The body with the files in the place of their markers. */
const fill = async (body: Buffer, files: NonNullable<RelayRequest['files']>, readFile: (address: string) => Promise<Buffer>) => {
  const parts: Buffer[] = [];
  let size = 0;
  const add = (part: Buffer) => { size += part.length; if (size > MOST_FILLED) throw new Refused(413, 'The files of this request are too large together.'); parts.push(part); };
  if (!Array.isArray(files) || files.length > MOST_NAMED || new Set(files.map((file) => file?.marker)).size < files.length) throw new Refused(400, 'The files of the request are not well named, or are too many.');
  const found = files.flatMap((file) => {
    if (!/^studio-file-[\w-]{36}$/.test(file?.marker)) throw new Refused(400, 'A file of the request has no name.');
    const at: Array<{ at: number; file: typeof file }> = [];
    for (let index = body.indexOf(file.marker); index >= 0; index = body.indexOf(file.marker, index + 1)) at.push({ at: index, file });
    if (!at.length) throw new Refused(400, 'A file of the request has no place in it.');
    return at;
  }).sort((one, other) => one.at - other.at);
  const texts = new Map<string, Buffer>();
  let from = 0;
  for (const { at, file } of found) {
    let text = texts.get(file.marker);
    if (!text) {
      text = Buffer.from((await readFile(file.address)).toString('base64'));
      // The page showed, measured and priced the one it read.
      if (createHash('sha256').update(text).digest('hex') !== file.digest) throw new Refused(409, 'A file of the project changed while the request was made. Try again.');
      texts.set(file.marker, text);
    }
    add(body.subarray(from, at));
    add(text);
    from = at + file.marker.length;
  }
  add(body.subarray(from));
  return Buffer.concat(parts);
};

/** An answer that is read here before it goes back. */
const textOf = async (stream: ReadableStream<Uint8Array> | null) => {
  const parts: Uint8Array[] = [];
  let size = 0;
  if (stream) for await (const part of stream as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > MOST_TEXT) throw new Error('The answer is too large.'); parts.push(part); }
  return Buffer.concat(parts).toString();
};

/** What goes wrong before anything leaves is a refusal. */
const unsent = <T>(work: Promise<T>) => work.catch((error) => { throw error instanceof Refused ? error : new Refused(400, error instanceof Error ? error.message : String(error)); });

type Options = {
  keys: Keys;
  /** What the mode of the app says of a request (mock-gate.js); it calls what it is given to send it. */
  inMode: (goOut: (request: Request) => Promise<Response>) => (request: Request) => Promise<Response>;
  /** A file of an open project, by the address it is played from. */
  readFile: (address: string) => Promise<Buffer>;
  /** Throws for an address of this computer or its network that may not be used. */
  assertLocal: (url: string, page: Page) => Promise<void>;
  /** Where the page plays files from, as in "http://127.0.0.1:4310/api/v1/projects". */
  mediaRoot: () => string;
  sendOnce?: SendOnce;
  /** Nothing more is sent then: nobody would get the answer, which may be paid. */
  isClosing?: () => boolean;
  /** The record of paid work (paid-jobs.js). */
  paidJobs: { leave: (jobId: string) => Promise<boolean>; refused: (jobId: string) => Promise<unknown>; lose: (jobId: string) => Promise<unknown> };
};

export const createRelay = ({ keys, inMode, readFile, assertLocal, mediaRoot, sendOnce, isClosing = () => false, paidJobs }: Options) => {
  /** Where a provider said that a file should be sent: storage of others, by a signed address. */
  /** The addresses that a provider gave for a file, and how it is sent there. */
  const uploads = new Map<string, 'PUT' | 'POST'>();
  /** The request that is being sent. Its key may be changed before the answer comes, which must not show the old one. `hasLeft`: no mode answered in the place of the provider. */
  const sending = new AsyncLocalStorage<{ key?: string; hasLeft: boolean }>();
  const outside = inMode(createOutside((url, headers) => {
    if (isClosing()) throw new Refused(503, 'The server is stopping.');
    const now = sending.getStore();
    if (now) now.hasLeft = true;
    const owner = ownerOf(url);
    if (!asksForKey(url.href) && !Object.values(headers).some(asksForKey)) return { url, headers };
    const key = now?.key;
    if (!key) throw new Refused(400, owner ? `The ${owner} API key is missing. Add it in Settings.` : 'This address gets no API key.');
    return {
      url: new URL(url.href.replaceAll(KEPT_KEY, encodeURIComponent(key)).replaceAll(encodeURIComponent(KEPT_KEY), encodeURIComponent(key))),
      headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, value.replaceAll(KEPT_KEY, key)])),
    };
  }, sendOnce));

  /** Reads the addresses for files in an answer, as they come in the ones of the providers. */
  const noteUploads = (value: unknown, method: 'PUT' | 'POST', depth = 0): void => {
    if (typeof value === 'string') { if (value.length < 8000 && isPublicHttpsUrl(value)) { uploads.set(new URL(value).href, method); if (uploads.size > MOST_UPLOADS) uploads.delete(uploads.keys().next().value!); } }
    else if (value && typeof value === 'object' && depth < 4) for (const entry of Object.values(value).slice(0, 20)) noteUploads(entry, method, depth + 1);
  };
  const givesUploads = (owner: KeyOwner | undefined, { pathname }: URL) => (owner === 'higgsfield' && pathname === '/files/generate-upload-url') || (owner === 'wavespeed' && pathname === '/api/v3/media/uploads') || (owner === 'runway' && pathname === '/v1/uploads');

  /** The media of the mock mode has the address of no computer: the page plays it from here. */
  const mockMedia = (path: string, headers: Headers) => outside(new Request(`https://${MOCK_HOST}/${path}`, { headers: headers.get('range') ? { range: headers.get('range')! } : {} }));

  /**
   * Paid work leaves once (#127): the record says so before it does, so a second request with its id, from another tab or
   * after a restart, goes nowhere. Without an answer it is `unknown` here already, whatever happens to the page.
   */
  const sendPaid = async (jobId: string, send: () => Promise<Response>): Promise<Response> => {
    const note = (work: Promise<unknown>) => work.catch((error) => console.warn('[paid jobs] not recorded', error));
    // Not a refusal: the page would take it for one of the provider, and the first request may be paid.
    if (!await unsent(paidJobs.leave(jobId))) throw new Error('This paid request was sent before, so it was not sent again.');
    let answer: Response;
    try {
      answer = await send();
      if (answer.type === 'error') throw new Error('The connection was lost.');
    } catch (error) {
      await note(error instanceof Refused ? paidJobs.refused(jobId) : paidJobs.lose(jobId));
      throw error;
    }
    if (wasRefused(answer)) await note(paidJobs.refused(jobId));
    return answer;
  };

  const relay = async (asked: RelayRequest, sent: Buffer, page: Page, signal?: AbortSignal): Promise<{ response: Response; url: string }> => {
    if (!asked || typeof asked.url !== 'string' || !/^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(asked.method) || !URL.canParse(asked.url)) throw new Refused(400, 'This is not a request.');
    const url = new URL(asked.url);
    url.hash = '';
    const isReading = asked.method === 'GET' || asked.method === 'HEAD';
    const headers = Object.fromEntries(Object.entries(asked.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]).filter(([name]) => !NOT_SENT.test(name)));
    const body = asked.files?.length ? await unsent(fill(sent, asked.files, readFile)) : sent;

    // The files of the mock mode, which answers for them; in the live mode it is an address like any other that leads nowhere.
    const isMock = url.hostname === MOCK_HOST && url.protocol === 'https:';
    if (!isMock && !isPublicHttpsUrl(url.href)) {
      await unsent(assertLocal(url.href, page));
      const response = await sendLocal({ url, method: asked.method, headers, body: body.length ? body : undefined, signal });
      return { response: new Response(response.body, { status: response.status, statusText: response.statusText, headers: givenBack(response.headers) }), url: url.href };
    }
    const owner = ownerOf(url);
    // Written in another way, a path could be one thing here and another there.
    const isPlain = !/%2f|%5c|%25|%2e/i.test(url.pathname);
    if (!isReading && !isMock && !(!owner && uploads.get(url.href) === asked.method) && !(owner && isPlain && PROVIDER_RULES[owner].changes.some(([method, path]) => method.test(asked.method) && path.test(url.pathname)))) throw new Refused(403, `The app does not send this to ${url.hostname}.`);

    // It would be paid, and the provider cannot open it.
    if (!isReading && namesOwnFile(body, mediaRoot())) throw new Refused(422, 'This work names a file by its address in this app, which a provider cannot open.');
    const key = owner && keys.get(owner);
    const now = { key, hasLeft: false };
    const secrets = formsOf(key);
    const hide = (text: string) => secrets.reduce((hidden, secret) => hidden.replaceAll(secret, KEPT_KEY), text);
    const isPaid = !isReading && asked.jobId !== undefined;
    // A provider that knows this header does not start the same work twice.
    if (isPaid) headers['idempotency-key'] = String(asked.jobId);
    const send = () => sending.run(now, () => outside(new Request(url, { method: asked.method, headers, signal, redirect: asked.redirect === 'error' ? 'error' : 'follow', ...(isReading ? {} : { body: body as Uint8Array<ArrayBuffer> }) })));
    const answer = await (isPaid ? sendPaid(String(asked.jobId), send) : send()).catch((error) => { throw error instanceof Refused ? error : new Error(hide(error instanceof Error ? error.message : String(error))); });
    if (answer.type === 'error') throw new Error('The connection was lost.');
    const back = givenBack(answer.headers, hide);
    let { body: stream } = answer;
    if (stream && key && !/^(image\/(?!svg)|video\/|audio\/)/i.test(answer.headers.get('content-type') ?? '')) {
      back.delete('content-length');
      for (const secret of secrets) stream = stream!.pipeThrough(hideIn(secret, KEPT_KEY) as TransformStream);
    }
    if (stream && !now.hasLeft && /json/.test(answer.headers.get('content-type') ?? '')) { back.delete('content-length'); stream = new Response((await textOf(stream)).replaceAll(MOCK_MEDIA, `${mediaRoot()}/${MOCK_FOLDER}/files/`)).body; }
    if (answer.ok && !isReading && givesUploads(owner, url)) {
      const text = await textOf(stream);
      try { const given = JSON.parse(text); if (owner === 'runway') { if (typeof given?.uploadUrl === 'string') noteUploads(given.uploadUrl, 'POST'); } else noteUploads(given, 'PUT'); } catch { /* the page says that it cannot read it */ }
      stream = new Response(text).body;
    }
    return { response: new Response(stream, { status: answer.status, statusText: hide(answer.statusText), headers: back }), url: hide(answer.url || url.href) };
  };
  return { relay, mockMedia };
};
