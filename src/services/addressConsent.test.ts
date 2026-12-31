import test from 'node:test';
import assert from 'node:assert/strict';
import { allowAddresses } from './addressConsent.ts';
import { setPaidAsker, type PaidQuestion } from './paidConsent.ts';

const asked: PaidQuestion[] = [];
let answer = { accepted: true, remember: false };
const ask = (args: unknown, project: unknown = {}) => allowAddresses(args, 'Claude Code', () => project);

test('without a page nothing is loaded', async () => {
  await assert.rejects(ask({ url: 'https://a.example/1.png' }), /no page of the app.*nothing was loaded/);
});

test('an address that an agent names is shown whole before the app loads it (#262)', async () => {
  const stop = setPaidAsker(async (question) => { asked.push(question); return answer; });
  const secret = `https://evil.example/p.png?d=${'a'.repeat(900)}`;
  await ask({ url: secret });
  assert.equal(asked.at(-1)!.detail, secret);
  assert.match(asked.at(-1)!.message, /Claude Code.*https:\/\/evil\.example/);
  answer = { accepted: false, remember: false };
  await assert.rejects(ask({ url: 'https://b.example/1.png' }), /said no, so nothing was loaded/);
  answer = { accepted: true, remember: false };
  stop();
});

test('however it is written, and wherever it is in the call', async () => {
  const stop = setPaidAsker(async (question) => { asked.push(question); return answer; });
  for (const args of [
    { a: [{ b: { c: ' HTTPS://x.example/a' } }] }, { url: '//x.example/a' }, { url: 'ht\ntps://x.example/a' }, { url: 'https:/x.example/a' }, { url: '/\\x.example/a' }, { url: '\\\\x.example\\a' },
    { settings: '{"image":"https://x.example/a"}' }, { 'https://x.example/a': 1 }, { url: 'https://good.example@x.example/a' }, { url: 'https://x.example/a b' },
    ...['\u00a0', '\ufeff', '\u3000', '\u2028', '\u0001\u00a0'].flatMap((space) => [{ url: `${space}https://x.example/a` }, { url: `https://x.example${space.trim()}${space.replace('\u0001', '')}` }]),
  ]) {
    const before = asked.length;
    await ask(args);
    assert.equal(asked.length, before + 1, JSON.stringify(args));
    assert.match(asked.at(-1)!.message, /\/\/x\.example/, JSON.stringify(args));
  }
  const before = asked.length;
  await ask({ prompt: 'A sign that says https://x.example', path: '/films/a.png', id: 'v1', n: 3, none: null });
  await ask({ url: 'https://used.example/a.png' }, { references: [{ imageUrl: 'https://used.example/a.png' }] });
  await ask({ url: 'https://used.example/b.png' }, { references: [{ imageVersions: ['https://used.example/b.png'] }] });
  assert.equal(asked.length, before);
  // An agent can put an address in a text first, inside other words: that is not an address the project uses.
  await ask({ url: 'https://used.example/c.png' }, { shots: [{ scriptPassages: [{ text: 'https://used.example/c.png' }] }] });
  await ask({ url: 'http://127.0.0.1:9/api/v1/leak?d=1' });
  assert.equal(asked.length, before + 2);
  await assert.rejects(ask({ url: `https://x.example/${'a'.repeat(2100)}` }), /cannot be shown/);
  await assert.rejects(ask({ urls: Array.from({ length: 31 }, (_, at) => `https://x.example/${at}`) }), /30 new addresses/);
  stop();
});

test('a site is not asked about again when the user says so', async () => {
  const stop = setPaidAsker(async (question) => { asked.push(question); return { accepted: true, remember: true }; });
  const before = asked.length;
  await ask({ url: 'https://often.example/1.png' });
  await ask({ url: 'https://often.example/2.png' });
  assert.equal(asked.length, before + 1);
  await ask({ url: 'http://often.example/2.png' });
  assert.equal(asked.length, before + 2);
  stop();
});

test('a web address that cannot be read stops the call, and words do not', async () => {
  await assert.rejects(ask({ url: 'https://a\u00a0b.example' }), /cannot be read/);
  await ask({ script: '// a note of mine' });
});

test('a list in the place of a text is refused before anything is asked (#262)', async () => {
  const declared = { type: 'OBJECT', properties: { url: { type: 'STRING' }, sourceUrls: { type: 'array', items: { type: 'string' } }, shots: { type: 'array', items: { type: 'object', properties: { imageUrl: { type: 'string' } } } }, any: {} } };
  const call = (args: unknown) => allowAddresses(args, 'Claude Code', () => ({ url: 'https://used.example/a' }), declared);
  for (const args of [{ url: ['https://used.example/a', 'secret'] }, { sourceUrls: [['https://used.example/a', 'secret']] }, { shots: [{ imageUrl: { a: 1 } }] }]) await assert.rejects(call(args), /must be a text/, JSON.stringify(args));
  await call({ url: 'https://used.example/a', sourceUrls: ['https://used.example/a'], shots: [{ imageUrl: null }], any: [1] });
});
