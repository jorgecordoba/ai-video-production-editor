// Paid work is written down before it is sent, and what has no clear answer is never sent again (#118).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { lostPaidJobsMessage, mayHaveStarted, paidTaskEnder, PaidAnswerLostError, submitPaid, untilPaidTaskEnds, wasInputRefused } from './paidSubmit.ts';
import { httpError, providerJobs, TaskStillRunningError } from './providerTasks.ts';

let log: string[] = [];
let answers: { begin?: () => unknown; accepted?: () => unknown } = {};
const scope = globalThis as any;
beforeEach(() => {
  log = [];
  answers = {};
  const note = (name: string) => async (payload: any) => { log.push([name, payload.state ?? payload.task?.taskId ?? payload.folderPath].filter(Boolean).join(' ')); return (answers as any)[name]?.() ?? { isNew: true }; };
  scope.window = { electron: { paidJobs: { begin: note('begin'), accepted: note('accepted'), settle: note('settle'), taskEnded: async ({ taskId }: { taskId: string }) => { log.push(`ended ${taskId}`); return { ok: true }; } } } };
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
    assert.deepEqual(log, ['ended t-1', 'ended t-2', 'ended t-5'], 'one that has no Collect waits nowhere');
  } finally { providerJobs.setScope(() => undefined); }
});

test('what the user reads when a project opens', () => {
  assert.match(lostPaidJobsMessage([{ jobId: 'a', state: 'unknown', label: 'fal · Kling' }]), /^A paid request was not finished when the app closed, and the result did not arrive: fal · Kling\. It may have been charged\./);
  assert.match(lostPaidJobsMessage([{ jobId: 'a', state: 'unknown', label: 'Google Veo', task: { taskId: 'operations/7' } as any }]), /Google Veo \(its number there is operations\/7\)/);
  assert.match(lostPaidJobsMessage(Array.from({ length: 7 }, (_, index) => ({ jobId: String(index), state: 'unknown' as const, label: `n${index}` }))), /^7 paid requests.*n4 and 2 more/);
});

test('an answer lost after its project was left is said by that project', async () => {
  let session = 1;
  providerJobs.setScope(() => session);
  const seen: unknown[] = [];
  const { paidJobs } = (globalThis as any).window.electron;
  const { settle } = paidJobs;
  paidJobs.settle = async (end: { isSeen?: boolean }) => { seen.push(end.isSeen); return {}; };
  try {
    await assert.rejects(submitPaid(work, async () => { throw new TypeError('cut'); }));
    await assert.rejects(submitPaid(work, async () => { session = 2; throw new TypeError('cut'); }));
    assert.deepEqual(seen, [true, false]);
  } finally { paidJobs.settle = settle; providerJobs.setScope(() => undefined); }
});
