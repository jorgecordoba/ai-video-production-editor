// Paid work is written down before it is sent, and what has no clear answer is never sent again (#118).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { alone, forItsProject, paidMedia } from './paidMedia.ts';
import { lostPaidJobs } from './lostPaidJobs.ts';
import { givenTaskId, mayHaveStarted, paidTaskEnder, PaidAnswerLostError, submitPaid, untilCollectableEnds, untilPaidTaskEnds, wasInputRefused } from './paidSubmit.ts';
import { runwayTasksInFlight } from '../utils/runwayPendingTasks.ts';
import { httpError, providerJobs, TaskStillRunningError } from './providerTasks.ts';

let log: string[] = [];
let answers: { begin?: () => unknown; accepted?: () => unknown } = {};
const scope = globalThis as any;
beforeEach(() => {
  log = [];
  answers = {};
  const note = (name: string) => async (payload: any) => { log.push([name, payload.state ?? payload.task?.taskId ?? payload.folderPath].filter(Boolean).join(' ')); return (answers as any)[name]?.() ?? { isNew: true }; };
  scope.window = { studioBackend: { paidJobs: { begin: note('begin'), accepted: note('accepted'), settle: note('settle'), taskEnded: async ({ taskId, isLeft }: { taskId: string; isLeft?: boolean }) => { log.push(`${isLeft ? 'left' : 'ended'} ${taskId}`); return { ok: true }; } } } };
  providerJobs.setFolder(() => '/film');
});
afterEach(() => { delete scope.window; providerJobs.setFolder(() => null); });

const work = { provider: 'fal', kind: 'video', label: 'fal · Kling' } as const;
const send = async () => { log.push('sent'); return { id: 't-1' }; };

test('the record comes first, and the task as soon as there is one', async () => {
  await submitPaid(work, send, ({ id }) => ({ taskId: id }));
  assert.deepEqual(log, ['begin /film', 'sent', 'accepted t-1']);
  log = [];
  await submitPaid(work, send);
  assert.deepEqual(log, ['begin /film', 'sent', 'settle done']);
});

test('nothing is sent when it cannot be written down, or was sent before', async () => {
  answers.begin = () => { throw new Error('The disk is full, so nothing was sent.'); };
  await assert.rejects(submitPaid(work, send), /nothing was sent/);
  answers.begin = () => ({ isNew: false });
  await assert.rejects(submitPaid(work, send), /sent before\. Nothing was sent now/);
  assert.ok(!log.includes('sent'));
});

test('nothing is sent without a place for the result, except what is of no project (#166)', async () => {
  providerJobs.setNowhereToKeep(() => 'No project is open.');
  try {
    await assert.rejects(submitPaid(work, send), /^Error: No project is open\. Nothing was sent\.$/);
    assert.deepEqual(log, []);
    await alone(async (atEnd) => { await submitPaid({ ...work, atEnd }, send); return []; });
    assert.ok(log.includes('sent'), 'the sample of a voice');
  } finally { providerJobs.setNowhereToKeep(() => null); }
});

test('a result that its Collect cannot fetch any more is waiting to be saved (#167)', () => {
  const before = Date.now() - 1;
  providerJobs.setScope(() => 7);
  try {
    providerJobs.emit({ type: 'ended', taskId: 't', kept: true, scope: 7 });
    providerJobs.emit({ type: 'ended', taskId: 't', kept: false, scope: 6 });
    assert.equal(paidMedia.isWaitingSince(before), false, 'one still to collect, and one of another project');
    providerJobs.emit({ type: 'ended', taskId: 't', kept: false, scope: 7 });
    assert.deepEqual([paidMedia.isWaitingSince(before), paidMedia.isWaitingSince(Date.now() + 1)], [true, false], 'and not hurried after a save that failed');
  } finally { providerJobs.setScope(() => undefined); }
});

test('a refusal says so; anything else may be paid, and is said', async () => {
  const fails = (message: string) => submitPaid(work, async () => { const status = Number(/\((\d+)\)/.exec(message)?.[1]); throw status ? httpError(message, status) : new Error(message); });
  await assert.rejects(fails('FAL Queue Error (429): slow down'), /^Error: FAL/);
  assert.equal(log.at(-1), 'settle failed');
  await assert.rejects(fails('FAL Queue Error (422): no'), /^Error: FAL Queue Error \(422\): no$/);
  assert.equal(log.at(-1), 'settle failed');
  for (const message of ['fetch failed', 'FAL Queue Error (500): oops', 'FAL Queue Error (408): slow', 'Unexpected end of JSON input']) {
    await assert.rejects(fails(message), /may have been accepted and charged, so it was not sent again\. Check your fal account/, message);
    assert.equal(log.at(-1), 'settle unknown');
  }
});

test('a job that was taken under a name that cannot be read is said to be paid', async () => {
  await assert.rejects(submitPaid(work, send, () => { throw new Error('odd id'); }), /odd id\)\. It may have been accepted and charged/);
  assert.equal(log.at(-1), 'settle unknown');
});

test('an answer that was paid is given even when it cannot be recorded', async () => {
  answers.accepted = () => { throw new Error('no'); };
  const { warn } = console;
  console.warn = () => {};
  try { assert.deepEqual(await submitPaid(work, send, ({ id }) => ({ taskId: id })), { id: 't-1' }); } finally { console.warn = warn; }
});

