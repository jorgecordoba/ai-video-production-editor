/**
 * Runway task lifecycle against one generic fake transport (no network): submit, poll
 * PENDING → RUNNING → SUCCEEDED, THROTTLED, FAILED, HTTP errors and timeouts. Timers are mocked,
 * so the 5 s polling interval costs nothing.
 */
import { estimateRunwayVideoCost } from './runwayVideoPricing.ts';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildRunwayVideoRequestFromInput, collectRunwayTask, generateImageWithRunway, generateSpeechWithRunway, RunwayHttpError, runwaySubmitMayHaveStarted, RunwayTaskStillRunningError, enhanceRunwaySeedanceDraft, generateVideoWithRunway, submitRunwayRubyJob, toRunwayVideoUri, type RunwayVideoInput } from './runwayService.ts';
import { runwayDraftTaskId } from './runwayVideoOptions.ts';
import { subscribeUsage } from '../utils/usageTracker.ts';
import { withVideoVersion } from '../utils/shotTakes.ts';
import { providerJobs, type ProviderJobEvent } from './providerTasks.ts';

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };
type TaskState = { status?: string; output?: string[]; failure?: string; failureCode?: string; progress?: number; cost?: { credits: number }; network?: boolean; httpStatus?: number };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A fake Runway: POST answers `submit`; each GET /v1/tasks/{id} returns the next state (the last one repeats). */
const fakeRunway = (opts: { submit?: Response; states?: TaskState[] }) => {
  const calls: Call[] = [];
  let poll = 0;
  const fetchMock = async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init.headers || {}) as Record<string, string>));
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init.method || 'GET', headers, body });
    const method = init.method || 'GET';
    if (method === 'POST') return opts.submit ?? json(200, { id: 'task-0001', estimatedCost: 42 });
    const match = url.match(/\/v1\/tasks\/([^/?]+)$/);
    if (match) {
      const states = opts.states || [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/out.mp4'] }];
      const state = states[Math.min(poll, states.length - 1)];
      poll += 1;
      if (state.network) throw new TypeError('Failed to fetch');
      if (state.httpStatus) return json(state.httpStatus, { error: `HTTP ${state.httpStatus}` });
      return json(200, { id: match[1], ...state });
    }
    return json(404, { error: `unexpected ${url}` });
  };
  return { calls, fetchMock, polls: () => poll };
};

/** Run a promise to completion, firing mocked timers whenever it waits. */
const drive = async <T>(promise: Promise<T>): Promise<T> => {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  for (let i = 0; i < 2000 && !settled; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!settled) mock.timers.tick(5000);
  }
  return promise;
};

const storage = new Map<string, string>();
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

beforeEach(() => {
  storage.clear();
  storage.set('runway_api_key', 'test-key-not-real');
  (globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) },
  };
  mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  delete (globalThis as { window?: unknown }).window;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
});

const SEEDANCE: RunwayVideoInput = {
  model: 'seedance2_5', prompt: 'A lighthouse at dusk.', ratio: '16:9', duration: 5, resolution: '720p', audio: true,
  startImage: 'https://example.com/start.png',
};

