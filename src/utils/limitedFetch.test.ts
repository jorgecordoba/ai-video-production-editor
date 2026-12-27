import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { limitedFetch } from './limitedFetch.ts';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const answer = (make: (signal: AbortSignal) => Promise<Response> | Response) => {
  globalThis.fetch = (async (_url: string, init: RequestInit) => make(init.signal!)) as typeof fetch;
};
const never = (signal: AbortSignal) => new Promise<never>((_resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });

test('a server that never answers is cut (#79)', async () => {
  answer(never);
  await assert.rejects(limitedFetch('https://example.com/a', {}, { quietMs: 20 }), /example\.com did not answer in time/);
});

test('an upload gets time for its size (#79)', async () => {
  answer((signal) => Promise.race([never(signal), new Promise<Response>((resolve) => { setTimeout(() => resolve(new Response('ok')), 60); })]));
  const response = await limitedFetch('https://example.com/a', { method: 'POST', body: new Uint8Array(1000) }, { quietMs: 20, minUploadRate: 2000 });
  assert.equal(await response.text(), 'ok');
});

test('a body that stops, or a few bytes now and then, is cut (#79)', async () => {
  answer((signal) => new Response(new ReadableStream({
    start(controller) {
      const timer = setInterval(() => controller.enqueue(new Uint8Array(1)), 5);
      signal.addEventListener('abort', () => { clearInterval(timer); controller.error(signal.reason); });
    },
  })));
  await assert.rejects(limitedFetch('https://example.com/a', {}, { quietMs: 40 }), /did not answer in time/);
});

test('a file over the limit is refused, announced or not (#79)', async () => {
  answer(() => new Response(new Uint8Array(20), { headers: { 'content-length': '20' } }));
  await assert.rejects(limitedFetch('https://example.com/a', {}, { maxBytes: 10 }), /larger than/);
  answer(() => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(20)); controller.close(); } })));
  await assert.rejects(limitedFetch('https://example.com/a', {}, { maxBytes: 10 }), /larger than/);
});

test('status and text of an error are kept (#79)', async () => {
  answer(() => new Response('no', { status: 409 }));
  const response = await limitedFetch('https://example.com/a');
  assert.deepEqual([response.ok, response.status, await response.text()], [false, 409, 'no']);
});
