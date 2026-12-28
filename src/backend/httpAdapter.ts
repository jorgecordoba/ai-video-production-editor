/**
 * The backend of the page that the local server gives (server/, #116). One POST per operation and one stream with all the
 * events. An answer that takes long comes later: the server gives its number, tells when it is there, and it is fetched.
 */
import type { StudioBackendClient } from './client.ts';
import { HTTP_EVENTS, HTTP_OPERATIONS } from './httpOperations.ts';
import { installKeptKeys, moveKeysToServer } from './pageKeys.ts';
import type { KeyState } from './providerKeys.ts';
import { relayedFetch, sendThroughServer, type AskRelay, type RelayAnswer } from './providerTransport.ts';
import { MOCK_HOST } from '../utils/providerMode.ts';
import { filePathToUrl, serveFolder } from '../utils/fileUrl.ts';

type Listener = (value: any) => void;
export type HttpConnection = { client: StudioBackendClient; keys: KeyState; ask: AskRelay; close: () => void };
const isBytes = (value: unknown): value is Uint8Array | ArrayBuffer => value instanceof Uint8Array || value instanceof ArrayBuffer;
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** The bytes as parts of their own: `data`, and `asset-n` for the files of a save. */
const formOf = (payload: any) => {
  const form = new FormData();
  const { data, assets, ...rest } = payload;
  const parts: Array<[string, Uint8Array | ArrayBuffer]> = [];
  if (isBytes(data)) parts.push(['data', data]);
  form.set('request', JSON.stringify({
    ...rest,
    ...(assets ? { assets: assets.map(({ data: content, ...asset }: any, index: number) => {
      if (!isBytes(content)) return { ...asset, data: content };
      parts.push([`asset-${index}`, content]);
      return asset;
    }) } : {}),
  }));
  for (const [name, bytes] of parts) form.set(name, new Blob([bytes as BlobPart]));
  return form;
};
const hasBytes = (payload: any) => isBytes(payload?.data) || (Array.isArray(payload?.assets) && payload.assets.some((asset: any) => isBytes(asset?.data)));

