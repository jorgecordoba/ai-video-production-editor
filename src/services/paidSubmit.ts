import { backend, type PaidJob } from '../backend/client.ts';
import type { RunwayPendingTask, TaskProvider } from '../types';
import { NO_ANSWER, NOTHING_SENT } from '../utils/providerMode.ts';
import { providerJobs, providerLabel, TaskStillRunningError } from './providerTasks.ts';
import type { TaskKind } from './taskCenter';

/** Who says when the end of the work is written down (paidMedia.ts). Without it: at once. */
export type AtEnd = (end: () => unknown) => void;
const atOnce: AtEnd = (end) => { end(); };

/**
 * The one way to send paid work (#118). The backend writes it down before it leaves and again as soon as the provider
 * gives its task, so a closed page, a crash or a restart never loses a paid task. Whatever has no clear answer is said
 * so and never sent again by the app: it may be paid.
 */
export type PaidWork = Pick<RunwayPendingTask, 'label'> & Partial<Omit<RunwayPendingTask, 'kind' | 'provider' | 'label' | 'taskId'>> & {
  provider: TaskProvider | 'gemini' | 'elevenlabs';
  kind: RunwayPendingTask['kind'] | TaskKind;
  /** The error of a lost answer already says so in its own words. */
  saysLost?: boolean;
  atEnd?: AtEnd;
};

/** The status that the provider answered. A number in the words of an error is not one: it may be of the connection. */
const answeredWith = (error: unknown) => Number((error as { status?: unknown } | null)?.status) || 0;

/** How the errors of the local server end, also inside those of the Google library, which drops their status. */
const endsWith = (error: unknown, words: string) => error instanceof Error && error.message.replace(/ sending request$/, '').endsWith(words);

/** Did the request perhaps start work? Only a refusal (4xx, but not 408) says that it did not. */
export const mayHaveStarted = (error: unknown) => {
  if (error instanceof PaidAnswerLostError || error instanceof TaskStillRunningError) return true;
  const status = answeredWith(error);
  if (status) return status === 408 || status < 400 || status >= 500;
  if (endsWith(error, NO_ANSWER)) return true;
  if (endsWith(error, NOTHING_SENT)) return false;
  return !/RESOURCE_EXHAUSTED|PERMISSION_DENIED|INVALID_ARGUMENT/.test(error instanceof Error ? error.message : '');
};

/** Errors of requests that the provider refused as they were sent. A later error of the same work (its download) is not one. */
const refusedRequests = new WeakSet<object>();
/** Refused for what was in the request: another form of it may be sent. */
export const wasInputRefused = (error: unknown) => typeof error === 'object' && error !== null && refusedRequests.has(error) && [400, 422].includes(answeredWith(error));

/** Paid work was sent and no clear answer came. */
export class PaidAnswerLostError extends Error {
  /** Not tried again (withRetry of geminiService.ts). */
  readonly final = true;
  constructor(work: PaidWork, reason: string) {
    const name = work.provider === 'gemini' ? 'Google' : work.provider === 'elevenlabs' ? 'ElevenLabs' : providerLabel(work.provider);
    super(`${work.label}: no clear answer came (${reason}). It may have been accepted and charged, so it was not sent again. Check your ${name} account before you generate it again.`);
    this.name = 'PaidAnswerLostError';
  }
}

/** What to say of the requests that were being sent when the app closed. */
export const lostPaidJobsMessage = (jobs: readonly PaidJob[]) => {
  const names = jobs.slice(0, 5).map((job) => {
    const about = [job.createdAt && new Date(job.createdAt).toLocaleString(), job.task?.taskId && `its number there is ${job.task.taskId}`].filter(Boolean).join(', ');
    return `${job.label || 'a request'}${about ? ` (${about})` : ''}`;
  });
  const more = jobs.length > names.length ? ` and ${jobs.length - names.length} more` : '';
  return `${jobs.length === 1 ? 'A paid request was' : `${jobs.length} paid requests were`} not finished when the app closed, and the result did not arrive: ${names.join(', ')}${more}. ${jobs.length === 1 ? 'It' : 'They'} may have been charged. Check your account at the provider before you generate the same again.`;
};

