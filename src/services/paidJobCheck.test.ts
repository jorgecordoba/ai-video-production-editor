// "Check again" of a request that nobody knows the end of (#127): it reads, and sends nothing. Mocked answers only.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { PaidJob } from '../backend/client.ts';

const g = globalThis as any;
const folder = mkdtempSync(join(tmpdir(), 'provider-wait-'));
const asked: string[] = [];
let answers: unknown[] = [];
let checkPaidJob: typeof import('./paidJobCheck.ts').checkPaidJob;
before(async () => {
  g.localStorage = { getItem: (name: string) => (/key/.test(name) ? 'k' : null), setItem: () => {}, removeItem: () => {} };
  g.window = globalThis;
  g.fetch = async (url: string, { method = 'GET' }: RequestInit = {}) => { asked.push(`${method} ${url}`); const answer = answers.shift(); if (answer === undefined) throw new TypeError('offline'); return Response.json(answer); };
  const outfile = join(folder, 'check.mjs');
  await build({ entryPoints: [join(process.cwd(), 'src/services/paidJobCheck.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'process.env.API_KEY': '""', 'import.meta.env': '{}' }, banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } });
  ({ checkPaidJob } = await import(pathToFileURL(outfile).href));
});
after(() => rmSync(folder, { recursive: true, force: true }));

const TASK = '6f1b2c3d-1111-4222-8333-444455556666';
const check = async (job: { provider: string; task?: object }, ...replies: unknown[]) => {
  asked.length = 0;
  answers = replies;
  const made = await checkPaidJob({ jobId: 'j', state: 'unknown', ...job, ...(job.task ? { task: { taskId: TASK, label: 'x', provider: job.provider, ...job.task } } : {}) } as PaidJob, null, () => {});
  assert.ok(asked.every((line) => line.startsWith('GET ')), 'nothing is sent');
  return [made.text, ...made.items.map((item) => `${item.type} ${item.url}`)];
};

test('without the number of a task there is nothing to ask', async () => {
  const [text] = await check({ provider: 'fal' });
  assert.match(text, /nothing new\. We do not know if this was charged: check with fal\./);
  assert.match((await check({ provider: 'gemini', task: { kind: 'video' } }))[0], /does not keep these results\. .*check with Google/);
  assert.deepEqual(asked, []);
});

test('a result that is still there is brought', async () => {
  assert.deepEqual(await check({ provider: 'runway', task: { kind: 'audio' } }, { id: TASK, status: 'SUCCEEDED', output: ['https://cdn.example/s.mp3'] }), ['Its result was added to the Library.', 'audio https://cdn.example/s.mp3']);
  assert.deepEqual((await check({ provider: 'fal', task: { kind: 'audio', model: 'fal-ai/sfx' } }, { status: 'COMPLETED' }, { audio: { url: 'https://cdn.example/a.wav' }, waveform: 'https://cdn.example/w.png' })).slice(1), ['audio https://cdn.example/a.wav']);
  assert.deepEqual((await check({ provider: 'replicate', task: { kind: 'audio' } }, { status: 'succeeded', output: 'https://cdn.example/r.wav' })).slice(1), ['audio https://cdn.example/r.wav']);
});

test('an HDR file of Ruby is asked for once and keeps its format', async () => {
  const ruby = { provider: 'runway', task: { kind: 'video', model: 'ruby' } };
  answers = [];
  assert.deepEqual((await check(ruby, { id: TASK, status: 'SUCCEEDED', output: ['https://cdn.example/s.zip?sig=1'] })).slice(1), ['video https://cdn.example/s.zip?sig=1']);
  assert.equal((await check(ruby, { id: TASK, status: 'RUNNING' })).length, 1);
  assert.equal(asked.length, 1);
  assert.equal((await check({ provider: 'replicate', task: { kind: 'audio' } }, { status: 'succeeded', output: ['file:///etc/passwd', 'http://127.0.0.1/x.wav'] })).length, 1, 'only an address of the web');
});

test('a training and a voice say how they ended', async () => {
  const training = { provider: 'replicate', task: { kind: 'other', model: 'replicate/fast-flux-trainer' } };
  assert.deepEqual(await check(training, { id: TASK, status: 'succeeded', destination: 'me/lora' }), ['The training ended: its model is me/lora.']);
  assert.deepEqual(await check(training, { id: TASK, status: 'processing' }), ['Replicate says of the training: processing.']);
  const voice = { provider: 'runway', task: { kind: 'other', model: 'voice' } };
  assert.match((await check(voice, { id: TASK, name: 'Marta', status: 'READY' }))[0], /"Marta" was created/);
  assert.match(asked[0], /\/voices\//);
});

test('one that still runs, failed or cannot be asked says so and brings nothing', async () => {
  const sound = { provider: 'runway', task: { kind: 'audio' } };
  assert.equal((await check(sound, { id: TASK, status: 'FAILED', failure: 'no' })).length, 1);
  assert.match((await check({ provider: 'fal', task: { kind: 'audio', model: 'fal-ai/sfx' } }, { status: 'IN_PROGRESS' }))[0], /did not finish.*already paid for/);
  assert.match((await check({ provider: 'fal', task: { kind: 'audio', model: 'fal-ai/sfx' } }))[0], /could not check/);
  assert.match((await check({ provider: 'xai', task: { kind: 'audio' } }))[0], /cannot be fetched here\. We do not know/);
});