/** `base` is the address of the API, as in "http://127.0.0.1:4310/api/v1", and `key` the page's half of the session. `request` is replaced only in tests. */
export const connectHttpBackend = async (base: string, key: string, request: typeof fetch = (input, init) => fetch(input, init)): Promise<HttpConnection> => {
  const own = { 'X-Studio-Page': crypto.randomUUID(), 'X-Studio-Key': key };
  const listeners = new Map<string, Set<Listener>>();
  const waiting = new Map<string, () => void>();
  const ready = new Set<string>(); // told before anybody waited for them
  const closing = new AbortController();
  let isEnded = false;
  const emit = (event: string, value: unknown) => {
    for (const listener of [...(listeners.get(event) ?? [])]) try { listener(value); } catch (error) { console.error(error); }
  };
  const end = () => { if (!isEnded) { isEnded = true; emit('session.onEnd', undefined); } };

  const send = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const response = await request(`${base}${path}`, { ...init, headers: { ...init.headers, 'X-Studio-Request': '1', ...own } })
      .catch(() => { throw new Error('The app\'s server does not answer. Check that it is running, and try again.'); });
    if (response.ok) return response;
    if (response.status === 401) end();
    const answer = await response.json().catch(() => null);
    throw Object.assign(new Error(answer?.error?.message ?? 'The app\'s server gave no reason for refusing this.'), { isRefusal: response.status < 500 && response.status !== 408 }); // otherwise it may have gone on
  };
  const postJson = (path: string, payload?: unknown) => send(path, { method: 'POST', ...(payload === undefined ? {} : hasBytes(payload) ? { body: formOf(payload) } : { body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } }) });

  /** An answer that was not ready: fetched when the server says so, and asked about now and then in case that was missed. */
  const later = async (callId: string, signal?: AbortSignal): Promise<Response> => {
    for (;;) {
      if (!closing.signal.aborted && !ready.delete(callId)) await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 15_000);
        waiting.set(callId, () => { clearTimeout(timer); resolve(); });
        signal?.addEventListener('abort', () => waiting.get(callId)?.(), { once: true });
        if (signal?.aborted) waiting.get(callId)!();
      });
      waiting.delete(callId);
      if (closing.signal.aborted) throw new Error('The connection was closed.');
      if (signal?.aborted) throw new Error('The request was stopped.');
      const response = await send(`/calls/${callId}`);
      if (response.status !== 202) return response;
    }
  };
  const call = async (id: string, payload?: unknown) => {
    let response = await postJson(`/${id.replace('.', '/')}`, payload);
    if (response.status === 202) response = await later((await response.json()).callId);
    if (response.status === 204) return id === 'project.readProjectFile' ? null : undefined;
    if (/^application\/json\b/.test(response.headers.get('content-type') ?? '')) return response.json();
    return new Uint8Array(await response.arrayBuffer());
  };

  /** One request for a provider (providerTransport.ts). */
  const ask: AskRelay = async (about, body, signal) => {
    // The server knows it by this from the start: it can be stopped whatever of its answer has come.
    const callId = crypto.randomUUID();
    const stop = () => { void send(`/calls/${callId}`, { method: 'DELETE' }).catch(() => undefined); };
    signal?.addEventListener('abort', stop, { once: true });
    try { return await relayed({ ...about, callId }, body, signal); } finally { signal?.removeEventListener('abort', stop); }
  };
  const relayed: AskRelay = async (about, body, signal) => {
    const told = btoa(Array.from(new TextEncoder().encode(JSON.stringify(about)), (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    let response = await send('/providers/request', { method: 'POST', signal, body: body ?? null, headers: { 'X-Studio-Relay': told, 'Content-Type': 'application/octet-stream' } });
    // Once it has a number it was sent: whatever fails now is no refusal.
    if (response.status === 202) response = await later((await response.json()).callId, signal).catch((error) => { throw new Error(error.message); });
    const answer = Uint8Array.from(atob((response.headers.get('x-studio-relay') ?? '').replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0));
    return { answer: JSON.parse(new TextDecoder().decode(answer)) as RelayAnswer, body: response.body };
  };

  const listen = async () => {
    let lastId = '';
    for (let failures = 0; !closing.signal.aborted && !isEnded;) {
      try {
        const response = await request(`${base}/events`, { headers: { ...own, ...(lastId ? { 'Last-Event-ID': lastId } : {}) }, signal: closing.signal, cache: 'no-store' });
        if (response.status === 401) return end();
        if (!response.ok || !response.body) throw new Error('No events.');
        for (const wake of [...waiting.values()]) wake(); // some may have ended while there was no stream
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let text = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          failures = 0;
          const blocks = (text + value).split('\n\n');
          text = blocks.pop()!;
          for (const block of blocks) {
            const fields = Object.fromEntries(block.split('\n').map((line) => { const at = line.indexOf(': '); return at > 0 ? [line.slice(0, at), line.slice(at + 2)] : ['', '']; }));
            if (!fields.event) continue;
            lastId = fields.id;
            const value = JSON.parse(fields.data);
            if (fields.event === 'calls.onDone') { const wake = waiting.get(value.callId); if (wake) wake(); else ready.add(value.callId); } else emit(fields.event, value);
          }
        }
      } catch { /* opened again below */ }
      failures += 1;
      if (!closing.signal.aborted) await wait(Math.min(5000, 250 * failures));
    }
  };

  const start = await (await postJson('/session')).json() as { mode: any; live: string[]; agents: boolean; hostFolder?: StudioBackendClient['hostFolder']; keys: KeyState; folders: Array<{ folderPath: string; projectId: string }> };
  const mediaRoot = `${base}/projects`;
  // The app's own folders: voice samples and the copies it plays.
  for (const { folderPath, projectId } of start.folders) serveFolder(filePathToUrl(folderPath), mediaRoot, projectId);
  // The mock mode's own media (server/relay.ts): it is saved and compared by the address that its provider gave.
  if (start.mode !== 'live') serveFolder(`https://${MOCK_HOST}`, mediaRoot, 'mock-media');
  void listen();

  const client: any = { kind: 'http', mediaRoot, session: {}, ...(start.hostFolder ? { hostFolder: start.hostFolder } : {}) };
  for (const id of HTTP_OPERATIONS) {
    const [group, method] = id.split('.');
    (client[group] ??= {})[method] = (payload?: unknown) => call(id, payload);
  }
  for (const id of [...HTTP_EVENTS, 'session.onEnd']) {
    const [group, method] = id.split('.');
    client[group][method] = (listener: Listener) => {
      if (!listeners.has(id)) listeners.set(id, new Set());
      const own: Listener = (value) => listener(value);
      listeners.get(id)!.add(own);
      if (id === 'session.onEnd' && isEnded) queueMicrotask(() => own(undefined)); // it ended before anybody listened
      return () => { listeners.get(id)!.delete(own); };
    };
  }
  Object.assign(client.providerMode, { mode: start.mode, live: start.live });
  const { clearPull } = client.project;
  client.project.clearPull = async (payload: unknown) => (await clearPull(payload)) ?? Infinity; // JSON has no Infinity
  // Not offered here, like a group that a backend does not have.
  if (!start.agents) { delete client.localAgents; delete client.studioConnect; }
  const { reply } = client.studioTools;
  client.studioTools.reply = (payload: unknown) => { void reply(payload).catch((error: Error) => console.error('An answer for an agent was lost:', error.message)); };
  return { client, keys: start.keys, ask, close: () => { closing.abort(); for (const wake of [...waiting.values()]) wake(); } };
};

const KEY = 'studio-server-key';
let connected: StudioBackendClient | null = null;
/** Null until `startHttpBackend` ends, and in any page that the server did not give. */
export const httpBackend = () => connected;

/** Before the app starts: the page of the local server names it. Without one there is nothing to do. */
export const startHttpBackend = async () => {
  const path = document.querySelector('meta[name="studio-backend"]')?.getAttribute('content');
  if (!path) return;
  const [, given] = /^#studio-key=([\w-]+)$/.exec(window.location.hash) ?? [];
  if (given) {
    localStorage.setItem(KEY, given); // of this origin, with its port, for its other tabs too
    window.history.replaceState(null, '', window.location.pathname);
  }
  const own = window.fetch.bind(window);
  try {
    const { client, keys, ask } = await connectHttpBackend(new URL(path, window.location.origin).href, localStorage.getItem(KEY) ?? '', own);
    installKeptKeys(Storage.prototype, await moveKeysToServer(localStorage, client.providers!, keys), client.providers!.onKeys);
    window.fetch = relayedFetch(ask, window.location.origin, own);
    sendThroughServer(true);
    connected = client;
  } catch (error) { throw Object.assign(error as Error, { name: 'NoBackend' }); }
};
