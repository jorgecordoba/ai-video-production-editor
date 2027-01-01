/**
 * The record of paid work (#118): one small file per request in the data folder, written before the request leaves and
 * again as soon as the provider gives its task id. A closed tab, a crash or a restart then never loses a paid task, and
 * never makes the app send one again:
 *
 * sending → running (accepted, the provider works on it) → done | failed
 * sending → unknown: it was sent and no answer came. It may be paid, so only the user sends it again.
 *
 * Only the user takes an `unknown` one off the list (#127): `checked`, or its result arrives.
 *
 * A task that the app cannot collect later stays `sending`, with its id, until its result is here: if the page goes away
 * the user is told. The end of every task is written with `taskEnded`, whatever the lists of the projects say.
 *
 * It holds no prompt, no key, no media and no text of a provider (some repeat part of the key in their errors).
 */
const { messageOfError } = require('./disk-errors');
const fs = require('fs/promises');
const { constants } = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { hostOfPath } = require('./file-access');

const FOLDER = 'paid-jobs';
const JOB_ID = /^[A-Za-z0-9-]{8,64}$/;
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Another copy of the app with the same data folder: longer than any provider takes to answer. */
const OTHER_PROCESS_MS = 60 * 60 * 1000;
/** Many more than anybody has open. */
const MOST_BROUGHT = 5000;
const ENDED = new Set(['done', 'failed']);
const TASK_FIELDS = ['taskId', 'provider', 'statusUrl', 'responseUrl', 'kind', 'label', 'startedAt', 'duration', 'model', 'draft', 'draftTaskId', 'estimatedCredits', 'shot', 'silent', 'clipSeconds'];

const text = (value, most = 300) => (typeof value === 'string' && value ? value.slice(0, most) : undefined);
const taskOf = (task) => {
  if (!task || typeof task !== 'object' || typeof task.taskId !== 'string' || !task.taskId || task.taskId.length > 500) throw new Error('A task needs its id.');
  return Object.fromEntries(TASK_FIELDS.filter((name) => ['string', 'number', 'boolean'].includes(typeof task[name])).map((name) => [name, typeof task[name] === 'string' ? task[name].slice(0, 2000) : task[name]]));
};

/** The provider said no: nothing runs there. Anything else (no answer, a timeout, a server error) may have been accepted. */
const wasRefused = (error) => {
  const status = Number(error?.status);
  return status >= 400 && status < 500 && status !== 408;
};

const isAlive = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; } };

