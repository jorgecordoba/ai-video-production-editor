import type { MediaItem, RunwayPendingTask, ShotPrompt } from '../types';
import { providerJobs, TaskStillRunningError } from '../services/providerTasks.ts';
import { withVideoVersion } from './shotTakes.ts';

/**
 * Runway tasks are billed once started, but the app only learns their result by asking.
 * Each task is recorded on its shot as soon as Runway accepts it and removed once its result
 * is on the shot (or the task definitely ended), so a task the app stopped waiting for can be
 * collected later. Pure helpers; src/hub/runwayTasks.ts wires them to the shot state.
 */

export const addRunwayPendingTask = (shots: ShotPrompt[], shotNumber: number, task: RunwayPendingTask): ShotPrompt[] =>
  shots.map((shot) => (shot.shot !== shotNumber || shot.runwayPendingTasks?.some((entry) => entry.taskId === task.taskId)
    ? shot
    : { ...shot, runwayPendingTasks: [...(shot.runwayPendingTasks || []), task] }));

export const removeRunwayPendingTask = (shots: ShotPrompt[], taskId: string): ShotPrompt[] =>
  shots.map((shot) => {
    if (!shot.runwayPendingTasks?.some((entry) => entry.taskId === taskId)) return shot;
    const rest = shot.runwayPendingTasks.filter((entry) => entry.taskId !== taskId);
    return { ...shot, runwayPendingTasks: rest.length ? rest : undefined };
  });

/**
 * Runway tasks this app session is still waiting for (review 4, #12). They are pending on the shot
 * too, but "Collect" must not be offered for them: it would add a second take and record the cost
 * twice when the original wait delivers. Filming keeps its tasks here until their takes are on the
 * shot (review and refine passes), and releases them itself.
 */
/** Each with the project it is for. */
const inFlight = new Map<string, number | undefined>();
const inFlightListeners = new Set<() => void>();
let inFlightVersion = 0;
const notifyInFlight = () => { inFlightVersion += 1; inFlightListeners.forEach((listener) => listener()); };
export const runwayTasksInFlight = {
  has: (taskId: string) => inFlight.has(taskId),
  /** How many jobs the app is waiting for in the open project (asked before another one replaces it). */
  count: () => [...inFlight.values()].filter((scope) => scope === providerJobs.scope()).length,
  add: (taskId: string, scope = providerJobs.scope()) => { if (!inFlight.has(taskId)) { inFlight.set(taskId, scope); notifyInFlight(); } },
  delete: (taskId: string) => { if (inFlight.delete(taskId)) notifyInFlight(); },
  subscribe: (listener: () => void) => { inFlightListeners.add(listener); return () => { inFlightListeners.delete(listener); }; },
  /** Changes whenever the set changes (for useSyncExternalStore). */
  version: () => inFlightVersion,
};

/**
 * Keep the jobs provider services announce (fal, review 4, #15) in a pending list: added and marked
 * in flight when the provider accepts them, released when the wait ends, and dropped unless the
 * app stopped waiting for a job that may still finish (then Collect is offered). Returns the
 * unsubscribe function.
 */
export const trackProviderJobs = (store: { add: (task: RunwayPendingTask, scope?: number) => void; remove: (taskId: string, scope?: number) => void }) =>
  providerJobs.subscribe((event) => {
    if (event.type === 'started') {
      runwayTasksInFlight.add(event.task.taskId, event.scope);
      store.add(event.task, event.scope);
      return;
    }
    if (providerJobs.holds(event)) return; // its take is not on the shot yet
    runwayTasksInFlight.delete(event.taskId);
    if (!event.kept) store.remove(event.taskId, event.scope);
  });

/**
 * Run a Runway task and keep it recorded while its result is unknown: added as soon as Runway
 * accepts it, removed when it finishes or definitely fails. A task the app stopped waiting for
 * (TaskStillRunningError) stays, to be collected later. Used by shots and the Video workspace.
 */
