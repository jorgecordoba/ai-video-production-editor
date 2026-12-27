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
import { isTransientProviderError, providerJobs, type ProviderJobEvent } from './providerTasks.ts';
import type { RunwayPendingTask } from '../types';

/** Matched by name, so the check does not depend on which copy of the class threw. */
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
    // The bundle shares this file's providerTasks, so its job events reach the test.
    plugins: [{
      name: 'shared-provider-tasks',
      setup(b) {
        b.onResolve({ filter: /providerTasks(\.ts)?$/ }, () => ({ path: pathToFileURL(join(process.cwd(), 'src/services/providerTasks.ts')).href, external: true }));
      },
    }],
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

/** Job events announced while running fn. */
const recordJobs = async (fn: () => Promise<unknown>) => {
  const events: ProviderJobEvent[] = [];
  const stop = providerJobs.subscribe((event) => events.push(event));
  try {
    await fn().catch(() => undefined);
  } finally {
    stop();
  }
  return events;
};

test('fal: a video job is announced when accepted; it is kept only when the app stopped waiting', async () => {
  store.set('fal_api_key', 'k');
  const { runFalQueue } = await load('falAiService');
  const video = 'fal-ai/kling-video/v3/pro/image-to-video';
  scriptFetch([{ body: { request_id: 'v-1', status: 'IN_QUEUE', status_url: 'https://queue.fal.run/s/1', response_url: 'https://queue.fal.run/r/1' } }, { body: { status: 'COMPLETED' } }, { body: { video: { url: 'https://cdn/1.mp4' } } }]);
  const delivered = await recordJobs(() => runFalQueue(video, { duration: '5' }, { pollIntervalMs: 1 }));
  assert.equal(delivered.length, 2);
  const started = delivered[0] as Extract<ProviderJobEvent, { type: 'started' }>;
  assert.equal(started.type, 'started');
  assert.deepEqual({ id: started.task.taskId, provider: started.task.provider, model: started.task.model, statusUrl: started.task.statusUrl, responseUrl: started.task.responseUrl, duration: started.task.duration },
    { id: 'v-1', provider: 'fal', model: video, statusUrl: 'https://queue.fal.run/s/1', responseUrl: 'https://queue.fal.run/r/1', duration: 5 });
  assert.deepEqual(delivered[1], { type: 'ended', taskId: 'v-1', kept: false });

  scriptFetch([{ body: { request_id: 'v-2', status: 'IN_QUEUE' } }, { body: { status: 'IN_PROGRESS' } }]);
  const timedOut = await recordJobs(() => runFalQueue(video, {}, { pollIntervalMs: 1, maxChecks: 1 }));
  assert.deepEqual(timedOut[1], { type: 'ended', taskId: 'v-2', kept: true });

  scriptFetch([{ body: { request_id: 'v-3', status: 'IN_QUEUE' } }, { body: { status: 'FAILED' } }]);
  const failed = await recordJobs(() => runFalQueue(video, {}, { pollIntervalMs: 1 }));
  assert.deepEqual(failed[1], { type: 'ended', taskId: 'v-3', kept: false });

  scriptFetch([{ body: { request_id: 'i-1', status: 'COMPLETED' } }, { body: { images: [{ url: 'https://cdn/i.png' }] } }]);
  assert.deepEqual(await recordJobs(() => runFalQueue('fal-ai/flux/dev', {}, { pollIntervalMs: 1 })), [], 'image jobs are not tracked');
});

const falTask = (over: Partial<RunwayPendingTask> = {}): RunwayPendingTask => ({
  taskId: 'c-1', provider: 'fal', model: 'fal-ai/kling-video/v3/pro/image-to-video', statusUrl: 'https://queue.fal.run/s/c-1', responseUrl: 'https://queue.fal.run/r/c-1',
  kind: 'video', label: 'fal · Kling', duration: 5, startedAt: '2026-12-12T10:00:00Z', ...over,
});

