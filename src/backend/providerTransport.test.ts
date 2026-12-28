// What the page asks of the providers, through the local server (#119).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { installKeptKeys, moveKeysToServer, saveKey } from './pageKeys.ts';
import { KEPT_KEY, NOT_A_KEY, type KeyState } from './providerKeys.ts';
import { noteFileRead, relayedFetch, withoutFiles, type AskRelay, type RelayAnswer } from './providerTransport.ts';
import { mayHaveStarted } from '../services/paidSubmit.ts';

const OWN = 'http://127.0.0.1:4310';
const stream = (text: string) => new Response(text).body;
const page = (answer: RelayAnswer | Error, body = '') => {
  const asked: Array<{ about: any; body?: string }> = [];
  const own: string[] = [];
  const ask: AskRelay = async (about, sent) => { asked.push({ about, body: await sent?.text() }); if (answer instanceof Error) throw answer; return { answer, body: stream(body) }; };
  return { asked, own, fetch: relayedFetch(ask, OWN, (async (input: string) => { own.push(String(input)); return new Response('own'); }) as typeof fetch) };
};

test('requests to others go to the server as they are, and those of the page itself do not', async () => {
  const { asked, own, fetch } = page({ status: 429, statusText: 'Slow down', headers: [['retry-after', '3']], url: 'https://api.x.ai/v1/videos/1' }, '{"error":"later"}');
  const answer = await fetch('https://api.x.ai/v1/videos/generations', { method: 'POST', headers: { Authorization: `Bearer ${KEPT_KEY}`, 'Content-Type': 'application/json' }, body: '{"prompt":"ñ"}' });
  assert.deepEqual([answer.status, answer.statusText, answer.ok, answer.headers.get('retry-after'), await answer.json(), answer.url], [429, 'Slow down', false, '3', { error: 'later' }, 'https://api.x.ai/v1/videos/1']);
  assert.deepEqual(asked[0], { about: { url: 'https://api.x.ai/v1/videos/generations', method: 'POST', headers: { authorization: `Bearer ${KEPT_KEY}`, 'content-type': 'application/json' }, redirect: 'follow' }, body: '{"prompt":"ñ"}' });
  const form = new FormData();
  form.set('file', new Blob(['x']), 'a.png');
  await fetch('http://127.0.0.1:8188/upload/image', { method: 'POST', body: form });
  assert.match(asked[1].about.headers['content-type'], /^multipart\/form-data; boundary=/);
  assert.match(asked[1].body!, /filename="a\.png"/);
  for (const address of [`${OWN}/api/v1/projects/x/files/a.png`, 'blob:abc', 'data:text/plain,x', '/assets/a.js']) await fetch(address);
  assert.equal(asked.length, 2);
  assert.equal(own.length, 4);
});

test('a refusal was not sent, and no answer may have been paid', async () => {
  const failure = async (answer: RelayAnswer | Error) => page(answer).fetch('https://queue.fal.run/a/b', { method: 'POST', body: '{}' }).then(() => assert.fail('it failed'), (error) => error);
  const refused = await failure({ refused: 'The fal API key is missing.' });
  assert.match(refused.message, /missing\. Nothing was sent\./);
  assert.equal(mayHaveStarted(refused), false);
  assert.equal(mayHaveStarted(await failure(Object.assign(new Error('Too much'), { isRefusal: true }))), false);
  assert.equal(mayHaveStarted(new Error(`exception ${refused} sending request`)), false, 'as the Google library gives it');
  for (const lost of [{ lost: 'socket hang up' }, { lost: 'Nothing was sent.' }, { lost: 'INVALID_ARGUMENT' }, new Error('The server does not answer')]) {
    const error = await failure(lost);
    assert.ok(error instanceof TypeError);
    assert.equal(mayHaveStarted(error), true);
    assert.equal(mayHaveStarted(new Error(`exception ${error} sending request`)), true);
  }
});

test('a request that is stopped ends at once, and its answer is thrown away', async () => {
  let isThrownAway = false;
  let give = (_value: Awaited<ReturnType<AskRelay>>) => {};
  const fetch = relayedFetch(() => new Promise((resolve) => { give = resolve; }), OWN, globalThis.fetch);
  const stop = new AbortController();
  const asking = fetch('https://a.example.com/x', { signal: stop.signal });
  stop.abort();
  await assert.rejects(asking, { name: 'AbortError' });
  give({ answer: { status: 200, statusText: '', headers: [], url: '' }, body: new ReadableStream({ cancel: () => { isThrownAway = true; } }) });
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.ok(isThrownAway);
});

