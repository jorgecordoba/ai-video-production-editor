import type { MediaItem, RunwayPendingTask, ShotPrompt } from '../types';
import { RunwayTaskStillRunningError } from '../services/runwayService.ts';
import { withVideoVersion } from './shotTakes.ts';

/**
 * Runway tasks are billed once started, but the app only learns their result by asking.
 * Each task is recorded on its shot as soon as Runway accepts it and removed once its result
 * is on the shot (or the task definitely ended), so a task the app stopped waiting for can be
 * collected later. Pure helpers; ProjectHubWorkspace wires them to the shot state.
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
 * Run a Runway task and keep it recorded while its result is unknown: added as soon as Runway
 * accepts it, removed when it finishes or definitely fails. A task the app stopped waiting for
 * (RunwayTaskStillRunningError) stays, to be collected later. Used by shots and the Video workspace.
 */
export const trackRunwayTask = async <T,>(
  meta: Omit<RunwayPendingTask, 'taskId' | 'label' | 'startedAt'>,
  run: (onTaskStarted: (task: { taskId: string; label: string }) => void) => Promise<T>,
  store: { add: (task: RunwayPendingTask) => void; remove: (taskId: string) => void },
  now: () => Date = () => new Date(),
): Promise<T> => {
  let startedId: string | undefined;
  const forget = () => { if (startedId) store.remove(startedId); };
  try {
    const result = await run((task) => {
      startedId = task.taskId;
      store.add({ ...meta, taskId: task.taskId, label: task.label, startedAt: now().toISOString() });
    });
    forget();
    return result;
  } catch (error) {
    if (!(error instanceof RunwayTaskStillRunningError)) forget();
    throw error;
  }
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
 */
export const carryRunwayPendingTasks = (from: ShotPrompt[], to: ShotPrompt[]): ShotPrompt[] => {
  const current = new Map(from.map((shot) => [shot.shot, shot.runwayPendingTasks]));
  let changed = false;
  const next = to.map((shot) => {
    if (!current.has(shot.shot)) return shot;
    const tasks = current.get(shot.shot);
    if (tasks === shot.runwayPendingTasks) return shot;
    changed = true;
    const { runwayPendingTasks: _old, ...rest } = shot;
    return tasks?.length ? { ...rest, runwayPendingTasks: tasks } : rest;
  });
  return changed ? next : to;
};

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
