import type { RunwayPendingTask, ShotPrompt } from '../types';

/**
 * Provider jobs (Runway first, now any provider) are paid the moment they are accepted, but project.json is written only by a
 * save (none when autosave is off, none on close). This small file in the project folder is
 * rewritten whenever the set of pending tasks changes, and merged into the project on load, so a
 * paid task can always be collected (review 4, #10).
 */
export const PENDING_TASK_JOURNAL_FILE = 'pending-tasks.json';
/** The file's name before other providers were tracked (review 4, #15): still read on load. */
export const LEGACY_RUNWAY_TASK_JOURNAL_FILE = 'runway-tasks.json';

export type RunwayTaskJournal = {
  version: 1;
  shots: Array<{ shot: number; tasks: RunwayPendingTask[] }>;
  video: RunwayPendingTask[];
};

export const buildRunwayTaskJournal = (shots: Pick<ShotPrompt, 'shot' | 'runwayPendingTasks'>[], videoTasks: RunwayPendingTask[] | undefined): RunwayTaskJournal => ({
  version: 1,
  shots: shots.filter((shot) => shot.runwayPendingTasks?.length).map((shot) => ({ shot: shot.shot, tasks: shot.runwayPendingTasks! })),
  video: videoTasks || [],
});

const isTask = (value: unknown): value is RunwayPendingTask => Boolean(
  value && typeof value === 'object'
    && typeof (value as RunwayPendingTask).taskId === 'string' && (value as RunwayPendingTask).taskId
    && ((value as RunwayPendingTask).kind === 'video' || (value as RunwayPendingTask).kind === 'draft-enhance'),
);

/** The journal in a file's text, or null when it is missing or not a journal. */
export const parseRunwayTaskJournal = (text: string | null | undefined): RunwayTaskJournal | null => {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<RunwayTaskJournal>;
    if (!value || value.version !== 1) return null;
    return {
      version: 1,
      shots: (Array.isArray(value.shots) ? value.shots : [])
        .filter((entry) => entry && Number.isFinite(entry.shot) && Array.isArray(entry.tasks))
        .map((entry) => ({ shot: Number(entry.shot), tasks: entry.tasks.filter(isTask) })),
      video: (Array.isArray(value.video) ? value.video : []).filter(isTask),
    };
  } catch {
    return null;
  }
};

/**
 * Add the journal's tasks that the loaded project does not know (it was saved before they were
 * accepted). Tasks are never removed: one the project still lists may have been collected after the
 * last save, but then its take was not saved either, so collecting it again is right. A task whose
 * shot is not in the project (a new shot never saved) goes to the Video workspace's list, where it
 * can still be collected into the Library.
 */
export const mergeRunwayTaskJournal = <S extends Pick<ShotPrompt, 'shot' | 'runwayPendingTasks'>>(
  shots: S[],
  videoTasks: RunwayPendingTask[] | undefined,
  journal: RunwayTaskJournal | null,
): { shots: S[]; videoTasks: RunwayPendingTask[] | undefined; added: number } => {
  if (!journal) return { shots, videoTasks, added: 0 };
  const known = new Set<string>([
    ...shots.flatMap((shot) => (shot.runwayPendingTasks || []).map((task) => task.taskId)),
    ...(videoTasks || []).map((task) => task.taskId),
  ]);
  const byShot = new Map<number, RunwayPendingTask[]>();
  const orphans: RunwayPendingTask[] = [];
  const shotNumbers = new Set(shots.map((shot) => shot.shot));
  for (const entry of journal.shots) {
    for (const task of entry.tasks) {
      if (known.has(task.taskId)) continue;
      known.add(task.taskId);
      if (shotNumbers.has(entry.shot)) byShot.set(entry.shot, [...(byShot.get(entry.shot) || []), task]);
      else orphans.push(task);
    }
  }
  for (const task of journal.video) {
    if (known.has(task.taskId)) continue;
    known.add(task.taskId);
    orphans.push(task);
  }
  const added = orphans.length + [...byShot.values()].reduce((sum, list) => sum + list.length, 0);
  if (!added) return { shots, videoTasks, added: 0 };
  return {
    shots: shots.map((shot) => (byShot.has(shot.shot) ? { ...shot, runwayPendingTasks: [...(shot.runwayPendingTasks || []), ...byShot.get(shot.shot)!] } : shot)),
    videoTasks: orphans.length ? [...(videoTasks || []), ...orphans] : videoTasks,
    added,
  };
};
