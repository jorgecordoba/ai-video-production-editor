import type { RunwayPendingTask, TaskProvider } from '../types';

/**
 * Shared pieces for paid provider jobs that run on the provider's side (review 4, #15). A job is
 * paid once the provider accepts it; if the app stops waiting (timeout, lost connection, a status
 * check it cannot make) the job may still finish there, so it must be kept to collect later, never
 * generated again.
 */

const PROVIDER_LABELS: Record<TaskProvider, string> = {
  runway: 'Runway',
  fal: 'fal',
  higgsfield: 'Higgsfield',
  xai: 'xAI',
  machgen: 'MachGen',
  magi2: 'MAGI-2',
  byteplus: 'BytePlus',
  ltx: 'LTX',
  replicate: 'Replicate',
};

/** "Runway", "fal", … (a task saved before providers were recorded is a Runway task). */
export const providerLabel = (provider: TaskProvider | undefined) => PROVIDER_LABELS[provider || 'runway'] || String(provider);

/** The app stopped waiting for a job that may still finish on the provider's side. */
export class TaskStillRunningError extends Error {
  readonly taskId: string;
  readonly provider: TaskProvider;

  constructor(message: string, taskId: string, provider: TaskProvider) {
    super(message);
    this.name = 'TaskStillRunningError';
    this.taskId = taskId;
    this.provider = provider;
  }
}

/**
 * Worth asking again: no answer at all (network, abort, timeout), an unreadable reply, rate
 * limiting or a server error. Status codes are read from an error's `status` or from the
 * "(NNN)" the services put in their messages.
 */
export const isTransientProviderError = (error: unknown) => {
  if (error instanceof TypeError || error instanceof SyntaxError) return true;
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'AbortError' || name === 'TimeoutError' || name === 'NetworkError') return true;
  const code = errorStatus(error);
  return code === 408 || code === 425 || code === 429 || code >= 500;
};

/** Status checks in a row that may fail with a transient error before the wait gives up. */
export const MAX_STATUS_CHECK_FAILURES = 5;

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The error for a status check that cannot be made: the job is kept, not retried. */
export const statusCheckFailed = (provider: TaskProvider, label: string, taskId: string, error: unknown) => new TaskStillRunningError(
  `${label}: could not check job ${taskId} on ${providerLabel(provider)} (${describe(error)}). It may still finish there and is already paid for: do not generate it again.`,
  taskId,
  provider,
);

/** The error for a wait that ran out. */
export const waitRanOut = (provider: TaskProvider, label: string, taskId: string, lastStatus?: string) => new TaskStillRunningError(
  `${label} did not finish while the app was waiting (job ${taskId}${lastStatus ? `, last status: ${lastStatus}` : ''}). It may still finish on ${providerLabel(provider)} and is already paid for: do not generate it again.`,
  taskId,
  provider,
);

/**
 * Jobs a provider service started, for whoever keeps the pending list (App). Services announce a
 * job when the provider accepts it and when the wait for it ends: `kept` means it may still finish
 * there (TaskStillRunningError), so it stays to be collected; otherwise it is dropped (delivered
 * or failed). Used for providers whose jobs are started from many places without a shot to put
 * them on (fal, review 4, #15).
 */
export type ProviderJobEvent =
  | { type: 'started'; task: RunwayPendingTask; scope?: number }
  | { type: 'ended'; taskId: string; kept: boolean; scope?: number };

const jobListeners = new Set<(event: ProviderJobEvent) => void>();
let currentScope: () => number | undefined = () => undefined;
let currentFolder: (scope?: number) => string | null = () => null;

export const providerJobs = {
  emit: ({ scope, ...event }: ProviderJobEvent) => { jobListeners.forEach((listener) => listener((scope === undefined ? event : { ...event, scope }) as ProviderJobEvent)); },
  subscribe: (listener: (event: ProviderJobEvent) => void) => { jobListeners.add(listener); return () => { jobListeners.delete(listener); }; },
  /**
   * The open project's session (App sets the getter). A service reads it when the user starts the
   * job and puts it on its events, so a job accepted or ended after another project was opened is
   * recorded in the project it was started for, not the open one (#35 review). Absent: the open one.
   */
  setScope: (getter: () => number | undefined) => { currentScope = getter; },
  scope: () => currentScope(),
  /** The folder of the open project, or of the one of a scope, for the record of paid work (#118). App sets the getter. */
  setFolder: (getter: (scope?: number) => string | null) => { currentFolder = getter; },
  folder: (scope?: number) => currentFolder(scope),
};

/** What a provider answered instead of doing it. Paid requests need its number apart from the words (paidSubmit.ts). */
export const httpError = (message: string, status: number) => Object.assign(new Error(message), { status });

/** HTTP status read from an error's `status` or a "(NNN)" in its message. */
export const errorStatus = (error: unknown) => {
  const status = Number((error as { status?: unknown } | null)?.status);
  if (Number.isFinite(status) && status > 0) return status;
  return Number(/\((\d{3})\)/.exec(error instanceof Error ? error.message : '')?.[1]) || 0;
};
