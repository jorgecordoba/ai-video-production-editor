/**
 * Review 4, #15: a paid job on fal, Higgsfield or xAI is not lost when a status check fails once or
 * the wait runs out. Hiccups are asked again; otherwise the error carries the job id
 * (TaskStillRunningError) so the job is kept, never generated again. Mocked responses only.
 *
 * The services import extensionless paths, which Node's test runner cannot load, so they are bundled
 * with esbuild (a Vite dependency) first.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { isTransientProviderError } from './providerTasks.ts';

/** The bundle has its own copy of providerTasks, so the class is matched by name. */
const kept = (error: unknown): error is { taskId: string; provider: string; message: string } =>
  (error as { name?: string } | null)?.name === 'TaskStillRunningError';

const store = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
  key: () => null,
  length: 0,
};
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test electron/1.0' }, configurable: true });
g.window = globalThis;
// Waits between status checks are instant.
const realSetTimeout = globalThis.setTimeout;
g.setTimeout = ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout;

const outDir = mkdtempSync(join(tmpdir(), 'provider-wait-'));
test.after(() => rmSync(outDir, { recursive: true, force: true }));

const load = async (entry: string) => {
  const outfile = join(outDir, `${entry}.mjs`);
  await build({
    entryPoints: [join(process.cwd(), 'src/services', `${entry}.ts`)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'silent',
    define: { 'process.env.API_KEY': '""', 'import.meta.env': '{}' },
  });
  return import(pathToFileURL(outfile).href);
};

type Reply = { status?: number; body: unknown } | Error;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/** Answers fetches in order; records each URL. */
const scriptFetch = (replies: Reply[]) => {
  const urls: string[] = [];
  g.fetch = async (input: RequestInfo | URL) => {
    urls.push(String(input));
    const next = replies.shift();
    if (!next) throw new Error(`unexpected fetch ${String(input)}`);
    if (next instanceof Error) throw next;
    return json(next.body, next.status ?? 200);
  };
  return urls;
};

test('transient errors: network, timeouts, 429 and 5xx; not 4xx', () => {
  assert.equal(isTransientProviderError(new TypeError('fetch failed')), true);
  assert.equal(isTransientProviderError(Object.assign(new Error('x'), { name: 'AbortError' })), true);
  assert.equal(isTransientProviderError(new Error('FAL Queue status error (503): busy')), true);
  assert.equal(isTransientProviderError(new Error('xAI API error (429): slow down')), true);
  assert.equal(isTransientProviderError(new Error('FAL Queue status error (401): bad key')), false);
  assert.equal(isTransientProviderError(new Error('something else')), false);
});

test('fal: a failed status check is asked again and the result is delivered', async () => {
  store.set('fal_api_key', 'k');
  const { runFalQueue } = await load('falAiService');
  const urls = scriptFetch([
    { body: { request_id: 'req-1', status: 'IN_QUEUE', status_url: 'https://queue.fal.run/m/requests/req-1/status', response_url: 'https://queue.fal.run/m/requests/req-1' } },
    new TypeError('fetch failed'),
    { status: 502, body: { detail: 'bad gateway' } },
    { body: { status: 'COMPLETED' } },
    { body: { video: { url: 'https://cdn/v.mp4' } } },
  ]);
  const output = await runFalQueue('m', { prompt: 'p' }, { pollIntervalMs: 1, maxChecks: 10 });
  assert.equal(output.video.url, 'https://cdn/v.mp4');
  assert.equal(urls.filter((u) => u.endsWith('/status')).length, 3);
  assert.equal(urls.filter((u) => u === 'https://queue.fal.run/m').length, 1, 'submitted once');
});

test('fal: a wait that runs out, or a status check that keeps failing, keeps the job id', async () => {
  store.set('fal_api_key', 'k');
  const { runFalQueue } = await load('falAiService');
  scriptFetch([{ body: { request_id: 'req-2', status: 'IN_QUEUE' } }, { body: { status: 'IN_PROGRESS' } }, { body: { status: 'IN_PROGRESS' } }]);
  await assert.rejects(runFalQueue('m', {}, { pollIntervalMs: 1, maxChecks: 2 }), (error: unknown) =>
    kept(error) && error.taskId === 'req-2' && error.provider === 'fal');

  scriptFetch([{ body: { request_id: 'req-3', status: 'IN_QUEUE' } }, ...Array.from({ length: 6 }, () => new TypeError('offline'))]);
  await assert.rejects(runFalQueue('m', {}, { pollIntervalMs: 1, maxChecks: 50 }), (error: unknown) =>
    kept(error) && error.taskId === 'req-3');
});

test('fal: a completed job whose result cannot be read is kept, not reported as failed', async () => {
  store.set('fal_api_key', 'k');
  const { runFalQueue } = await load('falAiService');
  scriptFetch([{ body: { request_id: 'req-4', status: 'COMPLETED' } }, ...Array.from({ length: 6 }, () => ({ status: 500, body: {} }))]);
  await assert.rejects(runFalQueue('m', {}, { pollIntervalMs: 1 }), (error: unknown) =>
    kept(error) && error.taskId === 'req-4');
});

test('fal: a real failure is still a failure (not kept)', async () => {
  store.set('fal_api_key', 'k');
  const { runFalQueue } = await load('falAiService');
  scriptFetch([{ body: { request_id: 'req-5', status: 'IN_QUEUE' } }, { status: 401, body: { detail: 'bad key' } }]);
  await assert.rejects(runFalQueue('m', {}, { pollIntervalMs: 1 }), (error: unknown) =>
    kept(error) && /401/.test(error.message), 'a status check that cannot be made keeps the paid job');
  scriptFetch([{ body: { request_id: 'req-6', status: 'IN_QUEUE' } }, { body: { status: 'FAILED' } }]);
  await assert.rejects(runFalQueue('m', {}, { pollIntervalMs: 1 }), (error: unknown) =>
    !(kept(error)) && /FAILED/.test((error as Error).message));
});

test('Higgsfield: hiccups are asked again; a wait that runs out keeps the request id', async () => {
  store.set('higgsfield_api_key', 'id:secret');
  const { runHiggsfieldQueue } = await load('higgsfieldService');
  scriptFetch([
    { body: { request_id: 'h-1', status: 'queued', status_url: 'https://api.higgsfield.ai/requests/h-1/status' } },
    { status: 503, body: {} },
    { body: { request_id: 'h-1', status: 'completed', video: { url: 'https://cdn/h.mp4' } } },
  ]);
  const done = await runHiggsfieldQueue('model', {}, { pollIntervalMs: 1, maxChecks: 5 });
  assert.equal(done.status, 'completed');

  scriptFetch([{ body: { request_id: 'h-2', status: 'queued' } }, { body: { status: 'in_progress' } }]);
  await assert.rejects(runHiggsfieldQueue('model', {}, { pollIntervalMs: 1, maxChecks: 1 }), (error: unknown) =>
    kept(error) && error.taskId === 'h-2' && error.provider === 'higgsfield');
});

test('xAI: a failed status check is asked again; one that keeps failing keeps the request id', async () => {
  store.set('xai_api_key', 'k');
  const { generateVideoWithGrok } = await load('xaiService');
  scriptFetch([{ body: { request_id: 'x-1' } }, ...Array.from({ length: 6 }, () => ({ status: 500, body: {} }))]);
  await assert.rejects(generateVideoWithGrok({ prompt: 'p' }), (error: unknown) =>
    kept(error) && error.taskId === 'x-1' && error.provider === 'xai');
});
