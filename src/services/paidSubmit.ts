import { backend } from '../backend/client.ts';
import { paidJobHeaders } from '../backend/providerTransport.ts';
import type { RunwayPendingTask, TaskProvider } from '../types';
import { NO_ANSWER, NOTHING_SENT } from '../utils/providerMode.ts';
import { runwayTasksInFlight } from '../utils/runwayPendingTasks.ts';
import { lostPaidJobs } from './lostPaidJobs.ts';
import { providerJobs, providerLabel, TaskStillRunningError } from './providerTasks.ts';
import type { TaskKind } from './taskCenter';

/** Who says when the end of the work is written down (paidMedia.ts). Without it: at once. */
export type AtEnd = ((end: () => unknown) => void) & { /** The project it is made for. */ scope?: number; /** It is of no project: the sample of a voice. */ isAlone?: boolean };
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
  /** The project it is made for, when files are uploaded first: another one may be open by now. */
  scope?: number;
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
export const uncollectableEnded = async (taskId: string) => { await backend().paidJobs?.taskEnded({ taskId }).catch((error) => console.warn('[paid jobs] an end was not recorded', error)); };

/** The app stopped waiting for one that is on no list: the user is told that it is there (#127). */
export const paidTaskLeft = async (taskId: string) => {
  await backend().paidJobs?.taskEnded({ taskId, isLeft: true }).catch((error) => console.warn('[paid jobs] a task was not recorded as left', error));
  void lostPaidJobs.refresh();
};

/** The id of a task that a provider accepted. Without one the user has to look there: it may be paid. */
export const givenTaskId = (id: unknown): string => {
  if ((typeof id !== 'string' && typeof id !== 'number') || id === '') throw new Error('it gave no number for the task');
  return String(id);
};

/** The wait for a task that cannot be collected later. */
export const untilPaidTaskEnds = async <T>(taskId: string, wait: () => Promise<T>, atEnd: AtEnd = atOnce): Promise<T> => {
  try {
    const result = await wait();
    atEnd(() => uncollectableEnded(taskId));
    return result;
  } catch (error) {
    if (error instanceof TaskStillRunningError) await paidTaskLeft(taskId);
    else atEnd(() => uncollectableEnded(taskId));
    throw error;
  }
};

/**
 * The wait for a result that its own request puts in its project (paidMedia.ts), and that can be collected if that wait
 * ends without it (#127): only then it goes to the list of the project it was asked for.
 */
export const untilCollectableEnds = async <T>(task: RunwayPendingTask, wait: () => Promise<T>, atEnd: AtEnd = atOnce): Promise<T> => {
  const scope = atEnd.scope ?? providerJobs.scope();
  const { taskId } = task;
  // Its project may have been left and opened again: it is on its list by now, from the record.
  const end = () => { void uncollectableEnded(taskId); providerJobs.emit({ type: 'ended', taskId, kept: false }); };
  runwayTasksInFlight.add(taskId, scope);
  try {
    const result = await wait();
    atEnd(end);
    return result;
  } catch (error) {
    if (error instanceof TaskStillRunningError) {
      providerJobs.emit({ scope, type: 'started', task });
      providerJobs.emit({ scope, type: 'ended', taskId, kept: true });
    } else atEnd(end);
    throw error;
  } finally { runwayTasksInFlight.delete(taskId); }
};

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * `send` makes the request, with the headers it is given on the one that is paid (#127), and reads its answer. Check first what can be wrong without sending (the key, the model): an
 * error here without an HTTP status counts as a lost answer. `taskOf`: the task to collect, when the provider works on
 * it after answering. One with `isCollectable: false` has no Collect: its end is said with `untilPaidTaskEnds`.
 */
export const submitPaid = async <T>(work: PaidWork, send: (sent: Record<string, string>) => Promise<T>, taskOf?: (answer: T) => Pick<RunwayPendingTask, 'taskId' | 'statusUrl' | 'responseUrl'> & { isCollectable?: boolean } | null): Promise<T> => {
  const jobs = backend().paidJobs;
  const { saysLost, atEnd = atOnce, scope = atEnd.scope, shot = providerJobs.shot(), ...about } = work;
  const problem = atEnd.isAlone ? null : providerJobs.nowhereToKeep(scope);
  if (problem) throw new Error(`${problem} Nothing was sent.`);
  const ofProject = scope ?? providerJobs.scope();
  const jobId = crypto.randomUUID();
  if (jobs) {
    const { isNew } = await jobs.begin({ jobId, provider: work.provider, label: work.label, kind: work.kind, model: work.model, folderPath: providerJobs.folder(scope) ?? undefined });
    if (!isNew) throw new Error(`${work.label}: this request was sent before. Nothing was sent now.`);
  }
  // The provider has answered by then: a record that cannot be written must not hide its answer.
  const note = async (write: () => Promise<unknown> | undefined) => { try { await write(); } catch (error) { console.warn('[paid jobs] not recorded', error); } };
  let answer: T;
  try {
    answer = await send(paidJobHeaders(jobId));
  } catch (error) {
    const isLost = mayHaveStarted(error);
    await note(() => jobs?.settle({ jobId, state: isLost ? 'unknown' : 'failed' }));
    if (isLost) void lostPaidJobs.refresh();
    if (!isLost && typeof error === 'object' && error) refusedRequests.add(error);
    throw isLost && !saysLost ? new PaidAnswerLostError(work, words(error)) : error;
  }
  let taken: ReturnType<NonNullable<typeof taskOf>> = null;
  try {
    taken = taskOf?.(answer) ?? null;
  } catch (error) {
    await note(() => jobs?.settle({ jobId, state: 'unknown' }));
    void lostPaidJobs.refresh();
    throw saysLost ? error : new PaidAnswerLostError(work, `the provider took it, but its answer cannot be read: ${words(error)}`);
  }
  const { isCollectable = true, ...task } = taken ?? { taskId: '' };
  if (task.taskId) {
    const films = isCollectable && shot !== undefined && work.kind === 'video' ? { shot } : {};
    if (films.shot !== undefined) providerJobs.setTaskShot(task.taskId, films.shot, ofProject);
    await note(() => jobs?.accepted({ jobId, isCollectable, task: JSON.parse(JSON.stringify({ startedAt: new Date().toISOString(), duration: 0, ...about, ...task, ...films })) }));
  } else {
    const isWritten = new Promise<void>((resolve) => { atEnd(() => note(() => jobs?.settle({ jobId, state: 'done' })).then(resolve)); });
    if (!work.atEnd) await isWritten;
  }
  return answer;
};