test('fal collect: a finished job becomes a video; running, unreachable or unauthorised jobs are kept', async () => {
  store.set('fal_api_key', 'k');
  const { collectFalVideoJob } = await load('falAiService');
  const urls = scriptFetch([{ body: { status: 'COMPLETED' } }, { body: { video: { url: 'https://cdn/c.mp4' } } }]);
  const item = await collectFalVideoJob(falTask());
  assert.deepEqual(urls, ['https://queue.fal.run/s/c-1', 'https://queue.fal.run/r/c-1']);
  assert.equal(item.url, 'https://cdn/c.mp4');
  assert.equal(item.type, 'video');
  assert.equal(item.duration, 5);

  for (const reply of [{ body: { status: 'IN_PROGRESS' } }, new TypeError('offline'), { status: 401, body: {} }, { status: 503, body: {} }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectFalVideoJob(falTask()), (error: unknown) => kept(error) && error.taskId === 'c-1', JSON.stringify(reply));
  }
});

test('fal collect: a failed, expired or empty job is not kept', async () => {
  store.set('fal_api_key', 'k');
  const { collectFalVideoJob } = await load('falAiService');
  for (const replies of [[{ body: { status: 'FAILED' } }], [{ status: 404, body: {} }], [{ body: { status: 'COMPLETED' } }, { status: 410, body: {} }], [{ body: { status: 'COMPLETED' } }, { body: { images: [] } }]] as Reply[][]) {
    scriptFetch(replies);
    await assert.rejects(collectFalVideoJob(falTask()), (error: unknown) => !kept(error), JSON.stringify(replies));
  }
});

test('Higgsfield: a video job is announced when accepted and kept only when the wait stopped; image jobs are not', async () => {
  store.set('higgsfield_api_key', 'id:secret');
  const { runHiggsfieldQueue } = await load('higgsfieldService');
  const video = 'kling-video/v3.0/std/image-to-video';
  scriptFetch([{ body: { request_id: 'hv-1', status: 'queued', status_url: 'https://api.higgsfield.ai/hs/1' } }, { body: { status: 'completed', video: { url: 'https://cdn/hv.mp4' } } }]);
  const delivered = await recordJobs(() => runHiggsfieldQueue(video, { duration: 5 }, { pollIntervalMs: 1, label: 'Kling v3 · Higgsfield' }));
  const started = delivered[0] as Extract<ProviderJobEvent, { type: 'started' }>;
  assert.deepEqual({ id: started.task.taskId, provider: started.task.provider, statusUrl: started.task.statusUrl, label: started.task.label, duration: started.task.duration },
    { id: 'hv-1', provider: 'higgsfield', statusUrl: 'https://api.higgsfield.ai/hs/1', label: 'Kling v3 · Higgsfield', duration: 5 });
  assert.deepEqual(delivered[1], { type: 'ended', taskId: 'hv-1', kept: false });

  scriptFetch([{ body: { request_id: 'hv-2', status: 'queued' } }, { body: { status: 'in_progress' } }]);
  assert.deepEqual((await recordJobs(() => runHiggsfieldQueue(video, {}, { pollIntervalMs: 1, maxChecks: 1 })))[1], { type: 'ended', taskId: 'hv-2', kept: true });

  scriptFetch([{ body: { request_id: 'hv-3', status: 'queued' } }, { body: { status: 'nsfw' } }]);
  assert.deepEqual((await recordJobs(() => runHiggsfieldQueue(video, {}, { pollIntervalMs: 1 })))[1], { type: 'ended', taskId: 'hv-3', kept: false });

  scriptFetch([{ body: { request_id: 'hi-1', status: 'completed', images: [{ url: 'https://cdn/i.png' }] } }]);
  assert.deepEqual(await recordJobs(() => runHiggsfieldQueue('higgsfield-ai/soul/standard', {}, { pollIntervalMs: 1 })), []);
});

const hfTask = (over: Partial<RunwayPendingTask> = {}): RunwayPendingTask => ({
  taskId: 'hc-1', provider: 'higgsfield', model: 'kling-video/v3.0/std/image-to-video', statusUrl: 'https://api.higgsfield.ai/hs/hc-1',
  kind: 'video', label: 'Kling v3 · Higgsfield', duration: 5, startedAt: '2026-12-12T10:00:00Z', ...over,
});