test('only a refusal of the request itself lets another form of it be sent', async () => {
  const refused = await submitPaid(work, async () => { throw httpError('FAL Queue Error (422): no', 422); }).catch((error) => error);
  assert.equal(wasInputRefused(refused), true);
  assert.equal(wasInputRefused(new Error('download failed (422)')), false, 'an error that came later');
  assert.equal(wasInputRefused(await submitPaid(work, async () => { throw httpError('(401): key', 401); }).catch((error) => error)), false);
  for (const lost of [new TypeError('connect failed (443)'), new Error('proxy: closed (422)')]) assert.equal(mayHaveStarted(lost), true, 'the number is of the connection');
  assert.equal(mayHaveStarted(new PaidAnswerLostError(work, 'x (422)')), true);
});

test('the end of a task is written, unless it waits in the project that was left', async () => {
  let session = 1;
  providerJobs.setScope(() => session);
  try {
    await untilPaidTaskEnds('t-1', async () => 'x');
    await assert.rejects(untilPaidTaskEnds('t-2', async () => { throw new Error('it failed there'); }));
    await assert.rejects(untilPaidTaskEnds('t-3', async () => { throw new TaskStillRunningError('slow', 't-3', 'runway'); }));
    const ended = paidTaskEnder();
    const waiting = untilPaidTaskEnds('t-5', async () => 'x');
    session = 2;
    ended('t-4');
    await waiting;
    assert.deepEqual(log, ['ended t-1', 'ended t-2', 'left t-3', 'ended t-5'], 'one that has no Collect waits nowhere');
  } finally { providerJobs.setScope(() => undefined); }
});

test('an answer that is lost is on the list of its project until the user checked it, and nothing else takes it off (#127)', async () => {
  const { paidJobs } = scope.window.studioBackend;
  const record = new Map<string, any>();
  paidJobs.begin = async (job: any) => { record.set(job.jobId, { ...job, state: 'sending' }); return { isNew: true }; };
  paidJobs.settle = async ({ jobId, state }: any) => { record.get(jobId).state = state; return {}; };
  paidJobs.open = async ({ folderPath }: any) => [...record.values()].filter((job) => job.folderPath === folderPath && !job.isChecked);
  paidJobs.checked = async ({ jobIds }: any) => { for (const id of jobIds) record.get(id).isChecked = true; return { ok: true }; };
  const wait = () => new Promise((resolve) => { setTimeout(resolve, 5); });
  const listed = () => lostPaidJobs.current().map((job) => `${job.label} ${job.state}`);
  await assert.rejects(submitPaid(work, async () => { throw new TypeError('cut'); }), PaidAnswerLostError);
  await wait();
  assert.deepEqual(listed(), ['fal · Kling unknown']);
  await assert.rejects(submitPaid({ ...work, label: 'refused' }, async () => { throw httpError('no (422)', 422); }));
  // One that is lost after its project was left waits for that project.
  await assert.rejects(submitPaid({ ...work, label: 'late' }, async () => { providerJobs.setFolder(() => '/other'); throw new TypeError('cut'); }));
  await wait();
  assert.deepEqual(listed(), []);
  providerJobs.setFolder(() => '/film');
  for (let time = 0; time < 3; time += 1) await lostPaidJobs.refresh();
  assert.deepEqual(listed(), ['fal · Kling unknown', 'late unknown']);
  await lostPaidJobs.checked(lostPaidJobs.current()[0].jobId);
  assert.deepEqual(listed(), ['late unknown']);
  // The answer for a project that was left meanwhile is not shown in this one.
  const reading = lostPaidJobs.refresh();
  providerJobs.setFolder(() => '/other');
  await lostPaidJobs.refresh();
  await reading;
  assert.deepEqual(listed(), []);
});

test('an image that can be collected goes to the list of its project only when the wait ends without it (#127)', async () => {
  const events: any[] = [];
  const stop = providerJobs.subscribe((event) => events.push(event));
  const task = { taskId: 't-1', provider: 'machgen', kind: 'image', label: 'x', startedAt: '', duration: 0 } as const;
  try {
    assert.equal(await untilCollectableEnds(task, async () => { assert.equal(runwayTasksInFlight.has('t-1'), true); return 'made'; }), 'made');
    assert.deepEqual([events.splice(0), log.splice(0)], [[{ type: 'ended', taskId: 't-1', kept: false }], ['ended t-1']]);
    await assert.rejects(untilCollectableEnds(task, async () => { throw new TaskStillRunningError('slow', 't-1', 'machgen'); }));
    assert.deepEqual([events.map(({ type, kept }) => `${type} ${kept}`), log], [['started undefined', 'ended true'], []]);
    assert.equal(runwayTasksInFlight.has('t-1'), false);
  } finally { stop(); }
});

test('a request is of the project it was asked for, also when another one is open by the time it leaves (#127)', async () => {
  const folders: unknown[] = [];
  scope.window.studioBackend.paidJobs.begin = async (job: any) => { folders.push(job.folderPath); return { isNew: true }; };
  let session = 1;
  providerJobs.setScope(() => session);
  providerJobs.setFolder((of) => ((of ?? session) === 1 ? '/film' : '/other'));
  try {
    await forItsProject(async (atEnd) => { session = 2; await submitPaid({ ...work, atEnd }, async () => 'x'); return [] as any[]; });
    await submitPaid({ ...work, scope: 1 }, async () => 'x');
    await submitPaid(work, async () => 'x');
    assert.deepEqual(folders, ['/film', '/film', '/other']);
  } finally { providerJobs.setScope(() => undefined); }
});

test('work that was taken without a number for its task may be paid', async () => {
  await assert.rejects(submitPaid(work, async () => ({}), (answer: any) => ({ taskId: givenTaskId(answer.id) })), PaidAnswerLostError);
  assert.match(log.at(-1)!, /unknown/);
});
