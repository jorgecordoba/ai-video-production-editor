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
export type HttpConnection = { client: StudioBackendClient; keys: KeyState; ask: AskRelay; comeBack: () => Promise<boolean>; close: () => void };
const isBytes = (value: unknown): value is Uint8Array | ArrayBuffer | Blob => value instanceof Uint8Array || value instanceof ArrayBuffer || value instanceof Blob;
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** The bytes as parts of their own: `data`, and `asset-n` for the files of a save. */
const formOf = (payload: any) => {
  const form = new FormData();
  const { data, assets, ...rest } = payload;
  const parts: Array<[string, Uint8Array | ArrayBuffer | Blob]> = [];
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

/** Takes one of the few streams of this browser, and gives what lets it go; null when all are taken. */
export type TakeStream = () => Promise<(() => void) | null>;
/** A browser opens six connections to a server, for all its tabs: the rest are for what the tabs ask (#236). */
const MOST_STREAMS = 4;
/** A tab that goes away, however it does, lets its lock go. */
export const takeStreamOf = (locks: Pick<LockManager, 'request'>): TakeStream => async () => {
  for (let index = 0; index < MOST_STREAMS; index += 1) {
    const release = await new Promise<(() => void) | null>((resolve) => {
      locks.request(`studio-events-${index}`, { ifAvailable: true }, (lock) => (lock ? new Promise<void>((done) => { resolve(done); }) : resolve(null))).catch(() => resolve(null));
    }).catch(() => null); // refused at once
    if (release) return release;
  }
  return null;
};
const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
/** Until it is time to ask again, or the tab is shown or hidden. */
const untilNextAsk = (signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) { resolve(); return; }
  const go = () => { clearTimeout(timer); signal.removeEventListener('abort', go); globalThis.document?.removeEventListener('visibilitychange', go); resolve(); };
  const timer = setTimeout(go, isHidden() ? 5000 : 1000);
  signal.addEventListener('abort', go, { once: true });
  globalThis.document?.addEventListener('visibilitychange', go);
});

type Start = { mode: any; live: string[]; agents: boolean; hostFolder?: StudioBackendClient['hostFolder']; keys: KeyState; folders: Array<{ folderPath: string; projectId: string }> };

/**
 * `base` is the address of the API, as in "http://127.0.0.1:4310/api/v1", and `key` the page's half of the session.
 * `latestKey`: the key that this browser has now, which another tab may have got from a server started again (#152).
 * `request` is replaced only in tests. `takeStream`: without one, the page always has a stream.
 */