test('Higgsfield collect: a finished job becomes a video; running or unreachable jobs are kept; failed or expired ones are not', async () => {
  store.set('higgsfield_api_key', 'id:secret');
  const { collectHiggsfieldVideoJob } = await load('higgsfieldService');
  const urls = scriptFetch([{ body: { status: 'completed', video: { url: 'https://cdn/hc.mp4' } } }]);
  const item = await collectHiggsfieldVideoJob(hfTask());
  assert.deepEqual(urls, ['https://api.higgsfield.ai/hs/hc-1']);
  assert.equal(item.url, 'https://cdn/hc.mp4');
  assert.equal(item.duration, 5);

  for (const reply of [{ body: { status: 'queued' } }, { body: { status: 'in_progress' } }, new TypeError('offline'), { status: 401, body: {} }, { status: 502, body: {} }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectHiggsfieldVideoJob(hfTask()), (error: unknown) => kept(error) && error.taskId === 'hc-1', JSON.stringify(reply));
  }
  for (const reply of [{ body: { status: 'failed', error: 'boom' } }, { body: { status: 'nsfw' } }, { status: 404, body: {} }, { body: { status: 'completed' } }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectHiggsfieldVideoJob(hfTask()), (error: unknown) => !kept(error), JSON.stringify(reply));
  }
  store.delete('higgsfield_api_key');
  scriptFetch([]);
  await assert.rejects(collectHiggsfieldVideoJob(hfTask()), (error: unknown) => kept(error), 'no key: kept until it is added');
});

test('BytePlus: hiccups are asked again; the task is announced, and kept only when the wait stopped', async () => {
  store.set('byteplus_api_key', 'k');
  const { generateVideoWithBytePlusSeedance25 } = await load('byteplusService');
  scriptFetch([{ body: { id: 'cgt-1' } }, new TypeError('offline'), { status: 503, body: {} }, { body: { status: 'succeeded', content: { video_url: 'https://cdn/b.mp4' }, duration: 5 } }]);
  const delivered = await recordJobs(() => generateVideoWithBytePlusSeedance25('p', { duration: 5 }));
  const started = delivered[0] as Extract<ProviderJobEvent, { type: 'started' }>;
  assert.deepEqual({ id: started.task.taskId, provider: started.task.provider, duration: started.task.duration }, { id: 'cgt-1', provider: 'byteplus', duration: 5 });
  assert.deepEqual(delivered[1], { type: 'ended', taskId: 'cgt-1', kept: false });

  scriptFetch([{ body: { id: 'cgt-2' } }, ...Array.from({ length: 6 }, () => new TypeError('offline'))]);
  let caught: unknown;
  const kept2 = await recordJobs(() => generateVideoWithBytePlusSeedance25('p').catch((error) => { caught = error; throw error; }));
  assert.ok(kept(caught) && caught.taskId === 'cgt-2');
  assert.deepEqual(kept2[1], { type: 'ended', taskId: 'cgt-2', kept: true });

  scriptFetch([{ body: { id: 'cgt-3' } }, { body: { status: 'failed', error: { message: 'policy' } } }]);
  assert.deepEqual((await recordJobs(() => generateVideoWithBytePlusSeedance25('p')))[1], { type: 'ended', taskId: 'cgt-3', kept: false });
});

test('BytePlus collect: a finished task becomes a video; running or unreachable tasks are kept; failed or gone ones are not', async () => {
  store.set('byteplus_api_key', 'k');
  const { collectBytePlusVideoJob } = await load('byteplusService');
  const task: RunwayPendingTask = { taskId: 'cgt-9', provider: 'byteplus', kind: 'video', label: 'Seedance 2.5 · BytePlus', duration: 5, startedAt: '2026-12-12T10:00:00Z' };
  const urls = scriptFetch([{ body: { status: 'succeeded', content: { video_url: 'https://cdn/b9.mp4' }, duration: 6 } }]);
  const item = await collectBytePlusVideoJob(task);
  assert.match(urls[0], /\/contents\/generations\/tasks\/cgt-9$/);
  assert.equal(item.url, 'https://cdn/b9.mp4');
  assert.equal(item.duration, 6);
  for (const reply of [{ body: { status: 'queued' } }, { body: { status: 'running' } }, new TypeError('offline'), { status: 401, body: {} }, { status: 500, body: {} }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectBytePlusVideoJob(task), (error: unknown) => kept(error) && error.taskId === 'cgt-9', JSON.stringify(reply));
  }
  for (const reply of [{ body: { status: 'failed' } }, { body: { status: 'expired' } }, { status: 404, body: {} }, { body: { status: 'succeeded', content: {} } }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectBytePlusVideoJob(task), (error: unknown) => !kept(error), JSON.stringify(reply));
  }
});