test('submit, poll PENDING → RUNNING → SUCCEEDED, and the take lands on the shot', async () => {
  const runway = fakeRunway({ states: [{ status: 'PENDING' }, { status: 'RUNNING', progress: 0.5 }, { status: 'SUCCEEDED', output: ['https://cdn.example.com/seedance.mp4'] }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const statuses: string[] = [];
  const item = await drive(generateVideoWithRunway({ ...SEEDANCE, onStatus: (message) => statuses.push(message) }));

  const [submit, ...polls] = runway.calls;
  assert.equal(submit.url, 'https://api.dev.runwayml.com/v1/image_to_video');
  assert.equal(submit.method, 'POST');
  assert.equal(submit.headers.Authorization, 'Bearer test-key-not-real');
  assert.equal(submit.headers['X-Runway-Version'], '2024-11-06');
  assert.deepEqual(submit.body, buildRunwayVideoRequestFromInput(SEEDANCE).body, 'the body sent is the pure builder output');
  assert.equal(polls.length, 3);
  assert.ok(polls.every((call) => call.url.endsWith('/v1/tasks/task-0001') && call.method === 'GET'));
  assert.ok(statuses.some((status) => /running 50%/.test(status)), statuses.join(' | '));

  assert.equal(item.url, 'https://cdn.example.com/seedance.mp4');
  assert.equal(item.id, 'runway-seedance25-task-0001');
  assert.equal(runwayDraftTaskId(item), null, 'not a draft');

  // Filming appends the take and selects it (ProjectHub uses the shared helper's rule).
  const shot = withVideoVersion({ videoUrl: 'https://cdn.example.com/old.mp4', videoVersions: ['https://cdn.example.com/old.mp4'], selectedVideoIndex: 0 }, item.url);
  assert.deepEqual(shot.videoVersions, ['https://cdn.example.com/old.mp4', 'https://cdn.example.com/seedance.mp4']);
  assert.equal(shot.selectedVideoIndex, 1);
});

test('a Seedance draft is recognisable for runwayDrafts, and its enhancement uses the draft task id', async () => {
  const runway = fakeRunway({ submit: json(200, { id: 'draft-task-7', estimatedCost: 3 }), states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/draft.mp4'] }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const item = await drive(generateVideoWithRunway({ ...SEEDANCE, draft: true }));
  assert.equal((runway.calls[0].body as { draft?: boolean }).draft, true);
  assert.equal(runwayDraftTaskId(item), 'draft-task-7', 'ProjectHub stores this task id in shot.runwayDrafts');
  assert.match(item.generatedBy || '', /Draft 480p/);

  const enhance = fakeRunway({ submit: json(200, { id: 'enh-1' }), states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/1080p.mp4'] }] });
  mock.method(globalThis, 'fetch', enhance.fetchMock);
  const enhanced = await drive(enhanceRunwaySeedanceDraft('draft-task-7', 5));
  assert.equal(enhance.calls[0].url, 'https://api.dev.runwayml.com/v1/text_to_video');
  assert.deepEqual(enhance.calls[0].body, { model: 'seedance2_5', draftTaskId: 'draft-task-7' });
  assert.equal(enhanced.url, 'https://cdn.example.com/1080p.mp4');
  assert.equal(enhanced.enhancedFromDraftTaskId, 'draft-task-7', 'saved with the project: the draft is never offered again (review 4, #11)');

  const later = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/1080p-b.mp4'] }] });
  mock.method(globalThis, 'fetch', later.fetchMock);
  const collected = await drive(collectRunwayTask({ taskId: 'enh-2', kind: 'draft-enhance', label: 'Enhance', startedAt: '2026-12-12T10:00:00Z', duration: 5, draftTaskId: 'draft-task-8' }));
  assert.equal(collected.enhancedFromDraftTaskId, 'draft-task-8', 'also when collected later');
});

test('THROTTLED keeps polling until the task runs', async () => {
  const runway = fakeRunway({ states: [{ status: 'THROTTLED' }, { status: 'THROTTLED' }, { status: 'RUNNING' }, { status: 'SUCCEEDED', output: ['https://cdn.example.com/x.mp4'] }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const item = await drive(generateVideoWithRunway(SEEDANCE));
  assert.equal(item.url, 'https://cdn.example.com/x.mp4');
  assert.equal(runway.polls(), 4);
});

test('FAILED surfaces Runway\'s failure reason', async () => {
  const runway = fakeRunway({ states: [{ status: 'RUNNING' }, { status: 'FAILED', failure: 'Content moderation: the input image was flagged.' }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), /failed on Runway: Content moderation: the input image was flagged\./);
});

test('FAILED says exactly which generation failed, with the code and task id', async () => {
  const runway = fakeRunway({ states: [{ status: 'FAILED', failure: 'Bad input', failureCode: 'INPUT_PREPROCESSING.SAFETY.INPUT.IMAGE' }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), (error: Error) => {
    assert.equal(error.message, 'Runway Seedance 2.5 image-to-video (720p, 5 s) failed on Runway: Bad input [INPUT_PREPROCESSING.SAFETY.INPUT.IMAGE] (task task-0001).');
    return true;
  });
});

test('status lines describe the task, not Ruby', async () => {
  const runway = fakeRunway({ states: [{ status: 'PENDING' }, { status: 'THROTTLED' }, { status: 'SUCCEEDED', output: ['https://cdn.example.com/x.mp4'] }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const statuses: string[] = [];
  await drive(generateVideoWithRunway({ ...SEEDANCE, startImage: undefined, draft: true, onStatus: (message) => statuses.push(message) }));
  assert.deepEqual(statuses, [
    'Runway Seedance 2.5 text-to-video (draft 480p, 5 s): queued…',
    'Runway Seedance 2.5 text-to-video (draft 480p, 5 s): waiting for a free Runway slot…',
  ]);
});

test('CANCELLED and a failed enhancement name the operation', async () => {
  const cancelled = fakeRunway({ states: [{ status: 'CANCELLED' }] });
  mock.method(globalThis, 'fetch', cancelled.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), { message: 'Runway Seedance 2.5 image-to-video (720p, 5 s) was cancelled on Runway (task task-0001).' });
  const enhance = fakeRunway({ submit: json(200, { id: 'enh-9' }), states: [{ status: 'FAILED', failure: 'Draft expired.' }] });
  mock.method(globalThis, 'fetch', enhance.fetchMock);
  await assert.rejects(drive(enhanceRunwaySeedanceDraft('draft-task-7', 5)), { message: 'Runway Seedance 2.5 draft enhancement to 1080p (5 s, draft task draft-task-7) failed on Runway: Draft expired. (task enh-9).' });
});

test('HTTP 400 with an error body is reported and nothing is polled', async () => {
  const runway = fakeRunway({ submit: json(400, { error: 'Invalid ratio for this model.' }) });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), /^Error: Runway Seedance 2\.5 image-to-video \(720p, 5 s\) was not started\. Runway API error: Invalid ratio for this model\./);
  assert.equal(runway.polls(), 0);
  mock.method(globalThis, 'fetch', fakeRunway({ submit: json(400, { error: { message: 'Not known here.' } }) }).fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), /Runway API error: Not known here\./);
});

test('a task that never finishes times out', async () => {
  const runway = fakeRunway({ states: [{ status: 'RUNNING' }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), (error: Error) => {
    assert.match(error.message, /^Runway Seedance 2\.5 image-to-video \(720p, 5 s\) did not finish within 20 min \(last status: running, task task-0001\)\. It may still finish on Runway/);
    assert.doesNotMatch(error.message, /HDR|Ruby/);
    return true;
  });
  assert.equal(runway.polls(), 240, '240 checks, 5 s apart (20 minutes)');
});

test('no API key: refused before any request', async () => {
  storage.clear();
  const runway = fakeRunway({});
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), /Runway API key missing/);
  assert.equal(runway.calls.length, 0);
});

test('an invalid request is refused before any request', async () => {
  const runway = fakeRunway({});
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway({ ...SEEDANCE, duration: 3 })), /duration must be 4–30 seconds/);
  assert.equal(runway.calls.length, 0);
});

test('losing contact with Runway while polling does not abandon a running task', async () => {
  const runway = fakeRunway({ states: [
    { status: 'RUNNING' },
    { network: true },
    { httpStatus: 503 },
    { httpStatus: 429 },
    { status: 'SUCCEEDED', output: ['https://cdn.example.com/out.mp4'] },
  ] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const statuses: string[] = [];
  const item = await drive(generateVideoWithRunway({ ...SEEDANCE, onStatus: (status) => statuses.push(status) }));
  assert.equal(item.url, 'https://cdn.example.com/out.mp4');
  assert.ok(statuses.some((status) => /lost contact with Runway/.test(status)));
});

test('a task Runway does not know ends the wait; an auth error leaves it to collect later', async () => {
  const gone = fakeRunway({ states: [{ httpStatus: 404 }] });
  mock.method(globalThis, 'fetch', gone.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), (error: Error) => {
    assert.ok(!(error instanceof RunwayTaskStillRunningError));
    assert.match(error.message, /Runway has no task task-0001/);
    return true;
  });
  mock.restoreAll();
  const denied = fakeRunway({ states: [{ httpStatus: 401 }] });
  mock.method(globalThis, 'fetch', denied.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), (error: Error) => {
    assert.ok(error instanceof RunwayTaskStillRunningError);
    assert.equal((error as RunwayTaskStillRunningError).taskId, 'task-0001');
    return true;
  });
});

test('a timeout keeps the task id so the result can be collected later', async () => {
  const runway = fakeRunway({ states: [{ network: true }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), (error: Error) => {
    assert.ok(error instanceof RunwayTaskStillRunningError);
    assert.match(error.message, /did not finish within 20 min \(last status: Runway not reachable, task task-0001\)/);
    return true;
  });
});

test('usage records what Runway charged when the task reports it, else the price table', async () => {
  const records: Array<{ model?: string; units: number; unitLabel: string }> = [];
  const unsubscribe = subscribeUsage((entry) => records.push(entry));
  try {
    const charged = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/out.mp4'], cost: { credits: 150 } }] });
    mock.method(globalThis, 'fetch', charged.fetchMock);
    await drive(generateVideoWithRunway(SEEDANCE));
    assert.deepEqual(records.map(({ model, units, unitLabel }) => ({ model, units, unitLabel })), [{ model: 'credits', units: 150, unitLabel: 'credit' }]);

    mock.restoreAll();
    records.length = 0;
    const unreported = fakeRunway({});
    mock.method(globalThis, 'fetch', unreported.fetchMock);
    await drive(generateVideoWithRunway(SEEDANCE));
    // No charge reported: the estimate in credits (minimums and per-image credits included).
    const expected = estimateRunwayVideoCost('seedance2_5', '720p', 5)!.credits;
    assert.deepEqual(records.map(({ model, units, unitLabel }) => ({ model, units, unitLabel })), [{ model: 'credits', units: expected, unitLabel: 'credit' }]);
  } finally {
    unsubscribe();
  }
});

test('the task id is reported as soon as Runway accepts it, and a task can be collected later', async () => {
  const runway = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/draft.mp4'], cost: { credits: 100 } }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const started: Array<{ taskId: string; label: string }> = [];
  await drive(generateVideoWithRunway({ ...SEEDANCE, draft: true, onTaskStarted: (task) => started.push(task) }));
  assert.deepEqual(started, [{ taskId: 'task-0001', label: 'Runway Seedance 2.5 image-to-video (draft 480p, 5 s)' }]);

  const collected = await drive(collectRunwayTask({ taskId: 'task-0001', kind: 'video', label: started[0].label, startedAt: '2026-12-09T10:00:00.000Z', duration: 5, model: 'seedance2_5', draft: true }));
  assert.equal(collected.url, 'https://cdn.example.com/draft.mp4');
  assert.equal(runwayDraftTaskId(collected), 'task-0001', 'a collected draft is still recognised as a draft');
  const enhanced = await drive(collectRunwayTask({ taskId: 'task-0002', kind: 'draft-enhance', label: 'enhance', startedAt: '2026-12-09T10:00:00.000Z', duration: 5, draftTaskId: 'task-0001' }));
  assert.match(enhanced.id, /^runway-seedance25-enhanced-task-0002$/);
});

test('Collect without a Runway key ends at once and keeps the task (review #11)', async () => {
  storage.delete('runway_api_key');
  const runway = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/out.mp4'] }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const statuses: string[] = [];
  await assert.rejects(drive(collectRunwayTask({ taskId: 'task-7', kind: 'video', label: 'Seedance', startedAt: '2026-12-09T10:00:00.000Z', duration: 5 }, (status) => statuses.push(status))), (error: Error) => {
    assert.ok(error instanceof RunwayTaskStillRunningError, 'kept to collect once the key is added');
    assert.match(error.message, /API key/);
    return true;
  });
  assert.deepEqual(statuses.filter((status) => /lost contact/.test(status)), [], 'no 20-minute retry loop');
});

test('an unexpected non-network error while polling is not retried for 20 minutes', async () => {
  const runway = fakeRunway({ states: [{ status: 'RUNNING' }] });
  mock.method(globalThis, 'fetch', async () => { throw new RangeError('bad state'); });
  const statuses: string[] = [];
  await assert.rejects(drive(collectRunwayTask({ taskId: 'task-8', kind: 'video', label: 'Seedance', startedAt: '2026-12-09T10:00:00.000Z', duration: 5 }, (status) => statuses.push(status))), RunwayTaskStillRunningError);
  assert.deepEqual(statuses.filter((status) => /lost contact/.test(status)), []);
  void runway;
});

test('credits Runway charges for a failed or cancelled task are recorded (review #12)', async () => {
  const records: Array<{ model?: string; units: number; unitLabel: string; kind: string }> = [];
  const unsubscribe = subscribeUsage((entry) => records.push(entry));
  try {
    const failed = fakeRunway({ states: [{ status: 'FAILED', failure: 'moderation', cost: { credits: 40 } }] });
    mock.method(globalThis, 'fetch', failed.fetchMock);
    await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), /failed on Runway/);
    mock.restoreAll();
    const cancelled = fakeRunway({ states: [{ status: 'CANCELLED', cost: { credits: 0 } }] });
    mock.method(globalThis, 'fetch', cancelled.fetchMock);
    await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), /cancelled/);
    assert.deepEqual(records.map(({ model, units, unitLabel, kind }) => ({ model, units, unitLabel, kind })), [{ model: 'credits', units: 40, unitLabel: 'credit', kind: 'video' }], 'charged failure recorded; a free cancel is not');
  } finally {
    unsubscribe();
  }
});

// Review 4, L5: only a refused or never-sent request is certainly "not started".
test('a POST that may have reached Runway does not claim the task was not started', async () => {
  const cases: Array<[string, Response | (() => never)]> = [
    ['503', json(503, { error: 'Service unavailable' })],
    ['504', json(504, { error: 'Gateway timeout' })],
    ['unreadable 200', new Response('<html>oops', { status: 200 })],
    ['network', () => { throw new TypeError('Failed to fetch'); }],
  ];
  for (const [name, submit] of cases) {
    const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/image_to_video') && init?.method === 'POST') {
        if (typeof submit === 'function') submit();
        return submit as Response;
      }
      throw new Error(`unexpected ${String(input)}`);
    };
    mock.method(globalThis, 'fetch', fetchMock);
    await assert.rejects(drive(generateVideoWithRunway(SEEDANCE)), (error: Error) => {
      assert.doesNotMatch(error.message, /was not started/, name);
      assert.match(error.message, /may have started and been charged.*Runway developer portal/, name);
      return true;
    });
    mock.restoreAll();
  }
});

test('runwaySubmitMayHaveStarted: refused and never-sent requests are certainly not started', () => {
  assert.equal(runwaySubmitMayHaveStarted(new RunwayHttpError('bad', 400)), false);
  assert.equal(runwaySubmitMayHaveStarted(new RunwayHttpError('limit', 429)), false);
  assert.equal(runwaySubmitMayHaveStarted(new RunwayHttpError('timeout', 408)), true);
  assert.equal(runwaySubmitMayHaveStarted(new Error('Runway API key missing. Add it in Settings to use Runway.')), false);
  assert.equal(runwaySubmitMayHaveStarted(Object.assign(new Error('aborted'), { name: 'AbortError' })), true);
});

test('a speech task the app does not keep does not send the user to Collect (review 6, L8)', async () => {
  const runway = fakeRunway({ states: [{ status: 'RUNNING' }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  await assert.rejects(drive(generateSpeechWithRunway({ model: 'eleven_v4', promptText: 'Hello', voice: { type: 'runway-preset', presetId: 'x' } })), (error: Error) => {
    assert.match(error.message, /did not finish within .*check task task-0001 in your Runway dashboard before running it again/);
    assert.doesNotMatch(error.message, /Collect/);
    return true;
  });
});

test('a Runway image task is kept in the task list until it delivers, and kept to collect when the wait ends (#35)', async () => {
  const events: ProviderJobEvent[] = [];
  const unsubscribe = providerJobs.subscribe((event) => events.push(event));
  try {
    const delivered = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/out.png'], cost: { credits: 5 } }] });
    mock.method(globalThis, 'fetch', delivered.fetchMock);
    const item = await drive(generateImageWithRunway({ model: 'gen4-image-runway', prompt: 'A pier at night.', aspectRatio: '16:9', size: '1K' }));
    assert.equal(item.type, 'image');
    assert.equal(events[0].type, 'started');
    const started = (events[0] as Extract<ProviderJobEvent, { type: 'started' }>).task;
    assert.deepEqual({ taskId: started.taskId, kind: started.kind, provider: started.provider, model: started.model }, { taskId: 'task-0001', kind: 'image', provider: 'runway', model: 'gen4_image' });
    assert.deepEqual({ ...events[1], scope: undefined }, { type: 'ended', taskId: 'task-0001', kept: false, scope: undefined }, 'delivered: dropped from the list');

    mock.restoreAll();
    events.length = 0;
    const lost = fakeRunway({ states: [{ network: true }] });
    mock.method(globalThis, 'fetch', lost.fetchMock);
    await assert.rejects(drive(generateImageWithRunway({ model: 'gen4-image-runway', prompt: 'A pier at night.', aspectRatio: '16:9', size: '1K' })), (error: Error) => {
      assert.ok(error instanceof RunwayTaskStillRunningError);
      assert.match(error.message, /collect it later \(Collect, in Images; the image goes to the Library\)/);
      return true;
    });
    assert.deepEqual({ ...events.at(-1), scope: undefined }, { type: 'ended', taskId: 'task-0001', kept: true, scope: undefined }, 'the wait ran out: kept to collect');

    mock.restoreAll();
    const failed = fakeRunway({ states: [{ status: 'FAILED', failure: 'bad prompt' }] });
    mock.method(globalThis, 'fetch', failed.fetchMock);
    await assert.rejects(drive(generateImageWithRunway({ model: 'gen4-image-runway', prompt: 'A pier at night.', aspectRatio: '16:9', size: '1K' })), /failed on Runway/);
    assert.deepEqual({ ...events.at(-1), scope: undefined }, { type: 'ended', taskId: 'task-0001', kept: false, scope: undefined }, 'a failed task has nothing to collect');
  } finally {
    unsubscribe();
  }
});

test('Collect on a Runway image task returns the image (#35)', async () => {
  const runway = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/late.png'], cost: { credits: 8 } }] });
  mock.method(globalThis, 'fetch', runway.fetchMock);
  const item = await drive(collectRunwayTask({ taskId: 'img-9', kind: 'image', label: 'Runway Gen-4 Image image (1080p, 1920:1080)', startedAt: '2026-12-15T10:00:00Z', duration: 0, model: 'gen4_image' }));
  assert.deepEqual({ id: item.id, type: item.type, url: item.url, source: item.source }, { id: 'runway-gen4image-img-9', type: 'image', url: 'https://cdn.example.com/late.png', source: 'generated' });
  assert.match(item.name, /\.png$/);
});

test('image task events carry the project the job was started in; Collect records the estimate when Runway reports no charge (#35 review)', async () => {
  const events: ProviderJobEvent[] = [];
  const unsubscribe = providerJobs.subscribe((event) => events.push(event));
  let session = 3;
  providerJobs.setScope(() => session);
  const records: Array<{ units: number; note?: string }> = [];
  const stopUsage = subscribeUsage((entry) => records.push(entry));
  try {
    const runway = fakeRunway({ states: [{ status: 'RUNNING' }, { status: 'SUCCEEDED', output: ['https://cdn.example.com/out.png'] }] });
    mock.method(globalThis, 'fetch', runway.fetchMock);
    const pending = generateImageWithRunway({ model: 'gen4-image-runway', prompt: 'A pier at night.', aspectRatio: '16:9', size: '1K' });
    session = 4; // another project opened while it ran
    await drive(pending);
    assert.deepEqual(events.map((event) => event.scope), [3, 3], 'both events belong to the project it was started in');
    const started = (events[0] as Extract<ProviderJobEvent, { type: 'started' }>).task;
    assert.equal(started.estimatedCredits, 5, 'Gen-4 Image 720p: 5 credits');

    mock.restoreAll();
    records.length = 0;
    const late = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/late.png'] }] });
    mock.method(globalThis, 'fetch', late.fetchMock);
    const item = await drive(collectRunwayTask({ ...started, taskId: 'img-2' }));
    assert.equal(item.generatedBy, 'Gen-4 Image (Runway)', 'the label of the model, not the text in the file');
    assert.deepEqual(records.map((entry) => entry.units), [5]);
  } finally {
    providerJobs.setScope(() => undefined);
    stopUsage();
    unsubscribe();
  }
});

test('collecting the same image task again in one run does not record its cost twice (#35 review)', async () => {
  const records: number[] = [];
  const stop = subscribeUsage((entry) => records.push(entry.units));
  try {
    const pending = { taskId: 'img-twice', kind: 'image' as const, label: 'Runway Gen-4 Image image', startedAt: '2026-12-15T10:00:00Z', duration: 0, model: 'gen4_image', estimatedCredits: 5 };
    const runway = fakeRunway({ states: [{ status: 'SUCCEEDED', output: ['https://cdn.example.com/x.png'], cost: { credits: 5 } }] });
    mock.method(globalThis, 'fetch', runway.fetchMock);
    await drive(collectRunwayTask(pending));
    await drive(collectRunwayTask(pending));
    assert.deepEqual(records, [5]);
  } finally {
    stop();
  }
});

test('a video too large for the request of Ruby is put in the store of Runway first, without the key (#284)', async () => {
  const sent: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
  const answers: Record<string, unknown> = {
    '/v1/uploads': { uploadUrl: 'https://store.example.com/', fields: { key: 'k1', policy: 'p' }, runwayUri: 'runway://abc' },
    '/v1/video_to_hdr': { id: 'task-hdr' },
  };
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    sent.push({ url: url.href, headers: (init.headers ?? {}) as Record<string, string>, body: init.body });
    if (url.hostname === 'store.example.com') return new Response(null, { status: 204 });
    return json(200, answers[url.pathname]);
  }) as typeof fetch;
  const large = `data:video/mp4;codecs=avc1;base64,${'A'.repeat(5_242_880)}`;
  assert.equal(await submitRunwayRubyJob({ videoUri: large, sourceName: 'My secret film.mp4' }), 'task-hdr');
  assert.deepEqual(sent.map(({ url }) => url), ['https://api.dev.runwayml.com/v1/uploads', 'https://store.example.com/', 'https://api.dev.runwayml.com/v1/video_to_hdr']);
  assert.deepEqual(JSON.parse(String(sent[0].body)), { filename: 'video.mp4', type: 'ephemeral' });
  const form = sent[1].body as FormData;
  assert.deepEqual([...form.keys()], ['key', 'policy', 'file'], 'the file goes last');
  assert.deepEqual([(form.get('file') as File).type, (form.get('file') as File).size], ['video/mp4', 3_932_160]);
  assert.deepEqual(sent[1].headers, {});
  assert.equal(JSON.parse(String(sent[2].body)).videoUri, 'runway://abc');

  sent.length = 0;
  await submitRunwayRubyJob({ videoUri: 'data:video/mp4;base64,AAAA' });
  assert.equal(sent.length, 1, 'a small one goes inside the request');

  sent.length = 0;
  answers['/v1/uploads'] = { uploadUrl: 'https://api.dev.runwayml.com/v1/text_to_video', fields: {}, runwayUri: 'runway://abc' };
  await assert.rejects(submitRunwayRubyJob({ videoUri: large }), /Nothing was sent/);
  assert.equal(sent.length, 1);
});

test('nothing of a video leaves this computer when the result could not be kept, nor a private address of it (#284 review)', async () => {
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return json(200, {}); }) as typeof fetch;
  const large = `data:video/mp4;base64,${'A'.repeat(5_242_880)}`;
  providerJobs.setNowhereToKeep(() => 'This project has no folder.');
  try {
    await assert.rejects(submitRunwayRubyJob({ videoUri: large }), /no folder\. Nothing was sent/);
  } finally {
    providerJobs.setNowhereToKeep(() => null);
  }
  for (const videoUri of ['https://127.0.0.1:8443/clip.mp4', 'https://10.0.0.4/clip.mp4', 'https://files.example.com/reel.mp4?X-Amz-Signature=secret', 'runway://a b']) {
    await assert.rejects(submitRunwayRubyJob({ videoUri }), /Nothing was sent/, videoUri);
  }
  assert.equal(calls, 0);
  assert.equal(toRunwayVideoUri({ base64: 'AAAA', mimeType: 'video/webm;codecs=vp9' }), 'data:video/webm;base64,AAAA');
  assert.equal(toRunwayVideoUri({ base64: 'AAAA', mimeType: '' }), 'data:video/mp4;base64,AAAA');
});

test('a form of the store that is not one is refused (#284 review)', async () => {
  const large = `data:video/mp4;base64,${'A'.repeat(5_242_880)}`;
  for (const fields of [{ file: 'x' }, { key: 5 }, Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`f${index}`, 'x']))]) {
    const sent: string[] = [];
    globalThis.fetch = (async (input: string | URL) => { sent.push(String(input)); return json(200, { uploadUrl: 'https://store.example.com/', fields, runwayUri: 'runway://abc' }); }) as typeof fetch;
    await assert.rejects(submitRunwayRubyJob({ videoUri: large }), /does not know/);
    assert.equal(sent.length, 1);
  }
});