const createPaidJobs = ({ dataFolder, now = Date.now }) => {
  const folder = path.join(dataFolder, FOLDER);
  /** This run of the app: what an earlier one was sending got no answer. */
  const run = randomUUID();
  const live = new Set();
  const turns = new Map();
  /** Ended ones, which nothing changes any more: not read again. */
  const over = new Set();
  const fileOf = (jobId) => {
    if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) throw new Error('Not the id of a paid job.');
    return path.join(folder, `${jobId}.json`);
  };
  /** On the disk, not only on its way there, when this ends. */
  const write = async (file, job, flag) => {
    const handle = await fs.open(file, flag, 0o600);
    try {
      await handle.writeFile(JSON.stringify(job));
      await handle.sync();
    } finally {
      await handle.close();
    }
  };
  const syncFolder = async () => {
    if (process.platform === 'win32') return; // folders cannot be opened there
    const handle = await fs.open(folder, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
  };
  const inTurn = async (jobId, work) => {
    const turn = (turns.get(jobId) ?? Promise.resolve()).then(work, work);
    turns.set(jobId, turn);
    try { return await turn; } finally { if (turns.get(jobId) === turn) turns.delete(jobId); }
  };

  const stateOf = (job) => {
    if (job.state !== 'sending') return job.state;
    if (job.run === run) return live.has(job.jobId) ? 'sending' : 'unknown';
    return job.pid !== process.pid && now() - job.createdAt < OTHER_PROCESS_MS && isAlive(job.pid) ? 'sending' : 'unknown';
  };
  const read = async (jobId) => {
    let raw;
    try { raw = await fs.readFile(fileOf(jobId), 'utf8'); } catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
    try {
      const job = JSON.parse(raw);
      if (job?.jobId === jobId && typeof job.state === 'string') return { ...job, state: stateOf(job) };
    } catch { /* cut short by a crash */ }
    // It exists, so its request may have left.
    return { jobId, state: 'unknown', createdAt: 0 };
  };
  const change = (jobId, changes) => inTurn(jobId, async () => {
    const job = await read(jobId);
    if (!job) throw new Error('This paid job is not recorded.');
    const next = changes(job);
    if (!next) return job;
    const file = fileOf(jobId);
    const temp = `${file}.tmp`;
    await write(temp, { ...next, updatedAt: now() }, 'w');
    await fs.rename(temp, file);
    await syncFolder();
    if (next.state !== 'sending') live.delete(jobId);
    return next;
  });

  /** Before anything is sent. `isNew` is false when this job was sent before: then nothing may be sent. */
  const begin = async (about) => { fileOf(about.jobId); return inTurn(about.jobId, () => writeFirst(about)); };
  const writeFirst = async ({ jobId, provider, label, kind, model, folderPath }) => {
    const file = fileOf(jobId);
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    const job = {
      jobId, state: 'sending', run, pid: process.pid, createdAt: now(),
      provider: text(provider), label: text(label), kind: text(kind), model: text(model),
      folderPath: typeof folderPath === 'string' && folderPath ? await fs.realpath(folderPath).catch(() => path.resolve(folderPath)) : undefined,
    };
    try {
      await write(file, job, 'wx');
      live.add(jobId);
      await syncFolder();
    } catch (error) {
      if (error?.code === 'EEXIST') return { isNew: false, job: await read(jobId) };
      live.delete(jobId);
      await fs.unlink(file).catch(() => undefined);
      throw new Error(`The record of this paid request could not be written, so nothing was sent: ${messageOfError(error)}`);
    }
    return { isNew: true, job };
  };

  /** The provider took it: from now on it can be collected, whatever happens here. One that cannot is only known by its id. */
  const accepted = ({ jobId, task, isCollectable = true }) => { const known = taskOf(task); return change(jobId, (job) => (ENDED.has(job.state) ? null : { ...job, state: isCollectable ? 'running' : job.state, task: known })); };

  /**
   * Right before the request leaves the local server (#127). False when it left before, whoever asks and after a restart too:
   * it may be paid. A refused one (`refused`) may leave again, as when the provider had too much to do.
   */
  const leave = async (jobId) => {
    let isFirst = false;
    await change(jobId, (job) => { isFirst = job.state === 'sending' && !job.sentAt; return isFirst ? { ...job, sentAt: now() } : null; });
    return isFirst;
  };
  const refused = (jobId) => change(jobId, (job) => (job.state === 'sending' && job.sentAt ? { ...job, sentAt: undefined } : null));

  /** How it ended. */
  const settle = ({ jobId, state }) => {
    if (!['done', 'failed', 'unknown'].includes(state)) throw new Error('Not an end of a paid job.');
    return change(jobId, (job) => (ENDED.has(job.state) || (state === 'unknown' && job.state === 'running') ? null : { ...job, state }));
  };

  /** The page that was sending is gone: its answer will not come. */
  const lose = (jobId) => change(jobId, (job) => (job.state === 'sending' ? { ...job, state: 'unknown' } : null));

  const all = async () => {
    const names = await fs.readdir(folder).catch((error) => { if (error?.code === 'ENOENT') return []; throw error; });
    const ids = names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).filter((jobId) => JOB_ID.test(jobId) && !over.has(jobId));
    const jobs = [];
    // A few at a time: a system has a limit of open files, and a record that cannot be read would be missing without a word.
    for (let at = 0; at < ids.length; at += 32) {
      const some = await Promise.all(ids.slice(at, at + 32).map((jobId) => read(jobId).catch((error) => { console.warn(`[paid jobs] ${jobId} cannot be read`, error); return null; })));
      jobs.push(...some.filter(Boolean));
    }
    for (const job of jobs) if (ENDED.has(job.state)) over.add(job.jobId);
    return jobs.sort((a, b) => a.createdAt - b.createdAt);
  };

  /** Its folder was renamed or moved, or it never had one: any project that opens tells the user. */
  const hasNoProject = async ({ folderPath }) => !folderPath || fs.stat(folderPath).then(() => false, (error) => error?.code === 'ENOENT');

  /** `isSeen`: said once by an earlier version, which did not ask for more. */
  const isChecked = (job) => Boolean(job.isChecked || job.isSeen);

  /** What a project has to know: the tasks that did not end, and requests without an answer. Without a folder, the ones that are of no project. */
  const openOf = async (folderPath) => {
    const real = folderPath ? await fs.realpath(folderPath).catch(() => path.resolve(folderPath)) : null;
    const found = [];
    for (const job of await all()) {
      const isLost = job.state === 'unknown' && !isChecked(job);
      if (job.folderPath === real ? isLost || job.state === 'running' : isLost && await hasNoProject(job)) found.push(job.folderPath && job.folderPath !== real ? { ...job, otherFolder: job.folderPath } : job);
    }
    return found;
  };

  /** The task ended and its result is where it belongs, or it has none, or the user does not want it. Answers its jobs. By its id only: the project may be in another folder by now. */
  const taskEnded = async (taskId) => {
    const jobIds = (await all()).filter((job) => !ENDED.has(job.state) && typeof taskId === 'string' && job.task?.taskId === taskId).map((job) => job.jobId);
    for (const jobId of jobIds) await settle({ jobId, state: 'done' });
    return jobIds;
  };

  /** The app stopped waiting for a task that no list has: the user is told (#127). One that can be collected is on its list. */
  const taskLeft = async (taskId) => {
    const jobIds = (await all()).filter((job) => job.state === 'sending' && typeof taskId === 'string' && job.task?.taskId === taskId).map((job) => job.jobId);
    for (const jobId of jobIds) await lose(jobId);
    return jobIds;
  };

  /** The user looked at the provider for these requests without an answer. */
  const checked = async (jobIds) => {
    for (const jobId of new Set(jobIds.slice(0, 1000))) {
      if (await read(jobId).catch(() => null)) await change(jobId, (job) => (job.state === 'unknown' ? { ...job, isChecked: true } : null));
    }
  };

  /** What nobody will ask about again. Once, when the app starts. */
  const clean = async () => {
    over.clear();
    for (const job of await all()) {
      // One that was brought stays: it could be brought again, as if nobody had checked it.
      const isOver = !job.isBrought && (ENDED.has(job.state) || isChecked(job));
      if (isOver && now() - (job.updatedAt ?? job.createdAt) > KEEP_MS) await inTurn(job.jobId, () => fs.unlink(fileOf(job.jobId)).catch(() => undefined));
    }
  };

  /**
   * What did not end in the record of the old desktop app (#123): read there, never changed. `sending`: how many that app
   * may be sending right now, which stay there. `pathHere`: a folder of that app as it is named here, or null.
   */
  const leftIn = async (otherData, pathHere = (its) => its) => {
    const other = path.join(otherData, FOLDER);
    const names = (await fs.readdir(other).catch((error) => { if (['ENOENT', 'ENOTDIR'].includes(error?.code)) return []; throw error; })).filter((name) => name.endsWith('.json') && JOB_ID.test(name.slice(0, -5)));
    const jobs = [];
    let sending = 0;
    for (const name of names) {
      const jobId = name.slice(0, -5);
      if (await fs.access(fileOf(jobId)).then(() => true, () => false)) continue;
      const file = path.join(other, name);
      // Not through a link, and without waiting for a pipe.
      const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null);
      if (!handle) continue;
      let job = {};
      try {
        const about = await handle.stat();
        if (!about.isFile() || about.size > 64 * 1024) continue;
        job = JSON.parse(await handle.readFile('utf8')) ?? {};
      } catch { /* cut short: its request may have left */ } finally { await handle.close(); }
      if (ENDED.has(job.state) || isChecked(job)) continue;
      const createdAt = Number.isFinite(job.createdAt) && job.createdAt <= now() ? job.createdAt : 0;
      if (stateOf({ ...job, createdAt }) === 'sending') { sending += 1; continue; }
      if (jobs.length === MOST_BROUGHT) throw new Error(`There are more than ${MOST_BROUGHT} paid requests without an end in ${other}.`);
      let task;
      try { task = taskOf(job.task); } catch { /* it never got one */ }
      const its = text(job.folderPath, 4000);
      // A folder of another computer is not looked for: on Windows that sends it the user's sign-in. Then any project tells of it.
      const folderPath = its && !hostOfPath(its) ? pathHere(its) ?? undefined : undefined;
      jobs.push({
        jobId, state: job.state === 'running' && task && folderPath ? 'running' : 'unknown', run: text(job.run), pid: 0, createdAt, isBrought: true,
        provider: text(job.provider), label: text(job.label), kind: text(job.kind), model: text(job.model), folderPath, task,
      });
    }
    return { jobs, sending };
  };
  /** Each one whole or not at all, and never over one that is here. */
  const bring = async (jobs) => {
    if (!jobs.length) return;
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    for (const job of jobs) {
      await inTurn(job.jobId, async () => {
        const file = fileOf(job.jobId);
        const temp = `${file}.${randomUUID()}.tmp`; // another server can have the same data folder
        try {
          await write(temp, job, 'wx');
          await fs.link(temp, file).catch(async (error) => {
            if (error?.code === 'EEXIST') return;
            if (await fs.access(file).then(() => true, () => false)) return;
            await fs.rename(temp, file); // a disk without links
          });
        } finally { await fs.unlink(temp).catch(() => undefined); }
      });
    }
    await syncFolder();
  };

  /**
   * Sends paid work once (#119 sends every provider's through here). `send` answers `{ task }`, `{ answer }` or throws; an
   * error with a 4xx `status` means that the provider refused it. A job sent before is only answered with its state.
   */
  const submitOnce = async (job, send) => {
    const { isNew, job: known } = await begin(job);
    if (!isNew) return known;
    let result;
    try {
      result = await send();
    } catch (error) {
      return { ...await settle({ jobId: job.jobId, state: wasRefused(error) ? 'failed' : 'unknown' }), error: error instanceof Error ? error.message : String(error) };
    }
    if (result?.task) return accepted({ jobId: job.jobId, task: result.task });
    return { ...await settle({ jobId: job.jobId, state: 'done' }), answer: result?.answer };
  };

  return { begin, leave, refused, accepted, settle, lose, get: (jobId) => read(jobId), openOf, taskEnded, taskLeft, checked, clean, leftIn, bring, submitOnce };
};

module.exports = { createPaidJobs, wasRefused };