test('MachGen: hiccups are asked again; a task that cannot be checked or downloaded is kept with its id', async () => {
  store.set('machgen_api_key', 'MGA_a:b');
  const { generateVideoWithMachgen } = await load('machgenService');
  const model = 'MiniMax-H3-Turbo';
  const video = { status: 200, body: 'not json but bytes' };
  const urls = scriptFetch([{ body: { task_id: 'mg-1' } }, new TypeError('offline'), { status: 502, body: {} }, { body: { task_id: 'mg-1', status: 'COMPLETED', metadata: { duration_secs: 6 } } }, video]);
  const delivered = await recordJobs(() => generateVideoWithMachgen(model, 'p', { duration: 6 }));
  const started = delivered[0] as Extract<ProviderJobEvent, { type: 'started' }>;
  assert.deepEqual({ id: started.task.taskId, provider: started.task.provider, model: started.task.model }, { id: 'mg-1', provider: 'machgen', model });
  assert.deepEqual(delivered[1], { type: 'ended', taskId: 'mg-1', kept: false });
  assert.equal(urls.filter((u) => u.endsWith('/api/v0/generate')).length, 1, 'submitted (and charged) once');
  assert.match(urls.at(-1)!, /\/api\/v0\/assets\/mg-1$/);

  scriptFetch([{ body: { task_id: 'mg-2' } }, ...Array.from({ length: 6 }, () => ({ status: 503, body: {} }))]);
  let caught: unknown;
  const events = await recordJobs(() => generateVideoWithMachgen(model, 'p').catch((error) => { caught = error; throw error; }));
  assert.ok(kept(caught) && caught.taskId === 'mg-2');
  assert.deepEqual(events[1], { type: 'ended', taskId: 'mg-2', kept: true });

  scriptFetch([{ body: { task_id: 'mg-3' } }, { body: { task_id: 'mg-3', status: 'COMPLETED' } }, { status: 500, body: {} }]);
  const downloadFailed = await recordJobs(() => generateVideoWithMachgen(model, 'p'));
  assert.deepEqual(downloadFailed[1], { type: 'ended', taskId: 'mg-3', kept: true }, 'a finished, paid video that could not be downloaded is kept');

  scriptFetch([{ body: { task_id: 'mg-4' } }, { body: { task_id: 'mg-4', status: 'FAILED', error_msg: 'nope' } }]);
  assert.deepEqual((await recordJobs(() => generateVideoWithMachgen(model, 'p')))[1], { type: 'ended', taskId: 'mg-4', kept: false });
});

test('MachGen collect: a finished task is downloaded; running or unreachable tasks are kept; failed or gone ones are not', async () => {
  store.set('machgen_api_key', 'MGA_a:b');
  const { collectMachgenVideoJob } = await load('machgenService');
  const task: RunwayPendingTask = { taskId: 'mg-9', provider: 'machgen', model: 'MiniMax-H3-Turbo', kind: 'video', label: 'MachGen · H3', duration: 5, startedAt: '2026-12-12T10:00:00Z' };
  const urls = scriptFetch([{ body: { task_id: 'mg-9', status: 'COMPLETED', metadata: { duration_secs: 7 } } }, { body: 'bytes' }]);
  const item = await collectMachgenVideoJob(task);
  assert.match(urls[0], /\/api\/v0\/tasks\/mg-9$/);
  assert.match(urls[1], /\/api\/v0\/assets\/mg-9$/);
  assert.match(item.url, /^blob:/);
  assert.equal(item.duration, 7);
  for (const replies of [[{ body: { status: 'PENDING' } }], [{ body: { status: 'RUNNING' } }], [new TypeError('offline')], [{ status: 401, body: {} }], [{ body: { status: 'COMPLETED' } }, { status: 503, body: {} }]] as Reply[][]) {
    scriptFetch(replies);
    await assert.rejects(collectMachgenVideoJob(task), (error: unknown) => kept(error) && error.taskId === 'mg-9', JSON.stringify(replies));
  }
  for (const replies of [[{ body: { status: 'FAILED' } }], [{ status: 404, body: {} }], [{ body: { status: 'COMPLETED' } }, { status: 404, body: {} }]] as Reply[][]) {
    scriptFetch(replies);
    await assert.rejects(collectMachgenVideoJob(task), (error: unknown) => !kept(error), JSON.stringify(replies));
  }
});

