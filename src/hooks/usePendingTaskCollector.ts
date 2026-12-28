import { useState } from 'react';
import type { MediaItem, RunwayPendingTask } from '../types';
import { providerLabel, TaskStillRunningError } from '../services/providerTasks';
import { paidTaskEnder } from '../services/paidSubmit';
import { collectTaskResults } from '../services/runwayVideoModels';
import { runwayTasksInFlight, withoutPendingTask } from '../utils/runwayPendingTasks';

/**
 * Collect and Forget for tasks in the project's task list that a workspace shows (Images: #35,
 * #118). Same rules as the Video workspace: a task this session still waits for is
 * not collected (it delivers by itself); a task still running stays; one that ended without a
 * result is dropped.
 */
export const usePendingTaskCollector = (opts: {
  tasks: RunwayPendingTask[];
  onTasksChange?: (update: (prev: RunwayPendingTask[]) => RunwayPendingTask[]) => void;
  projectPath?: string | null;
  onAdd: (item: MediaItem) => void;
  setStatus: (message: string) => void;
  /** Where a collected result goes, for the status line. */
  destination: string;
  /** Still the project Collect was pressed in (App's session check). */
  isProjectCurrent?: () => boolean;
}) => {
  const [collectingTaskIds, setCollectingTaskIds] = useState<string[]>([]);
  const ended = paidTaskEnder();
  const remove = (taskId: string) => { opts.onTasksChange?.((prev) => withoutPendingTask(prev, taskId)); ended(taskId); };

  const collectTask = async (taskId: string) => {
    const pending = opts.tasks.find((task) => task.taskId === taskId);
    // Checked and marked at once, in a set every view shares: a double click, or Collect again after
    // leaving and coming back while this runs, does not fetch and record the result twice (#35 review).
    // While marked, the list shows the task as running and leaving the project asks first.
    if (!pending || runwayTasksInFlight.has(taskId)) return;
    runwayTasksInFlight.add(taskId);
    const name = providerLabel(pending.provider);
    setCollectingTaskIds((prev) => [...prev, taskId]);
    try {
      const items = await collectTaskResults(pending, opts.projectPath, opts.setStatus);
      // Another project opened meanwhile: they are not added there, so the task stays to collect again.
      if (opts.isProjectCurrent && !opts.isProjectCurrent()) return;
      items.forEach(opts.onAdd);
      remove(taskId);
      opts.setStatus(`${name} result collected and added to ${opts.destination}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof TaskStillRunningError) {
        opts.setStatus(`The ${name} task is still not done. ${message}`);
      } else if (!opts.isProjectCurrent || opts.isProjectCurrent()) {
        remove(taskId);
        opts.setStatus(`${name} task could not be collected: ${message}`);
      }
    } finally {
      runwayTasksInFlight.delete(taskId);
      setCollectingTaskIds((prev) => prev.filter((id) => id !== taskId));
    }
  };

  const forgetTask = (taskId: string) => {
    const name = providerLabel(opts.tasks.find((task) => task.taskId === taskId)?.provider);
    if (!window.confirm(`Stop tracking this ${name} task? ${name} bills it once started; if it finished, its result will not be added.`)) return;
    remove(taskId);
  };

  return { collectingTaskIds, collectTask, forgetTask };
};
