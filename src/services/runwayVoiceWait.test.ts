import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunwayVoice, RunwayVoiceOutcomeUnknownError, RunwayVoiceUnconfirmedError, waitForRunwayVoice } from './runwayService.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
const drive = async <T>(promise: Promise<T>): Promise<T> => {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  for (let i = 0; i < 500 && !settled; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!settled) mock.timers.tick(5000);
  }
  return promise;
};

beforeEach(() => {
  const storage = new Map([['runway_api_key', 'test-key-not-real']]);
  (globalThis as any).window = { localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: () => {}, removeItem: () => {} } };
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 Electron/39.0.0 electron/39.0.0' }, configurable: true });
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
  delete (globalThis as any).window;
});

test('a voice status check that hits a 503 is asked again: no lost voice, no duplicate (review 4, #14)', async () => {
  let created = 0;
  let checks = 0;
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    if ((init.method || 'GET') === 'POST' && url.endsWith('/v1/voices')) { created += 1; return json(200, { id: 'voice-1' }); }
    if (/\/v1\/voices\/voice-1$/.test(url)) {
      checks += 1;
      if (checks === 1) return json(503, { error: 'Service Unavailable' });
      if (checks === 2) return json(200, { id: 'voice-1', name: 'Mara', status: 'PROCESSING' });
      return json(200, { id: 'voice-1', name: 'Mara', status: 'READY' });
    }
    return json(404, { error: 'unexpected' });
  }) as typeof fetch;
  const id = await createRunwayVoice({ name: 'Mara' });
  const ready = await drive(waitForRunwayVoice(id));
  assert.equal(ready.status, 'READY');
  assert.equal(created, 1);
  assert.equal(checks, 3);
});

test('a voice that cannot be confirmed says it exists on Runway (review 4, #14)', async () => {
  globalThis.fetch = (async () => json(401, { error: 'bad key' })) as typeof fetch;
  await assert.rejects(drive(waitForRunwayVoice('voice-9')), (error: Error) => {
    assert.ok(error instanceof RunwayVoiceUnconfirmedError);
    assert.match(error.message, /created on Runway \(id voice-9\).*do not create it again/);
    return true;
  });
});

test('a create request with no answer says the voice may exist; a refusal does not (review 6, L14)', async () => {
  globalThis.fetch = (async () => json(502, { error: 'Bad Gateway' })) as typeof fetch;
  await assert.rejects(createRunwayVoice({ name: 'Mara' }), (error: Error) => {
    assert.ok(error instanceof RunwayVoiceOutcomeUnknownError);
    assert.match(error.message, /may exist anyway.*Check the voice list/);
    return true;
  });
  globalThis.fetch = (async () => json(400, { error: 'name too long' })) as typeof fetch;
  await assert.rejects(createRunwayVoice({ name: 'Mara' }), (error: Error) => !(error instanceof RunwayVoiceOutcomeUnknownError) && /name too long/.test(error.message));
});