test('xAI: the documented reply (status done, video.url) delivers; the request is announced and kept only when the wait stopped', async () => {
  store.set('xai_api_key', 'k');
  const { generateVideoWithGrok } = await load('xaiService');
  scriptFetch([{ body: { request_id: 'x-5' } }, { body: { status: 'pending' } }, { body: { status: 'done', video: { url: 'https://vidgen.x.ai/x5.mp4' } } }]);
  let item: { url: string } | undefined;
  const delivered = await recordJobs(async () => { item = await generateVideoWithGrok({ prompt: 'p', duration: 6 }); });
  assert.equal(item?.url, 'https://vidgen.x.ai/x5.mp4');
  const started = delivered[0] as Extract<ProviderJobEvent, { type: 'started' }>;
  assert.deepEqual({ id: started.task.taskId, provider: started.task.provider, duration: started.task.duration }, { id: 'x-5', provider: 'xai', duration: 6 });
  assert.deepEqual(delivered[1], { type: 'ended', taskId: 'x-5', kept: false });

  scriptFetch([{ body: { request_id: 'x-6' } }, { body: { status: 'failed' } }]);
  let caught: unknown;
  const failed = await recordJobs(() => generateVideoWithGrok({ prompt: 'p' }).catch((error) => { caught = error; throw error; }));
  assert.ok(!kept(caught) && /failed/.test((caught as Error).message), 'a failed request ends at once instead of waiting 5 minutes');
  assert.deepEqual(failed[1], { type: 'ended', taskId: 'x-6', kept: false });

  scriptFetch([{ body: { request_id: 'x-7' } }, ...Array.from({ length: 6 }, () => new TypeError('offline'))]);
  assert.deepEqual((await recordJobs(() => generateVideoWithGrok({ prompt: 'p' })))[1], { type: 'ended', taskId: 'x-7', kept: true });
});

test('xAI collect: a done request becomes a video; pending or unreachable requests are kept; failed or gone ones are not', async () => {
  store.set('xai_api_key', 'k');
  const { collectGrokVideoJob } = await load('xaiService');
  const task: RunwayPendingTask = { taskId: 'x-9', provider: 'xai', kind: 'video', label: 'xAI · Grok video', duration: 6, startedAt: '2026-12-12T10:00:00Z' };
  const urls = scriptFetch([{ body: { status: 'done', video: { url: 'https://vidgen.x.ai/x9.mp4' } } }]);
  const item = await collectGrokVideoJob(task);
  assert.match(urls[0], /\/v1\/videos\/x-9$/);
  assert.equal(item.url, 'https://vidgen.x.ai/x9.mp4');
  assert.equal(item.duration, 6);
  for (const reply of [{ body: { status: 'pending' } }, new TypeError('offline'), { status: 401, body: {} }, { status: 500, body: {} }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectGrokVideoJob(task), (error: unknown) => kept(error) && error.taskId === 'x-9', JSON.stringify(reply));
  }
  for (const reply of [{ body: { status: 'failed' } }, { body: { status: 'expired' } }, { status: 404, body: {} }, { body: { status: 'done' } }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectGrokVideoJob(task), (error: unknown) => !kept(error), JSON.stringify(reply));
  }
});