/**
 * Says in the record that a task is over: its result is here, or there is none, or the user does not want it. Made when the
 * work begins: after another project was opened the result went nowhere, so the task stays for its own project.
 */
export const paidTaskEnder = () => {
  const scope = providerJobs.scope();
  return (taskId: string) => {
    if (scope !== providerJobs.scope()) return;
    void backend().paidJobs?.taskEnded({ taskId }).catch((error) => console.warn('[paid jobs] an end was not recorded', error));
  };
};

/** The same for a task that cannot be collected: its result reaches its project also after that was left (paidMedia.ts). */
export const uncollectableEnded = (taskId: string) => { void backend().paidJobs?.taskEnded({ taskId }).catch((error) => console.warn('[paid jobs] an end was not recorded', error)); };

/** The wait for a task that cannot be collected later. */
export const untilPaidTaskEnds = async <T>(taskId: string, wait: () => Promise<T>, atEnd: AtEnd = atOnce): Promise<T> => {
  try {
    const result = await wait();
    atEnd(() => uncollectableEnded(taskId));
    return result;
  } catch (error) {
    if (!(error instanceof TaskStillRunningError)) atEnd(() => uncollectableEnded(taskId));
    throw error;
  }
};

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * `send` makes the request and reads its answer. Check first what can be wrong without sending (the key, the model): an
 * error here without an HTTP status counts as a lost answer. `taskOf`: the task to collect, when the provider works on
 * it after answering. One with `isCollectable: false` has no Collect: its end is said with `untilPaidTaskEnds`.
 */
export const submitPaid = async <T>(work: PaidWork, send: () => Promise<T>, taskOf?: (answer: T) => Pick<RunwayPendingTask, 'taskId' | 'statusUrl' | 'responseUrl'> & { isCollectable?: boolean } | null): Promise<T> => {
  const jobs = backend().paidJobs;
  const { saysLost, atEnd = atOnce, ...about } = work;
  const jobId = crypto.randomUUID();
  const scope = providerJobs.scope();
  /** The user is told by the page that asked. After its project was left nobody is, so that project says it when it opens. */
  const isSaid = () => scope === providerJobs.scope();
  if (jobs) {
    const { isNew } = await jobs.begin({ jobId, provider: work.provider, label: work.label, kind: work.kind, model: work.model, folderPath: providerJobs.folder() ?? undefined });
    if (!isNew) throw new Error(`${work.label}: this request was sent before. Nothing was sent now.`);
  }
  // The provider has answered by then: a record that cannot be written must not hide its answer.
  const note = async (write: () => Promise<unknown> | undefined) => { try { await write(); } catch (error) { console.warn('[paid jobs] not recorded', error); } };
  let answer: T;
  try {
    answer = await send();
  } catch (error) {
    const isLost = mayHaveStarted(error);
    await note(() => jobs?.settle({ jobId, state: isLost ? 'unknown' : 'failed', isSeen: isLost && isSaid() }));
    if (!isLost && typeof error === 'object' && error) refusedRequests.add(error);
    throw isLost && !saysLost ? new PaidAnswerLostError(work, words(error)) : error;
  }
  let taken: ReturnType<NonNullable<typeof taskOf>> = null;
  try {
    taken = taskOf?.(answer) ?? null;
  } catch (error) {
    await note(() => jobs?.settle({ jobId, state: 'unknown', isSeen: isSaid() }));
    throw new PaidAnswerLostError(work, `the provider took it, but its answer cannot be read: ${words(error)}`);
  }
  const { isCollectable = true, ...task } = taken ?? { taskId: '' };
  if (task.taskId) await note(() => jobs?.accepted({ jobId, isCollectable, task: JSON.parse(JSON.stringify({ startedAt: new Date().toISOString(), duration: 0, ...about, ...task })) }));
  else {
    const isWritten = new Promise<void>((resolve) => { atEnd(() => note(() => jobs?.settle({ jobId, state: 'done' })).then(resolve)); });
    if (!work.atEnd) await isWritten;
  }
  return answer;
};