export const trackRunwayTask = async <T,>(
  meta: Omit<RunwayPendingTask, 'taskId' | 'label' | 'startedAt'>,
  run: (onTaskStarted: (task: { taskId: string; label: string }) => void) => Promise<T>,
  store: {
    add: (task: RunwayPendingTask) => void;
    remove: (taskId: string) => void;
    /** Put the result where the task is and drop the task in the same update (default: remove). */
    finish?: (taskId: string, result: T) => void;
  },
  now: () => Date = () => new Date(),
): Promise<T> => {
  let startedId: string | undefined;
  const scope = providerJobs.scope(); // the user may open another project before the task has its number
  const forget = () => { if (startedId) store.remove(startedId); };
  try {
    const result = await run((task) => {
      startedId = task.taskId;
      runwayTasksInFlight.add(task.taskId, scope);
      store.add({ ...meta, taskId: task.taskId, label: task.label, startedAt: now().toISOString() });
    });
    // Released before finish: a caller that keeps the task pending (filming) marks it again.
    if (startedId) runwayTasksInFlight.delete(startedId);
    if (startedId && store.finish) store.finish(startedId, result);
    else forget();
    return result;
  } catch (error) {
    // The app stops waiting: from now on the task can be collected.
    if (startedId) runwayTasksInFlight.delete(startedId);
    if (!(error instanceof TaskStillRunningError)) forget();
    throw error;
  }
};

/**
 * Deliver a finished task's result to the shot that holds the task now (a merge moves pending
 * tasks onto the kept shot), or else to the shot it was started on. The task is removed in the
 * same update, so it can never disappear while its result is attached nowhere.
 * deliveredTo is null when neither shot exists any more.
 */
export const deliverRunwayResult = (
  shots: ShotPrompt[],
  taskId: string,
  startedOn: number,
  apply: (shot: ShotPrompt) => ShotPrompt,
): { shots: ShotPrompt[]; deliveredTo: number | null } => {
  const holder = shots.find((shot) => shot.runwayPendingTasks?.some((entry) => entry.taskId === taskId))
    ?? shots.find((shot) => shot.shot === startedOn);
  if (!holder) return { shots, deliveredTo: null };
  const next = shots.map((shot) => {
    if (shot !== holder) return shot;
    const applied = apply(shot);
    const rest = (applied.runwayPendingTasks || []).filter((entry) => entry.taskId !== taskId);
    return { ...applied, runwayPendingTasks: rest.length ? rest : undefined };
  });
  return { shots: next, deliveredTo: holder.shot };
};

/**
 * Drafts already enhanced to 1080p according to the project itself, so the state survives a
 * workspace switch or a reopen (review 4, #11): Library videos made from a draft, and shot drafts
 * with an upscaled take (Project Hub).
 */
export const enhancedDraftTaskIds = (
  mediaItems: ReadonlyArray<Pick<MediaItem, 'enhancedFromDraftTaskId'>>,
  shots: ReadonlyArray<Pick<ShotPrompt, 'runwayDrafts'>>,
): string[] => Array.from(new Set([
  ...mediaItems.flatMap((item) => (item.enhancedFromDraftTaskId ? [item.enhancedFromDraftTaskId] : [])),
  ...shots.flatMap((shot) => (shot.runwayDrafts || []).filter((draft) => draft.upscaledUrl).map((draft) => draft.taskId)),
]));

/**
 * Where a draft's 1080p enhancement stands in the Video workspace: running now, started and
 * waiting to be collected, or done this session. Any of these means another click pays again.
 */
export type DraftEnhanceStatus = 'running' | 'pending' | 'done' | null;
export const draftEnhanceStatus = (
  draftTaskId: string,
  state: { running: readonly string[]; done: readonly string[]; pendingTasks: readonly RunwayPendingTask[] },
): DraftEnhanceStatus => {
  if (state.running.includes(draftTaskId)) return 'running';
  if (state.pendingTasks.some((task) => task.kind === 'draft-enhance' && task.draftTaskId === draftTaskId)) return 'pending';
  if (state.done.includes(draftTaskId)) return 'done';
  return null;
};