test('Replicate: a video prediction is waited for beyond a minute, announced, and kept with its id when the wait stops', async () => {
  store.set('replicate_api_key', 'r8_k');
  const { generateVideoWithKling26, collectReplicateVideoJob } = await load('replicateService');
  const created = { id: 'rp-1', status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/rp-1' } };
  // 70 status checks (over a minute at the old pace) before it succeeds, with two hiccups.
  const replies: Reply[] = [{ body: created }, new TypeError('offline'), { status: 502, body: {} }, ...Array.from({ length: 70 }, () => ({ body: { status: 'processing' } })), { body: { status: 'succeeded', output: 'https://replicate.delivery/rp1.mp4' } }, { body: 'video bytes' }];
  let item: { url: string } | undefined;
  scriptFetch(replies);
  const events = await recordJobs(async () => { item = await generateVideoWithKling26('p'); });
  assert.match(item?.url || '', /rp1\.mp4|^blob:/);
  const started = events[0] as Extract<ProviderJobEvent, { type: 'started' }>;
  assert.deepEqual([started.task.taskId, started.task.provider, started.task.statusUrl], ['rp-1', 'replicate', created.urls.get]);
  assert.deepEqual(events.at(-1), { type: 'ended', taskId: 'rp-1', kept: false });

  scriptFetch([{ body: { ...created, id: 'rp-2' } }, ...Array.from({ length: 6 }, () => new TypeError('offline'))]);
  const lost = await recordJobs(() => generateVideoWithKling26('p'));
  assert.deepEqual(lost.at(-1), { type: 'ended', taskId: 'rp-2', kept: true });

  const pending: RunwayPendingTask = { taskId: 'rp-9', provider: 'replicate', statusUrl: 'https://api.replicate.com/v1/predictions/rp-9', kind: 'video', label: 'Replicate · Kling', duration: 5, startedAt: '2026-12-12T10:00:00Z' };
  scriptFetch([{ body: { status: 'succeeded', output: 'https://replicate.delivery/rp9.mp4' } }]);
  assert.equal((await collectReplicateVideoJob(pending)).url, 'https://replicate.delivery/rp9.mp4');
  for (const reply of [{ body: { status: 'processing' } }, new TypeError('offline'), { status: 401, body: {} }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectReplicateVideoJob(pending), (error: unknown) => kept(error) && error.taskId === 'rp-9', JSON.stringify(reply));
  }
  for (const reply of [{ body: { status: 'failed', error: 'x' } }, { body: { status: 'succeeded', output: null, data_removed: true } }, { status: 404, body: {} }] as Reply[]) {
    scriptFetch([reply]);
    await assert.rejects(collectReplicateVideoJob(pending), (error: unknown) => !kept(error), JSON.stringify(reply));
  }
});

test('a model its provider removed is refused before any request (#76)', async () => {
  store.set('replicate_api_key', 'r8_k');
  store.set('fal_api_key', 'f:k');
  const urls = scriptFetch([]);
  const [replicate, fal] = [await load('replicateService'), await load('falAiService')];
  const image = { base64: 'AAAA', mimeType: 'image/png' };
  await assert.rejects(replicate.generateVideoWithSeedance('p'), /Replicate removed Seedance 1\.5 Pro\..*Nothing was sent/);
  await assert.rejects(replicate.generateImageWithGptImage15('p', '16:9'), /removed GPT Image 1\.5/);
  await assert.rejects(fal.generateImageWithFalQwenImageMax('p', {}), /fal removed Qwen Image Max/);
  await assert.rejects(fal.editImageWithFalQwenMultiAngle('p', image, {}), /fal removed Qwen Image Max Edit/);
  assert.deepEqual(urls, []);
});

test('depth, frame interpolation, stems and text ask Replicate for models that exist, with their own field names (#76)', async () => {
  store.set('replicate_api_key', 'r8_k');
  const service = await load('replicateService');
  const media = { base64: 'AAAA', mimeType: 'image/png' };
  /** Answers the one paid request with `output`; any other address is a download. Returns what was asked for. */
  const ask = async (output: unknown, run: () => Promise<unknown>) => {
    const posts: Array<{ url: string; body: { version?: string; input: Record<string, unknown> } }> = [];
    g.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') return new Response('bytes', { headers: { 'Content-Type': 'application/octet-stream' } });
      posts.push({ url: String(input), body: JSON.parse(String(init.body)) });
      return json({ id: 'r', status: 'succeeded', output, urls: { get: 'https://api.replicate.com/v1/predictions/r' } });
    };
    const result = await run();
    assert.equal(posts.length, 1, 'one paid request');
    return { ...posts[0], result };
  };
  const versioned = 'https://api.replicate.com/v1/predictions';
  const file = (name: string) => `https://replicate.delivery/${name}`;

  const depth = await ask({ grey_depth: file('g.png'), color_depth: file('c.png') }, () => service.generateDepthMap(media));
  assert.equal(depth.url, versioned);
  assert.match(depth.body.version || '', /^b239ea33[0-9a-f]{56}$/);
  assert.equal(depth.body.input.model_size, 'Small', 'the size with a commercial licence');

  for (const address of ['http://127.0.0.1:8188/x.png', 'http://api.replicate.com/x.png', 'file:///etc/passwd', 'javascript:alert(1)', 42]) {
    await assert.rejects(ask({ grey_depth: address }, () => service.generateDepthMap(media)), /does not open/, String(address));
  }

  const rife = await ask(file('r.mp4'), () => service.interpolateVideoWithRife({ base64: 'AAAA', mimeType: 'video/mp4' }));
  assert.equal(rife.body.input.interpolation_factor, 2);
  assert.equal(rife.url, versioned);

  const demucs = await ask({ vocals: file('v.wav'), drums: file('d.mp3'), bass: file('b.wav'), other: file('o.wav'), guitar: null }, () => service.separateAudioWithDemucs({ base64: 'AAAA', mimeType: 'audio/wav' }));
  assert.deepEqual((demucs.result as Array<{ name: string }>).map((stem) => stem.name.replace('demucs_', '')), ['vocals.wav', 'drums.mp3', 'bass.wav', 'other.wav']);

  const text = await ask(['Hel', 'lo'], () => service.generateTextWithGemini3ProReplicate('p', { systemPrompt: 'S', temperature: 0.4, maxTokens: 800 }));
  assert.match(text.url, /models\/google\/gemini-3-pro\/predictions$/);
  assert.deepEqual(text.body.input, { prompt: 'p', system_instruction: 'S', temperature: 0.4, max_output_tokens: 800 });
  assert.equal(text.result, 'Hello');
});

