import type { ShotPrompt } from '../types';
import { carryRunwayPendingTasks } from './runwayPendingTasks.ts';
import { relabelScenes } from './shotEditing.ts';

/** Flags that say work is running on a shot right now: they describe the present, not a version. */
export const SHOT_ACTIVITY_FLAGS = ['isGenerating', 'isEditing', 'isSketching', 'isFilming', 'isAngleGenerating', 'isUpscalingDraft', 'retouching', 'motionPromptIsGenerating'] as const;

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
      if (value) (updated as Record<string, unknown>)[flag] = value;
      else delete updated[flag];
    }
    if (!updated) return shot;
    changed = true;
    return updated;
  });
  return changed ? next : to;
};

const isWorking = (shot: ShotPrompt) => SHOT_ACTIVITY_FLAGS.some((flag) => Boolean(shot[flag]));

/**
 * A shot with work running now stays when the restored state does not have it (#42 review): redoing a
 * delete, or undoing past the shot's creation, while it films. Before, the shot left under the
 * running render, so a Runway task accepted afterwards had no shot to be recorded on (it could not
 * be collected) and the take had nowhere to go. It keeps its place by shot number, like a shot
 * holding a pending task (carryRunwayPendingTasks).
 */
export const keepWorkingShots = (from: ShotPrompt[], to: ShotPrompt[]): ShotPrompt[] => {
  const restored = new Set(to.map((shot) => shot.shot));
  const kept = from.filter((shot) => !restored.has(shot.shot) && isWorking(shot));
  if (!kept.length) return to;
  const next = [...to];
  for (const shot of kept) {
    const at = next.findIndex((entry) => entry.shot > shot.shot);
    next.splice(at < 0 ? next.length : at, 0, shot);
  }
  return next;
};

/**
 * The history carry of the shot list: pending tasks, activity flags and working shots stay as they
 * are now. Shots kept that the restored state lacks get their scenes relabelled, so two shots never
 * show the same label (redoing a delete relabelled the shot after them into their place).
 */
export const carryLiveShotState = (from: ShotPrompt[], to: ShotPrompt[]): ShotPrompt[] => {
  const carried = keepWorkingShots(from, carryShotActivityFlags(from, carryRunwayPendingTasks(from, to)));
  const restored = new Set(to.map((shot) => shot.shot));
  const kept = carried.filter((shot) => !restored.has(shot.shot));
  if (!kept.length) return carried;
  return relabelScenes(carried, kept.map((shot) => (Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null)));
};

/**
 * The shot a filming result goes to in a shot list: the one holding one of its tasks (the shot was
 * merged into another meanwhile), else the shot it was started on; null when neither exists.
 */
export const filmingResultHolder = (shots: ShotPrompt[], shotNumber: number, taskIds: string[]): number | null => {
  const byTask = shots.find((shot) => shot.runwayPendingTasks?.some((task) => taskIds.includes(task.taskId)));
  if (byTask) return byTask.shot;
  return shots.some((shot) => shot.shot === shotNumber) ? shotNumber : null;
};
