import type { RunwayPendingTask, ShotPrompt } from '../types';
import { buildRunwayTaskJournal, type RunwayTaskJournal } from './runwayTaskJournal.ts';

/**
 * Work started in one project can finish after another project was opened (review 4, #16). Its
 * results are applied by shot number, so they must not reach the project that is open now. The
 * App keeps, per replaced project, what it had when it was replaced; a late write only adds the
 * pending tasks it carries to that project's task journal (pending-tasks.json), so a task the
 * provider accepted after the switch can still be collected when that project is reopened.
 * Takes, prompts and removals are not applied: the task stays in the journal, and Collect gets
 * its result again.
 */
export type ReplacedProject = {
  folderPath: string | null;
  shots: ShotPrompt[];
  videoTasks: RunwayPendingTask[];
  journal: RunwayTaskJournal;
};

export const replacedProject = (folderPath: string | null, shots: ShotPrompt[], videoTasks: RunwayPendingTask[]): ReplacedProject => ({
  folderPath,
  shots,
  videoTasks,
  journal: buildRunwayTaskJournal(shots, videoTasks),
});

/** The tasks of both journals, each once (by task id), per shot and in the video list. */
export const unionTaskJournals = (base: RunwayTaskJournal, extra: RunwayTaskJournal): RunwayTaskJournal => {
  const known = new Set([...base.shots.flatMap((entry) => entry.tasks), ...base.video].map((task) => task.taskId));
  const shots = base.shots.map((entry) => ({ ...entry, tasks: [...entry.tasks] }));
  for (const entry of extra.shots) {
    const fresh = entry.tasks.filter((task) => !known.has(task.taskId));
    if (!fresh.length) continue;
    fresh.forEach((task) => known.add(task.taskId));
    const target = shots.find((item) => item.shot === entry.shot);
    if (target) target.tasks.push(...fresh);
    else shots.push({ shot: entry.shot, tasks: fresh });
  }
  const video = [...base.video, ...extra.video.filter((task) => !known.has(task.taskId) && known.add(task.taskId))];
  return { version: 1, shots, video };
};

const taskCount = (journal: RunwayTaskJournal) => journal.shots.reduce((sum, entry) => sum + entry.tasks.length, 0) + journal.video.length;

/**
 * Apply a late shot update to a replaced project: only the pending tasks it adds are kept.
 * Returns the new journal, or null when nothing was added.
 */
export const lateShotUpdate = (project: ReplacedProject, update: (prev: ShotPrompt[]) => ShotPrompt[]): RunwayTaskJournal | null => {
  const next = unionTaskJournals(project.journal, buildRunwayTaskJournal(update(project.shots), []));
  return taskCount(next) > taskCount(project.journal) ? next : null;
};

/** The same for a late update of the Video workspace's task list. */
export const lateVideoTaskUpdate = (project: ReplacedProject, update: (prev: RunwayPendingTask[]) => RunwayPendingTask[]): RunwayTaskJournal | null => {
  const next = unionTaskJournals(project.journal, buildRunwayTaskJournal([], update(project.videoTasks)));
  return taskCount(next) > taskCount(project.journal) ? next : null;
};

/**
 * Where a provider job event goes (#35 review): the open project's list, or the project it was
 * started in when that one was left. A project left and opened again (A → B → A) is the open one:
 * writing through its old session would replace the reopened project's journal with an older copy.
 */
export const jobEventTarget = (scope: number | undefined, openSession: number, left: Map<number, Pick<ReplacedProject, 'folderPath'>>, openPath: string | null | undefined): 'open' | 'left' => {
  if (scope === undefined || scope === openSession) return 'open';
  const project = left.get(scope);
  if (!project) return 'open';
  return project.folderPath && project.folderPath === openPath ? 'open' : 'left';
};
