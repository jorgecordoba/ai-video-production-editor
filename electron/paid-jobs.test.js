const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createPaidJobs } = require('./paid-jobs');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-paid-jobs-')));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
let count = 0;
const makeFolder = () => { const folder = path.join(root, `d${++count}`); fs.mkdirSync(folder); return folder; };
const job = (jobId, more) => ({ jobId, provider: 'fal', label: 'fal · Kling', kind: 'video', model: 'fal-ai/kling', ...more });
const JOB = 'job-0001';

/** Another copy of the app, over the same data folder: it sends one paid request, and dies when told to. */
const CHILD = `
const { createPaidJobs } = require(${JSON.stringify(path.join(__dirname, 'paid-jobs.js'))});
const { once } = require('node:events');
const [dataFolder, folderPath, dieAfter] = process.argv.slice(1);
const jobs = createPaidJobs({ dataFolder });
const send = async () => {
  process.send('request');
  const [taskId] = await once(process, 'message');
  return { task: { taskId, provider: 'fal', kind: 'video', label: 'fal · Kling', startedAt: '2026-12-28T10:00:00Z', duration: 5 } };
};
jobs.submitOnce({ jobId: '${JOB}', provider: 'fal', label: 'fal · Kling', kind: 'video', folderPath }, send).then((state) => {
  console.log(JSON.stringify(state));
  if (dieAfter === 'accepted') process.kill(process.pid, 'SIGKILL');
  process.disconnect();
});`;
/** `provider` counts what it is asked for; its `answer` gets the copy that asked. Not over HTTP: a test process may only call its own servers. */
const runCopy = (provider, args) => {
  const child = spawn(process.execPath, ['-e', CHILD, ...args], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
  const out = [];
  child.stdout.on('data', (data) => out.push(data));
  child.on('message', () => { provider.requests += 1; provider.answer(child); });
  return { child, ended: once(child, 'close').then(() => Buffer.concat(out).toString()) };
};

test('the app is killed while it sends: nothing is sent again, and the user can be told', async () => {
  const [dataFolder, folderPath] = [makeFolder(), makeFolder()];
  let arrived;
  const asked = new Promise((resolve) => { arrived = resolve; });
  const provider = { requests: 0, answer: () => arrived('asked') }; // never answers
  const first = runCopy(provider, [dataFolder, folderPath]);
  assert.equal(await Promise.race([asked, first.ended]), 'asked');
  first.child.kill('SIGKILL');
  await first.ended;
  const again = JSON.parse(await runCopy(provider, [dataFolder, folderPath]).ended);
  assert.equal(again.state, 'unknown');
  assert.equal(provider.requests, 1);
  const jobs = createPaidJobs({ dataFolder });
  assert.deepEqual((await jobs.openOf(folderPath)).map(({ jobId, state, label }) => ({ jobId, state, label })), [{ jobId: JOB, state: 'unknown', label: 'fal · Kling' }]);
  await jobs.clean();
  assert.equal((await createPaidJobs({ dataFolder }).openOf(folderPath)).length, 1, 'until the user says that it was checked');
  await jobs.checked([JOB]);
  assert.deepEqual(await jobs.openOf(folderPath), []);
  assert.equal((await jobs.get(JOB)).state, 'unknown', 'and still not known');
});

test('the app is killed after the provider took the job: its task is there to collect, and nothing is sent again', async () => {
  const [dataFolder, folderPath] = [makeFolder(), makeFolder()];
  const provider = { requests: 0, answer: (child) => child.send('task-1') };
  await runCopy(provider, [dataFolder, folderPath, 'accepted']).ended;
  const again = JSON.parse(await runCopy(provider, [dataFolder, folderPath]).ended);
  assert.deepEqual([again.state, again.task.taskId, provider.requests], ['running', 'task-1', 1]);
  const jobs = createPaidJobs({ dataFolder });
  assert.deepEqual((await jobs.openOf(folderPath)).map((entry) => entry.task.taskId), ['task-1']);
  assert.deepEqual(await jobs.openOf(makeFolder()), [], 'of its project only');
  await jobs.taskEnded('another');
  assert.equal((await jobs.openOf(folderPath)).length, 1, 'until its own end');
  await jobs.taskEnded('task-1');
  assert.deepEqual(await jobs.openOf(folderPath), []);
});

test('a request leaves the server once, also after a restart, and again only when it was refused (#127)', async () => {
  const dataFolder = makeFolder();
  const jobs = createPaidJobs({ dataFolder });
  await assert.rejects(jobs.leave(JOB), /not recorded/);
  await jobs.begin(job(JOB));
  assert.deepEqual(await Promise.all([jobs.leave(JOB), jobs.leave(JOB), jobs.leave(JOB)]), [true, false, false]);
  await jobs.refused(JOB);
  assert.deepEqual([await jobs.leave(JOB), await jobs.leave(JOB)], [true, false]);
  assert.equal(await createPaidJobs({ dataFolder }).leave(JOB), false, 'after a restart');
  await jobs.begin(job('job-0002'));
  assert.equal(await createPaidJobs({ dataFolder }).leave('job-0002'), false, 'one of an earlier run, which may have left');
  await jobs.lose(JOB);
  await jobs.refused(JOB);
  assert.deepEqual([(await jobs.get(JOB)).state, await jobs.leave(JOB)], ['unknown', false], 'what was lost stays so');
});

test('two at once with one id send one request', async () => {
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  let sent = 0;
  const send = async () => { sent += 1; await new Promise((resolve) => { setTimeout(resolve, 20); }); return { answer: { image: 'x' } }; };
  const states = await Promise.all([jobs.submitOnce(job(JOB), send), jobs.submitOnce(job(JOB), send)]);
  assert.equal(sent, 1);
  assert.deepEqual(states.map(({ state }) => state).sort(), ['done', 'sending']);
  assert.equal((await jobs.submitOnce(job(JOB), send)).state, 'done');
  assert.equal(sent, 1);
});

test('only a refusal means that nothing began', async () => {
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  const cases = [[401, 'failed'], [422, 'failed'], [429, 'failed'], [408, 'unknown'], [500, 'unknown'], [503, 'unknown'], [undefined, 'unknown']];
  for (const [index, [status, state]] of cases.entries()) {
    const answer = await jobs.submitOnce(job(`job-000${index}`), async () => { throw Object.assign(new Error('it broke'), { status }); });
    assert.deepEqual([answer.state, answer.error], [state, 'it broke'], String(status));
  }
});

test('one that asks again while the first is being written is not told that it was lost', async () => {
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  const answers = await Promise.all(Array.from({ length: 5 }, () => jobs.begin(job(JOB))));
  assert.deepEqual(answers.map(({ isNew, job: { state } }) => `${isNew} ${state}`), ['true sending', ...Array(4).fill('false sending')]);
});

test('a task that cannot be collected is told by its id when the page goes away before its end', async () => {
  const folderPath = makeFolder();
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  for (const [jobId, taskId] of [['job-gone', 'veo-1'], ['job-here', 'veo-2']]) {
    await jobs.begin(job(jobId, { folderPath }));
    assert.equal((await jobs.accepted({ jobId, task: { taskId }, isCollectable: false })).state, 'sending');
  }
  assert.deepEqual(await jobs.openOf(folderPath), [], 'somebody waits for them');
  assert.deepEqual(await jobs.taskEnded('veo-2'), ['job-here']);
  await jobs.lose('job-gone');
  await jobs.lose('job-here');
  assert.deepEqual((await jobs.openOf(folderPath)).map(({ state, task }) => `${state} ${task.taskId}`), ['unknown veo-1']);
  await jobs.checked(['not-recorded', '../x', 'job-gone']);
  assert.deepEqual(await jobs.openOf(folderPath), [], 'one that is not there does not stop the others');
});

test('an unanswered request whose project was renamed, or had no folder, is told in the next one that opens', async () => {
  const [before, other] = [makeFolder(), makeFolder()];
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  await jobs.begin(job('job-moved', { folderPath: before }));
  await jobs.begin(job('job-alone'));
  for (const jobId of ['job-moved', 'job-alone']) await jobs.lose(jobId);
  for (const folder of [other, '']) assert.deepEqual((await jobs.openOf(folder)).map(({ jobId }) => jobId), ['job-alone']);
  fs.renameSync(before, `${before}-renamed`);
  assert.equal((await jobs.openOf(other)).length, 2);
});

test('no words of a provider are kept, and an answer that nobody saw is said later', async () => {
  const [dataFolder, folderPath] = [makeFolder(), makeFolder()];
  const jobs = createPaidJobs({ dataFolder });
  await jobs.submitOnce(job(JOB, { folderPath }), async () => { throw new Error('Incorrect key sk-secret'); });
  assert.ok(!fs.readFileSync(path.join(dataFolder, 'paid-jobs', `${JOB}.json`), 'utf8').includes('secret'));
  assert.equal((await jobs.openOf(folderPath)).length, 1);
  await jobs.begin(job('job-0002', { folderPath }));
  await jobs.settle({ jobId: 'job-0002', state: 'unknown' });
  assert.equal((await jobs.openOf(folderPath)).length, 2);
  // An earlier version said it once, and did not ask for more.
  const file = path.join(dataFolder, 'paid-jobs', 'job-0002.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), isSeen: true }));
  assert.equal((await jobs.openOf(folderPath)).length, 1);
});

test('without its record nothing is sent', async () => {
  const dataFolder = makeFolder();
  fs.writeFileSync(path.join(dataFolder, 'paid-jobs'), 'a file in the way');
  const jobs = createPaidJobs({ dataFolder });
  await assert.rejects(jobs.submitOnce(job(JOB), () => assert.fail('sent')));
  for (const jobId of ['../../x', '', 'a', undefined, 'x'.repeat(65)]) await assert.rejects(jobs.begin(job(jobId)), /Not the id/);
});

test('a record cut short by a crash counts as sent, and one that ended does not change', async () => {
  const dataFolder = makeFolder();
  const jobs = createPaidJobs({ dataFolder });
  await jobs.begin(job(JOB));
  fs.writeFileSync(path.join(dataFolder, 'paid-jobs', `${JOB}.json`), '{"jobId":');
  assert.equal((await jobs.submitOnce(job(JOB), () => assert.fail('sent'))).state, 'unknown');
  await jobs.begin(job('job-0002'));
  await jobs.settle({ jobId: 'job-0002', state: 'failed' });
  assert.equal((await jobs.accepted({ jobId: 'job-0002', task: { taskId: 't' } })).state, 'failed');
  assert.equal((await jobs.lose('job-0002')).state, 'failed');
  await assert.rejects(jobs.settle({ jobId: 'job-0003', state: 'done' }), /not recorded/);
});

test('the page goes away while it sends: the answer is lost, unless it still comes', async () => {
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  await jobs.begin(job(JOB));
  assert.equal((await jobs.get(JOB)).state, 'sending');
  assert.equal((await jobs.lose(JOB)).state, 'unknown');
  assert.equal((await jobs.accepted({ jobId: JOB, task: { taskId: 't-1', prompt: 'not kept' } })).state, 'running');
  assert.deepEqual((await jobs.get(JOB)).task, { taskId: 't-1' });
  await jobs.taskEnded('t-1');
  assert.equal((await jobs.get(JOB)).state, 'done');
});

test('what is over goes after a month, and what may be paid stays', async () => {
  let time = 1_000_000;
  const dataFolder = makeFolder();
  const folderPath = makeFolder();
  const jobs = createPaidJobs({ dataFolder, now: () => time });
  for (const jobId of ['job-done', 'job-runs', 'job-lost']) await jobs.begin(job(jobId, { folderPath }));
  await jobs.settle({ jobId: 'job-done', state: 'done' });
  await jobs.accepted({ jobId: 'job-runs', task: { taskId: 't' } });
  await jobs.lose('job-lost');
  time += 31 * 24 * 60 * 60 * 1000;
  await jobs.clean();
  assert.equal(await jobs.get('job-done'), null);
  assert.deepEqual((await jobs.openOf(folderPath)).map(({ jobId }) => jobId).sort(), ['job-lost', 'job-runs']);
});

test('a task the app stopped waiting for is said, and one of a project that is gone says which (#127)', async () => {
  const jobs = createPaidJobs({ dataFolder: makeFolder() });
  const [folderPath, gone] = [makeFolder(), makeFolder()];
  await jobs.begin(job(JOB, { folderPath: gone }));
  await jobs.accepted({ jobId: JOB, task: { taskId: 't-1' }, isCollectable: false });
  await jobs.begin(job('job-0002', { folderPath }));
  await jobs.accepted({ jobId: 'job-0002', task: { taskId: 't-2' } });
  assert.deepEqual(await jobs.taskLeft('t-1'), [JOB]);
  assert.deepEqual(await jobs.taskLeft('t-2'), [], 'this one has a Collect');
  assert.deepEqual((await jobs.openOf(gone)).map(({ state, otherFolder }) => [state, otherFolder]), [['unknown', undefined]]);
  fs.rmSync(gone, { recursive: true });
  assert.deepEqual((await jobs.openOf(folderPath)).map(({ state, otherFolder }) => [state, otherFolder]).sort(), [['running', undefined], ['unknown', gone]]);
});