/** Project-level pending tasks (Video workspace): add once, remove by id. */
export const withPendingTask = (tasks: RunwayPendingTask[], task: RunwayPendingTask) =>
  (tasks.some((entry) => entry.taskId === task.taskId) ? tasks : [...tasks, task]);
export const withoutPendingTask = (tasks: RunwayPendingTask[], taskId: string) =>
  tasks.filter((entry) => entry.taskId !== taskId);

/**
 * Undo/redo carry (see historyState): a restored shot keeps the pending tasks its current version
 * has, so undo never erases a running task nor brings back one already collected. A shot that
 * only exists in the restored state (undoing a delete) keeps its own.
 *
 * A task is held by one shot only (review 4, L1). When the restored state puts a still-pending
 * task on another shot than the current state does (undoing a merge moved it onto the kept shot),
 * it goes back to the shot the restored state has it on; before, both shots held it and collecting
 * it twice recorded the cost twice.
 *
 * A shot holding a pending task that the restored state does not have at all (undoing past the
 * shot's creation) stays, in shot-number order, with its tasks: before, the paid task was dropped
 * and could no longer be collected (review 6, M5).
 */
export const carryRunwayPendingTasks = (from: ShotPrompt[], to: ShotPrompt[]): ShotPrompt[] => {
  const current = new Map(from.map((shot) => [shot.shot, shot.runwayPendingTasks]));
  const live = new Map<string, RunwayPendingTask>();
  from.forEach((shot) => shot.runwayPendingTasks?.forEach((task) => { if (!live.has(task.taskId)) live.set(task.taskId, task); }));
  // Where the restored state has each task (first holder wins).
  const restoredHolder = new Map<string, number>();
  to.forEach((shot) => shot.runwayPendingTasks?.forEach((task) => { if (!restoredHolder.has(task.taskId)) restoredHolder.set(task.taskId, shot.shot); }));

  let changed = false;
  const next = to.map((shot) => {
    const inCurrent = current.has(shot.shot);
    const tasks: RunwayPendingTask[] = [];
    const add = (task: RunwayPendingTask) => { if (!tasks.some((entry) => entry.taskId === task.taskId)) tasks.push(task); };
    // The current version's tasks, except those the restored state places on another shot.
    (current.get(shot.shot) || []).forEach((task) => {
      const holder = restoredHolder.get(task.taskId);
      if (holder === undefined || holder === shot.shot) add(task);
    });
    // The restored version's own tasks: still pending ones (latest copy), and, for a shot only
    // the restored state has, the ones nothing else holds (undoing a delete brings them back).
    (shot.runwayPendingTasks || []).forEach((task) => {
      if (restoredHolder.get(task.taskId) !== shot.shot) return;
      const pending = live.get(task.taskId);
      if (pending) add(pending);
      else if (!inCurrent) add(task);
    });
    const before = shot.runwayPendingTasks || [];
    if (tasks.length === before.length && tasks.every((task, index) => task === before[index])) return shot;
    changed = true;
    const { runwayPendingTasks: _old, ...rest } = shot;
    return tasks.length ? { ...rest, runwayPendingTasks: tasks } : rest;
  });
  const restoredNumbers = new Set(to.map((shot) => shot.shot));
  const kept = from.filter((shot) => !restoredNumbers.has(shot.shot)
    && shot.runwayPendingTasks?.some((task) => !restoredHolder.has(task.taskId)));
  if (!kept.length) return changed ? next : to;
  const withKept: ShotPrompt[] = [...next] as ShotPrompt[];
  for (const shot of kept) {
    const tasks = shot.runwayPendingTasks!.filter((task) => !restoredHolder.has(task.taskId));
    const at = withKept.findIndex((entry) => entry.shot > shot.shot);
    withKept.splice(at < 0 ? withKept.length : at, 0, { ...shot, runwayPendingTasks: tasks });
  }
  return withKept;
};