test('one that is stopped while its body is read is not sent', async () => {
  let asked = 0;
  const fetch = relayedFetch(async () => { asked += 1; return { answer: { refused: 'x' }, body: null }; }, OWN, globalThis.fetch);
  const stop = new AbortController();
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(1024 * 1024)]), 'voice.mp3');
  const asking = fetch('https://api.elevenlabs.io/v1/voices/add', { method: 'POST', body: form, signal: stop.signal });
  stop.abort();
  const error = await asking.catch((reason) => reason);
  assert.equal(error.name, 'AbortError');
  assert.equal(mayHaveStarted(error), false);
  assert.equal(asked, 0);
});

test('a file of the project is named, not sent', async () => {
  const file = 'QUJD'.repeat(20_000);
  const address = `${OWN}/api/v1/projects/p/files/media/a.png`;
  noteFileRead(file, address);
  noteFileRead('small', address);
  const { text, files } = await withoutFiles(JSON.stringify({ image: `data:image/png;base64,${file}`, again: file, other: 'small' }));
  assert.deepEqual(files.map(({ address: from, digest }) => [from, digest]), [[address, createHash('sha256').update(file).digest('hex')]]);
  assert.deepEqual(JSON.parse(text), { image: `data:image/png;base64,${files[0].marker}`, again: files[0].marker, other: 'small' });
  noteFileRead('QUJE'.repeat(20_000), address, Date.now() + 11 * 60_000);
  assert.equal((await withoutFiles(file)).files.length, 0, 'forgotten after some minutes');
});

test('no key is in the browser: what was there goes to the server, and what it has reads as kept', async () => {
  const kept = new Map([['fal_api_key', 'fal-real-key'], ['xai_api_key', 'xai-old-key'], ['runway_api_key', 'bad'], ['ltx_api_key', 'disk-is-full'], ['theme', 'dark'], ['local_models_settings_v1', '{"modelsRoot":"/models","hfToken":"hf_in_settings"}']]);
  class FakeStorage { getItem(name: string) { return kept.get(name) ?? null; } setItem(name: string, value: string) { kept.set(name, value); } removeItem(name: string) { kept.delete(name); } }
  const storage = new FakeStorage();
  const sent: string[] = [];
  let has: KeyState = { xai: 'environment' };
  const state = await moveKeysToServer(storage, { setKey: async ({ provider, key }) => { if (key === 'bad') throw new Error(NOT_A_KEY); if (key === 'disk-is-full') throw new Error('ENOSPC'); sent.push(`${provider}=${key}`); has = { ...has, [provider]: 'stored' }; return has; } }, has);
  assert.deepEqual(sent, ['fal=fal-real-key', 'huggingface=hf_in_settings']);
  assert.deepEqual([...kept], [['ltx_api_key', 'disk-is-full'], ['theme', 'dark'], ['local_models_settings_v1', '{"modelsRoot":"/models"}']]);
  let tell = (_keys: KeyState) => {};
  installKeptKeys(FakeStorage.prototype, state, (listener) => { tell = listener; return () => {}; });
  assert.deepEqual(['fal_api_key', 'xai_api_key', 'gemini_api_key', 'theme'].map((name) => storage.getItem(name)), [KEPT_KEY, KEPT_KEY, null, 'dark']);
  assert.throws(() => storage.setItem('gemini_api_key', 'x'), /kept by the server/);
  // Saved or removed by hand: the one that could not be moved does not come back.
  (globalThis as any).localStorage = storage;
  await saveKey('ltx_api_key', 'a-new-ltx-key', { providers: { setKey: async () => ({ ltx: 'stored' }), deleteKey: async () => ({}) } });
  assert.ok(!kept.has('ltx_api_key'));
  delete (globalThis as any).localStorage;
  tell({ gemini: 'stored' });
  assert.deepEqual(['fal_api_key', 'gemini_api_key'].map((name) => storage.getItem(name)), [null, KEPT_KEY]);
});
