import { NO_ANSWER, NOTHING_SENT } from '../utils/providerMode.ts';

/**
 * What the page asks of other computers, through the local server (#119): it has the keys, no provider refuses it for its
 * origin, and no size of a proxy limits it. The services keep calling `fetch`, and so do the libraries they use.
 */
export type RelayAnswer = { status: number; statusText: string; headers: Array<[string, string]>; url: string } | { refused: string } | { lost: string };
/** Sends one request to the server. An `Error` of it with `isRefusal` says that the request went no further. `signal` stops it there too. */
export type AskRelay = (about: object, body?: Blob, signal?: AbortSignal) => Promise<{ answer: RelayAnswer; body: ReadableStream<Uint8Array> | null }>;

const SMALLEST = 64 * 1024;
const MOST_KEPT = 96 * 1024 * 1024;
const KEPT_MS = 10 * 60_000;
const NO_BODY = new Set([204, 205, 304]);
/** The files of the project that the page read to send them, by their base64. */
const filesRead = new Map<string, { address: string; until: number; digest?: Promise<string> }>();
const digestOf = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** `address`: where the server gives the file. A request with this text is sent without it, and the server reads the file. */
export const noteFileRead = (base64: string, address: string, now = Date.now()) => {
  if (base64.length < SMALLEST) return;
  filesRead.delete(base64);
  filesRead.set(base64, { address, until: now + KEPT_MS });
  let size = [...filesRead.keys()].reduce((total, text) => total + text.length, 0);
  for (const [text, { until }] of filesRead) if (until < now || size > MOST_KEPT) { filesRead.delete(text); size -= text.length; }
};
/** The body with a marker in the place of each of those files. `digest`: of its base64, because the file may be another one by then. */
export const withoutFiles = async (body: string) => {
  const files: Array<{ marker: string; address: string; digest: string }> = [];
  let text = body;
  for (const [base64, file] of [...filesRead]) {
    if (base64.length > text.length || !text.includes(base64)) continue;
    const marker = `studio-file-${crypto.randomUUID()}`;
    text = text.replaceAll(base64, marker);
    files.push({ marker, address: file.address, digest: await (file.digest ??= digestOf(base64)) });
  }
  return { text, files };
};

/** Tells the server which record of paid work (#118) a request is of. It goes no further than the server. */
const PAID_JOB_HEADER = 'X-Studio-Paid-Job';
let hasServer = false;
export const sendThroughServer = (isOn: boolean) => { hasServer = isOn; };
/** For the one request of paid work that is paid: the server sends it once (#127). The desktop app has no server, and a provider would refuse the header. */
export const paidJobHeaders = (jobId: string): Record<string, string> => (hasServer ? { [PAID_JOB_HEADER]: jobId } : {});

const aborted = (signal: AbortSignal) => signal.reason ?? new DOMException('The request was stopped.', 'AbortError');
/** Nothing went out, so it is no lost answer (paidSubmit.ts). */
const stoppedBefore = (signal: AbortSignal) => { const { name, message } = aborted(signal) as Error; return new DOMException(`${message || 'The request was stopped.'} ${NOTHING_SENT}`, name || 'AbortError'); };

export const relayedFetch = (ask: AskRelay, ownOrigin: string, own: typeof fetch): typeof fetch => async (input, init) => {
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const url = URL.canParse(address, ownOrigin) ? new URL(address, ownOrigin) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.origin === ownOrigin) return own(input, init);
  const request = new Request(input, init);
  const { signal } = request;
  if (signal.aborted) throw stoppedBefore(signal);
  const { text, files } = typeof init?.body === 'string' ? await withoutFiles(init.body) : { text: null, files: [] };
  const body = text !== null ? new Blob([text]) : request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.blob();
  if (signal.aborted) throw stoppedBefore(signal); // while the body was read
  const { [PAID_JOB_HEADER.toLowerCase()]: jobId, ...headers } = Object.fromEntries(request.headers);
  const about = { url: url.href, method: request.method, headers, ...(jobId ? { jobId } : {}), redirect: request.redirect, ...(files.length ? { files } : {}) };
  const asking = ask(about, body, signal).catch((error) => {
    // Without an answer it may have arrived. A TypeError, as `fetch` gives when the connection fails.
    if (!(error as { isRefusal?: boolean }).isRefusal) throw new TypeError(`${(error as Error).message} ${NO_ANSWER}`);
    return { answer: { refused: (error as Error).message }, body: null };
  });
  const { answer, body: stream } = await new Promise<Awaited<ReturnType<AskRelay>>>((resolve, reject) => {
    const stop = () => { reject(aborted(signal)); void asking.then(({ body: unread }) => unread?.cancel(), () => undefined); };
    signal.addEventListener('abort', stop, { once: true });
    asking.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
  // Like the refusal of a provider, it has a status: this was not sent, so it is not paid (paidSubmit.ts).
  if ('refused' in answer) throw Object.assign(new Error(`${answer.refused} ${NOTHING_SENT}`), { status: 403 });
  if ('lost' in answer) throw new TypeError(`${url.hostname}: ${answer.lost.replaceAll(NOTHING_SENT, '')} ${NO_ANSWER}`);
  const isEmpty = NO_BODY.has(answer.status) || request.method === 'HEAD';
  if (isEmpty) void stream?.cancel();
  // The caller may stop while it reads.
  const given = isEmpty || !stream ? null : stream.pipeThrough(new TransformStream(), { signal });
  return Object.defineProperty(new Response(given, { status: answer.status, statusText: answer.statusText, headers: answer.headers }), 'url', { value: answer.url });
};
