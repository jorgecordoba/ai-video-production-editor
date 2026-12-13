import type { ShotPrompt } from '../types';
import { carryRunwayPendingTasks } from './runwayPendingTasks.ts';

/** Flags that say work is running on a shot right now: they describe the present, not a version. */
export const SHOT_ACTIVITY_FLAGS = ['isGenerating', 'isEditing', 'isSketching', 'isFilming', 'isAngleGenerating', 'isUpscalingDraft', 'motionPromptIsGenerating'] as const;

/**
 * Undo and redo restore a shot list saved earlier, with the activity flags it had then (review 6,
 * M4): Undo cleared "filming" while the render still ran (re-enabling Film), or brought back a
 * "Filming in progress" that nothing would ever clear. The restored shots take the flags of the
 * shots now on screen instead; a shot not on screen now runs nothing.
 */
export const carryShotActivityFlags = (from: ShotPrompt[], to: ShotPrompt[]): ShotPrompt[] => {
  const current = new Map(from.map((shot) => [shot.shot, shot]));
  let changed = false;
  const next = to.map((shot) => {
    const live = current.get(shot.shot);
    let updated: ShotPrompt | null = null;
    for (const flag of SHOT_ACTIVITY_FLAGS) {
      const value = live?.[flag] || undefined;
      if ((shot[flag] || undefined) === value) continue;
      updated = updated ?? { ...shot };
      if (value) updated[flag] = value;
      else delete updated[flag];
    }
    if (!updated) return shot;
    changed = true;
    return updated;
  });
  return changed ? next : to;
};

/** The history carry of the shot list: pending tasks and activity flags stay as they are now. */
export const carryLiveShotState = (from: ShotPrompt[], to: ShotPrompt[]): ShotPrompt[] =>
  carryShotActivityFlags(from, carryRunwayPendingTasks(from, to));

/**
 * The shot a filming result goes to in a shot list: the one holding one of its tasks (the shot was
 * merged into another meanwhile), else the shot it was started on; null when neither exists.
 */
export const filmingResultHolder = (shots: ShotPrompt[], shotNumber: number, taskIds: string[]): number | null => {
  const byTask = shots.find((shot) => shot.runwayPendingTasks?.some((task) => taskIds.includes(task.taskId)));
  if (byTask) return byTask.shot;
  return shots.some((shot) => shot.shot === shotNumber) ? shotNumber : null;
};