export const connectHttpBackend = async (base: string, key: string, request: typeof fetch = (input, init) => fetch(input, init), latestKey: () => string = () => key, takeStream: TakeStream = async () => () => undefined): Promise<HttpConnection> => {
  const own = { 'X-Studio-Page': crypto.randomUUID(), 'X-Studio-Key': key };
  const listeners = new Map<string, Set<Listener>>();
  const waiting = new Map<string, () => void>();
  const ready = new Set<string>(); // told before anybody waited for them
  const closing = new AbortController();
  let streaming = new AbortController();
  let isEnded = false;
  let endReason: string | undefined;
  let start: Start;
  let coming: Promise<boolean> | null = null;
  const beforeGoingOn: Array<(now: Partial<StudioBackendClient>) => Promise<void>> = [];
  const emit = (event: string, value: unknown) => {
    for (const listener of [...(listeners.get(event) ?? [])]) try { listener(value); } catch (error) { console.error(error); }
  };
  /** Said once for each reason: what the page does by itself now and then ends here too. */
  const end = (reason?: string) => {
    if (isEnded && (!reason || reason === endReason)) return;
    isEnded = true;
    endReason = reason;
    streaming.abort();
    emit('session.onEnd', reason);
  };

  /** `isFirst`: a step of coming back itself, which waits for nothing. */
  const send = async (path: string, init: RequestInit = {}, isFirst = false): Promise<Response> => {
    if (coming && !isFirst) await coming;
    const sentKey = own['X-Studio-Key'];
    const response = await request(`${base}${path}`, { ...init, headers: { ...init.headers, 'X-Studio-Request': '1', ...own } })
      .catch(() => { throw new Error('The app\'s server does not answer. Check that it is running, and try again.'); });
    if (response.ok) return response;
    // Refused before anything was done with it, so it can be sent again, also when it is paid.
    if (response.status === 401 && !isFirst && (sentKey !== own['X-Studio-Key'] || await comeBack())) return send(path, init);
    if (response.status === 401 && !isFirst) end();
    const answer = await response.json().catch(() => null);
    throw Object.assign(new Error(answer?.error?.message ?? 'The app\'s server gave no reason for refusing this.'), { status: response.status, isRefusal: response.status < 500 && response.status !== 408 }); // otherwise it may have gone on
  };
  const postJson = (path: string, payload?: unknown, isFirst = false) => send(path, { method: 'POST', ...(payload === undefined ? {} : hasBytes(payload) ? { body: formOf(payload) } : { body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } }) }, isFirst);

  /** An answer that was not ready: fetched when the server says so, and asked about now and then in case that was missed. */
  const later = async (callId: string, signal?: AbortSignal, isFirst = false): Promise<Response> => {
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
      const response = await send(`/calls/${callId}`, {}, isFirst);
      if (response.status !== 202) return response;
    }
  };
  const call = async (id: string, payload?: unknown, isFirst = false) => {
    let response = await postJson(`/${id.replace('.', '/')}`, payload, isFirst);
    if (response.status === 202) response = await later((await response.json()).callId, undefined, isFirst);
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

  /** A tab in the background asks less often, and the server waits longer for it. One that is being closed says so. */
  let isLeaving = false;
  let hasStream = false;
  let lastId = '';
  const heard = () => (lastId ? { 'Last-Event-ID': lastId } : {});
  const once = () => ({ 'X-Studio-Once': isHidden() && !isLeaving ? 'hidden' : 'shown' });
  globalThis.addEventListener?.('pagehide', () => {
    isLeaving = true;
    if (!hasStream && !isEnded) void request(`${base}/events`, { headers: { ...own, ...heard(), ...once() }, keepalive: true }).catch(() => undefined);
  }, { signal: closing.signal });
  globalThis.addEventListener?.('pageshow', () => { isLeaving = false; }, { signal: closing.signal });

  const listen = async () => {
    streaming.abort();
    const { signal } = streaming = new AbortController();
    lastId = '';
    for (let failures = 0, isFollowing = false; !signal.aborted;) {
      let release = await takeStream();
      try {
        if (signal.aborted) return;
        hasStream = Boolean(release);
        const sentKey = own['X-Studio-Key'];
        const response = await request(`${base}/events`, { headers: { ...own, ...heard(), ...(release ? {} : once()) }, signal, cache: 'no-store' });
        // With the new key comes another stream; until there is one, there is nothing to hear.
        if (response.status === 401) { release?.(); release = null; if (sentKey === own['X-Studio-Key'] && !await comeBack()) end(); return; }
        if (!response.ok || !response.body) throw new Error('No events.');
        if (!isFollowing) for (const wake of [...waiting.values()]) wake(); // some may have ended while there was no stream
        isFollowing = !release;
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let text = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (signal.aborted) return; // another one listens now, maybe to a server started again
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
        if (!release) { await untilNextAsk(signal); continue; }
      } catch { isFollowing = false; /* opened again below */ } finally { release?.(); }
      failures += 1;
      if (!signal.aborted) await wait(Math.min(5000, 250 * failures));
    }
  };

  const mediaRoot = `${base}/projects`;
  const begin = async (isFirst: boolean) => {
    const began = await (await postJson('/session', undefined, isFirst)).json() as Start;
    // The app's own folders: voice samples and the copies it plays.
    for (const { folderPath, projectId } of began.folders) serveFolder(filePathToUrl(folderPath), mediaRoot, projectId);
    return began;
  };
  /** The operations of the server, by group. */
  const operations = (ask: typeof call) => {
    const groups: any = {};
    for (const id of HTTP_OPERATIONS) { const [group, method] = id.split('.'); (groups[group] ??= {})[method] = (payload?: unknown) => ask(id, payload); }
    return groups;
  };

  /**
   * The server was started again, and the user opened its new address in this browser: this page goes on with it, with what
   * it had not saved. Everything else waits until the open project is known there too. False: there is no new address yet.
   */
  const comeBack = (): Promise<boolean> => (coming ??= (async () => {
    const [before, next] = [own['X-Studio-Key'], latestKey()];
    if (!next || next === before || closing.signal.aborted) return false;
    own['X-Studio-Key'] = next;
    try {
      const began = await begin(true);
      // The page shows one mode: in another one, a try could be paid.
      if (began.mode !== start.mode || String(began.live) !== String(start.live)) throw new Error(`The server was started again in the ${began.mode} mode, and this page was opened in the ${start.mode} mode. Start it in the ${start.mode} mode to save what is here, or reload this page to go on without it.`);
      void listen(); // its questions come this way
      for (const goOn of beforeGoingOn) await goOn(operations((id, payload) => call(id, payload, true)));
      if (closing.signal.aborted) return false;
      isEnded = false;
      emit('providers.onKeys', began.keys);
      emit('session.onBack', undefined);
      return true;
    } catch (error) {
      own['X-Studio-Key'] = before;
      // A key that the server does not know says nothing of the one that this page has (#274).
      if ((error as { status?: number }).status !== 401) end((error as Error).message);
      return false;
    }
  })().finally(() => { coming = null; }));

  start = await begin(false);
  // The mock mode's own media (server/relay.ts): it is saved and compared by the address that its provider gave.
  if (start.mode !== 'live') serveFolder(`https://${MOCK_HOST}`, mediaRoot, 'mock-media');
  void listen();

  // Coming back can ask the user about the project that it opens: the answer must not wait for the coming back, which waits for it.
  const answers = new Set(['consent.answer', 'folders.browse', 'folders.create']);
  const client: any = { ...operations((id, payload) => call(id, payload, Boolean(coming) && answers.has(id))), mediaRoot, session: { beforeGoingOn: (goOn: typeof beforeGoingOn[number]) => { beforeGoingOn.push(goOn); return () => { beforeGoingOn.splice(beforeGoingOn.indexOf(goOn), 1); }; } }, ...(start.hostFolder ? { hostFolder: start.hostFolder } : {}) };
  for (const id of [...HTTP_EVENTS, 'session.onEnd', 'session.onBack']) {
    const [group, method] = id.split('.');
    client[group][method] = (listener: Listener) => {
      if (!listeners.has(id)) listeners.set(id, new Set());
      const own: Listener = (value) => listener(value);
      listeners.get(id)!.add(own);
      if (id === 'session.onEnd' && isEnded) queueMicrotask(() => own(endReason)); // it ended before anybody listened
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
  return { client, keys: start.keys, ask, comeBack, close: () => { closing.abort(); streaming.abort(); for (const wake of [...waiting.values()]) wake(); } };
};

const KEY = 'studio-server-key';

/**
 * `given`: the key in the address. Any website can open this page with one it made up, so it only takes the place of the one
 * that this browser has, which the other tabs use, when the server has accepted it (#274).
 */
export const connectWithKey = async <T>(given: string | undefined, storage: Pick<Storage, 'getItem' | 'setItem'>, connect: (key: string, latestKey: () => string) => Promise<T>): Promise<T> => {
  const kept = () => storage.getItem(KEY) ?? '';
  if (!given || given === kept()) return connect(kept(), kept);
  let isAccepted = false;
  try {
    const connection = await connect(given, () => (isAccepted ? kept() : given));
    storage.setItem(KEY, given); // of this origin, with its port, for its other tabs too
    isAccepted = true;
    return connection;
  } catch (error) {
    if (!kept() || (error as { status?: number }).status !== 401) throw error;
    return connect(kept(), kept);
  }
};

/** Before the app starts: the page of the local server names it. Without one there is nothing to do. */
export const startHttpBackend = async () => {
  const path = document.querySelector('meta[name="studio-backend"]')?.getAttribute('content');
  if (!path) return;
  const [, given] = /^#studio-key=([\w-]+)$/.exec(window.location.hash) ?? [];
  if (given) {
    window.history.replaceState(null, '', window.location.pathname + (window.location.search || '')); // the key goes, ?dev stays
  }
  const own = window.fetch.bind(window);
  try {
    const { client, keys, ask, comeBack } = await connectWithKey(given, localStorage, (key, latestKey) => connectHttpBackend(new URL(path, window.location.origin).href, key, own, latestKey, navigator.locks && takeStreamOf(navigator.locks)));
    // The address of a server that was started again, opened in another tab.
    window.addEventListener('storage', (event) => { if (event.key === KEY) void comeBack(); });
    installKeptKeys(Storage.prototype, await moveKeysToServer(localStorage, client.providers!, keys), client.providers!.onKeys);
    window.fetch = relayedFetch(ask, window.location.origin, own);
    sendThroughServer(true);
    window.studioBackend = client;
  } catch (error) { throw Object.assign(error as Error, { name: 'NoBackend' }); }
};