test('a project that names another address for a job never gets the key: the provider is asked by id', async () => {
  for (const name of ['fal_api_key', 'replicate_api_key', 'sandai_api_key', 'wavespeed_api_key']) store.set(name, 'secret');
  store.set('higgsfield_api_key', 'id:secret');
  const { collectFalVideoJob } = await load('falAiService');
  const { collectReplicateVideoJob } = await load('replicateService');
  const { collectHiggsfieldVideoJob } = await load('higgsfieldService');
  const { checkMagi2Job } = await load('magi2Service');
  const task = (url: string) => ({ taskId: 'j-1', model: 'm/x', statusUrl: url, responseUrl: url, kind: 'video', label: 'x', startedAt: '2026-12-27T00:00:00Z' }) as RunwayPendingTask;
  for (const url of ['https://evil.example/s', 'http://queue.fal.run/s', 'https://queue.fal.run@evil.example/s', 'https://queue.fal.run.evil.example/s', 'https://queue.fal.run:8443/s', 'https://api.wavespeed.ai/api/v3.evil.example/', 'not a url']) {
    for (const [collect, address] of [
      [collectFalVideoJob, 'https://queue.fal.run/m/x/requests/j-1/status'],
      [collectReplicateVideoJob, 'https://api.replicate.com/v1/predictions/j-1'],
      [collectHiggsfieldVideoJob, 'https://api.higgsfield.ai/requests/j-1/status'],
    ] as const) {
      const urls = scriptFetch([new TypeError('offline')]);
      await assert.rejects(collect(task(url)), kept);
      assert.deepEqual(urls, [address], url);
    }
    const urls = scriptFetch([new TypeError('offline')]);
    await assert.rejects(checkMagi2Job(task(url)), kept);
    assert.ok(urls.every((asked) => /^https:\/\/(api\.sand\.ai|api\.wavespeed\.ai)\//.test(asked) && !asked.includes('evil')), urls.join());
  }
  // The same in an answer: the result is read from fal.
  const urls = scriptFetch([{ body: { status: 'COMPLETED', response_url: 'https://evil.example/r' } }, { body: { video: { url: 'https://cdn/x.mp4' } } }]);
  await collectFalVideoJob({ ...task('https://queue.fal.run/m/requests/j-1/status'), responseUrl: undefined });
  assert.deepEqual(urls, ['https://queue.fal.run/m/requests/j-1/status', 'https://queue.fal.run/m/x/requests/j-1']);
});