/** The take, of any provider, already paid for on this shot and not collected yet. */
export const uncollectedTake = (shot: ShotPrompt) => shot.runwayPendingTasks?.find((task) => task.kind === 'video');
export const hasUncollectedTake = (shot: ShotPrompt) => Boolean(uncollectedTake(shot));

/** Batch filming: shots holding an uncollected take are left out (filming them pays again). */
export const splitShotsWithUncollectedTakes = <T extends ShotPrompt>(shots: T[]) => ({
  ready: shots.filter((shot) => !hasUncollectedTake(shot)),
  waiting: shots.filter(hasUncollectedTake),
});

/** Is a draft's enhancement to 1080p still waiting to be collected? */
export const draftEnhancePending = (shot: ShotPrompt, draftTaskId: string) =>
  Boolean(shot.runwayPendingTasks?.some((entry) => entry.kind === 'draft-enhance' && entry.draftTaskId === draftTaskId));

/**
 * Put a collected result on its shot, as filming or upscaling would have: the video becomes the
 * newest, shown take; a Seedance draft is remembered as a draft; an enhancement marks its draft
 * as upscaled. The task is no longer pending.
 */
export const applyCollectedRunwayTask = (shot: ShotPrompt, task: RunwayPendingTask, item: MediaItem): ShotPrompt => {
  let next = withVideoVersion(shot, item.url);
  if (task.kind === 'video' && task.draft) {
    const drafts = next.runwayDrafts || [];
    if (!drafts.some((entry) => entry.taskId === task.taskId)) {
      next = { ...next, runwayDrafts: [...drafts, { videoUrl: item.url, taskId: task.taskId, duration: task.duration, createdAt: task.startedAt }] };
    }
  }
  if (task.kind === 'draft-enhance' && task.draftTaskId) {
    next = { ...next, runwayDrafts: (next.runwayDrafts || []).map((entry) => (entry.taskId === task.draftTaskId ? { ...entry, upscaledUrl: item.url } : entry)) };
  }
  const rest = (next.runwayPendingTasks || []).filter((entry) => entry.taskId !== task.taskId);
  return { ...next, runwayPendingTasks: rest.length ? rest : undefined };
};

/**
 * What replacing shots would lose (storyboard regeneration, director apply; review 5, R5-1):
 * shots still rendering or collecting (their results would arrive for a shot that is gone) and
 * paid tasks not collected yet (gone with their shot once the project is saved or closed).
 */
export const replacedShotRisks = (shots: ShotPrompt[], isBusy: (shot: ShotPrompt) => boolean, accepted?: ReadonlySet<string>) => ({
  busy: shots.filter(isBusy).map((shot) => shot.shot),
  /** Pending tasks, except those already confirmed (`accepted`, e.g. at the start of a long run). */
  pendingTasks: shots.reduce((count, shot) => count + (shot.runwayPendingTasks || []).filter((task) => !accepted?.has(task.taskId)).length, 0),
});

/** Why the replacement must wait, or null. */
export const replacedShotsBusyMessage = (busy: number[], action: string) => (busy.length
  ? `${action} would replace shot${busy.length === 1 ? '' : 's'} ${busy.join(', ')}, still rendering or collecting a result. Wait until ${busy.length === 1 ? 'it finishes' : 'they finish'}.`
  : null);

/** The warning to add to the confirmation, or '' when nothing paid is pending. */
export const replacedShotsPendingWarning = (pendingTasks: number) => (pendingTasks
  ? `WARNING: the shots it replaces still have ${pendingTasks} task${pendingTasks === 1 ? '' : 's'} not collected (already paid). Replacing them loses ${pendingTasks === 1 ? 'it' : 'them'}: collect ${pendingTasks === 1 ? 'it' : 'them'} first in Filming.`
  : '');
