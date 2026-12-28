import type { MediaItem, RunwayPendingTask, ShotPrompt } from '../types';
import { applyCollectedRunwayTask } from './runwayPendingTasks.ts';
import { takesOf, withVideoVersion } from './shotTakes.ts';

/**
 * Provider jobs (Runway first, now any provider) are paid the moment they are accepted, but project.json is written only by a
 * save (none when autosave is off, none on close). This small file in the project folder is
 * rewritten whenever the set of pending tasks changes, and merged into the project on load, so a
 * paid task can always be collected (review 4, #10).
 */
export const PENDING_TASK_JOURNAL_FILE = 'pending-tasks.json';
/** The file's name before other providers were tracked (review 4, #15): still read on load. */
export const LEGACY_RUNWAY_TASK_JOURNAL_FILE = 'runway-tasks.json';

/** A paid result put on a shot since the last save: its task is gone, its take is not in project.json yet. */
export type DeliveredTake = { shot: number; urls: string[]; task?: RunwayPendingTask };
/** A generated video or image added to the Library since the last save. */
export type DeliveredMedia = Pick<MediaItem, 'id' | 'name' | 'type' | 'url' | 'source'> & Partial<Pick<MediaItem, 'generatedBy' | 'prompt' | 'duration' | 'enhancedFromDraftTaskId'>>;

export type RunwayTaskJournal = {
  version: 1;
  shots: Array<{ shot: number; tasks: RunwayPendingTask[] }>;
  video: RunwayPendingTask[];
  /**
   * Results delivered after the last save (review 6, M1). Delivery removes the task, but the take
   * lives only in memory until the next save: a close or crash in between lost a paid take. They
   * stay here until a save writes them into project.json, and come back on load.
   */
  delivered?: DeliveredTake[];
  media?: DeliveredMedia[];
};

export const buildRunwayTaskJournal = (
  shots: Pick<ShotPrompt, 'shot' | 'runwayPendingTasks'>[],
  videoTasks: RunwayPendingTask[] | undefined,
  unsaved?: { takes: DeliveredTake[]; media: DeliveredMedia[] },
): RunwayTaskJournal => ({
  version: 1,
  shots: shots.filter((shot) => shot.runwayPendingTasks?.length).map((shot) => ({ shot: shot.shot, tasks: shot.runwayPendingTasks! })),
  video: videoTasks || [],
  ...(unsaved?.takes.length ? { delivered: unsaved.takes } : {}),
  ...(unsaved?.media.length ? { media: unsaved.media } : {}),
});

/** A name for each entry, the same as in server/services/task-journal.js. */
export const taskJournalKeys = (journal: RunwayTaskJournal | null | undefined): string[] => (journal ? [
  ...[...journal.shots.flatMap((entry) => entry.tasks), ...journal.video].map((task) => `task ${task.taskId}`),
  ...(journal.delivered ?? []).map(({ shot, urls }) => `take ${shot} ${urls.join(' ')}`),
  ...(journal.media ?? []).map(({ id }) => `media ${id}`),
] : []);

/** What the journal keeps of a Library item. */
export const deliveredMedia = ({ id, name, type, url, source, generatedBy, prompt, duration, enhancedFromDraftTaskId }: DeliveredMedia): DeliveredMedia => ({
  id, name: typeof name === 'string' ? name : type, type, url, source,
  ...(generatedBy && typeof generatedBy === 'string' ? { generatedBy } : {}),
  ...(prompt && typeof prompt === 'string' ? { prompt } : {}),
  ...(duration && Number.isFinite(duration) ? { duration } : {}),
  ...(enhancedFromDraftTaskId && typeof enhancedFromDraftTaskId === 'string' ? { enhancedFromDraftTaskId } : {}),
});

/** A URL that still points at the file after a restart (not blob: or data:). */
const lastsAfterRestart = (url: string) => Boolean(url) && !/^(blob|data):/i.test(url.trim());

/**
 * What was delivered and not saved yet, in memory (one open project at a time). Recorded where a
 * result is attached; cleared up to a mark when a save that started after it succeeds, and wholly
 * when another project is opened.
 */
const createUnsavedDeliveries = () => {
  let entries: Array<{ seq: number; take?: DeliveredTake; media?: DeliveredMedia }> = [];
  let seq = 0;
  const listeners = new Set<() => void>();
  let snapshot: { takes: DeliveredTake[]; media: DeliveredMedia[] } = { takes: [], media: [] };
  const changed = () => {
    snapshot = {
      takes: entries.flatMap((entry) => (entry.take ? [entry.take] : [])),
      media: entries.flatMap((entry) => (entry.media ? [entry.media] : [])),
    };
    listeners.forEach((listener) => listener());
  };
  return {
    recordTake: (shot: number, urls: string[], task?: RunwayPendingTask) => {
      const kept = urls.filter(Boolean);
      if (!kept.length) return;
      entries = [...entries, { seq: ++seq, take: { shot, urls: kept, ...(task ? { task } : {}) } }];
      changed();
    },
    recordMedia: (item: MediaItem) => {
      if (!item.url || !lastsAfterRestart(item.url)) return;
      entries = [...entries, { seq: ++seq, media: deliveredMedia(item) }];
      changed();
    },
    /** A loaded project's results restored from the journal: kept until the next save writes them. */
    adopt: (unsaved: { takes: DeliveredTake[]; media: DeliveredMedia[] }) => {
      if (!unsaved.takes.length && !unsaved.media.length) return;
      entries = [...entries, ...unsaved.takes.map((take) => ({ seq: ++seq, take })), ...unsaved.media.map((media) => ({ seq: ++seq, media }))];
      changed();
    },
    /** Taken when a save starts: what was recorded until then is in the state it writes. */
    mark: () => seq,
    clearThrough: (mark: number) => {
      if (!entries.some((entry) => entry.seq <= mark)) return;
      entries = entries.filter((entry) => entry.seq > mark);
      changed();
    },
    clear: () => {
      if (!entries.length) return;
      entries = [];
      changed();
    },
    current: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
};
export const unsavedDeliveries = createUnsavedDeliveries();

const isTask = (value: unknown): value is RunwayPendingTask => Boolean(
  value && typeof value === 'object'
    && typeof (value as RunwayPendingTask).taskId === 'string' && (value as RunwayPendingTask).taskId
    && ['video', 'draft-enhance', 'image'].includes((value as RunwayPendingTask).kind),
);

/** A task read from a file: its label shown as plain text, at most 200 characters (#35 review). */
const cleanTask = (task: RunwayPendingTask): RunwayPendingTask => {
  const label = typeof task.label === 'string' ? task.label : 'Task';
  return label.length > 200 ? { ...task, label: `${label.slice(0, 199)}…` } : label === task.label ? task : { ...task, label };
};

/** The project's task list as read from project.json: valid tasks only, labels cleaned. */
export const loadedTaskList = (value: unknown): RunwayPendingTask[] => (Array.isArray(value) ? value.filter(isTask).map(cleanTask) : []);

/**
 * Image tasks whose image is already in the Library (its item id ends with the task id): the task
 * was delivered after the last save, so Collect must not be offered again (#35 review).
 */
const withoutCollectedImageTasks = (tasks: RunwayPendingTask[] | undefined, media: MediaItem[]) => {
  if (!tasks?.some((task) => task?.kind === 'image')) return tasks;
  const kept = tasks.filter((task) => !(task?.kind === 'image' && media.some((item) => typeof item?.id === 'string' && item.id.endsWith(`-${task.taskId}`))));
  return kept.length === tasks.length ? tasks : kept;
};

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
        .map((entry) => ({ shot: Number(entry.shot), tasks: entry.tasks.filter(isTask).map(cleanTask) })),
      video: loadedTaskList(value.video),
      ...(Array.isArray(value.delivered) ? {
        delivered: value.delivered
          .filter((entry) => entry && Number.isFinite(entry.shot) && Array.isArray(entry.urls))
          .map((entry) => ({ shot: Number(entry.shot), urls: entry.urls.filter((url) => typeof url === 'string' && url), ...(isTask(entry.task) ? { task: entry.task } : {}) }))
          .filter((entry) => entry.urls.length),
      } : {}),
      ...(Array.isArray(value.media) ? {
        media: value.media.filter((item) => item && typeof item.id === 'string' && typeof item.url === 'string' && /^(?!javascript:|data:(?!image\/|video\/|audio\/))./i.test(item.url.trim())
          && (item.type === 'video' || item.type === 'image' || item.type === 'audio')).map(deliveredMedia),
      } : {}),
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

/**
 * Put back what was delivered after the last save (review 6, M1). A take goes on its shot, unless
 * the shot already has it; one whose shot is not in the project (merged, or never saved) goes to the
 * Library. A take whose URL does not survive a restart (blob:) cannot come back as a file: its task
 * is listed again so it can be collected. Library items come back when the Library lacks them.
 */
export const restoreDeliveredResults = <S extends ShotPrompt>(
  shots: S[],
  videoTasks: RunwayPendingTask[] | undefined,
  mediaItems: MediaItem[],
  journal: RunwayTaskJournal | null,
): { shots: S[]; videoTasks: RunwayPendingTask[] | undefined; mediaItems: MediaItem[]; restored: number; unsaved: { takes: DeliveredTake[]; media: DeliveredMedia[] } } => {
  const unsaved: { takes: DeliveredTake[]; media: DeliveredMedia[] } = { takes: [], media: [] };
  if (!journal || (!journal.delivered?.length && !journal.media?.length)) return { shots, videoTasks: withoutCollectedImageTasks(videoTasks, mediaItems), mediaItems, restored: 0, unsaved };
  let nextShots = shots;
  let nextTasks = videoTasks;
  let nextMedia = mediaItems;
  let restored = 0;
  const knownTask = (taskId: string) => nextShots.some((shot) => shot.runwayPendingTasks?.some((task) => task.taskId === taskId))
    || (nextTasks || []).some((task) => task.taskId === taskId);
  const knownUrl = (url: string) => nextShots.some((shot) => takesOf(shot).includes(url) || (shot.runwayDrafts || []).some((draft) => draft.upscaledUrl === url))
    || nextMedia.some((item) => item.url === url);
  for (const entry of journal.delivered || []) {
    if (entry.task && knownTask(entry.task.taskId)) continue;
    const missing = entry.urls.filter((url) => !knownUrl(url));
    if (!missing.length) continue;
    const lasting = missing.filter(lastsAfterRestart);
    const holder = nextShots.find((shot) => shot.shot === entry.shot);
    if (lasting.length) {
      if (holder) {
        nextShots = nextShots.map((shot) => {
          if (shot !== holder) return shot;
          const task = entry.task;
          return lasting.reduce<S>((acc, url) => (task
            ? applyCollectedRunwayTask(acc, task, { id: task.taskId, name: '', type: 'video', url, source: 'generated' }) as S
            : withVideoVersion(acc, url)), shot);
        });
      } else {
        nextMedia = [...nextMedia, ...lasting.map((url, index): MediaItem => ({
          id: `recovered-${entry.task?.taskId || entry.shot}-${index}`,
          name: `Shot ${entry.shot} take (recovered)`,
          type: 'video',
          url,
          source: 'generated',
          ...(entry.task?.duration ? { duration: entry.task.duration } : {}),
        }))];
      }
      restored += lasting.length;
      unsaved.takes.push({ ...entry, urls: lasting });
    } else if (entry.task) {
      const task = entry.task;
      if (holder) nextShots = nextShots.map((shot) => (shot === holder ? { ...shot, runwayPendingTasks: [...(shot.runwayPendingTasks || []), task] } : shot));
      else nextTasks = [...(nextTasks || []), task];
      restored += 1;
    }
  }
  const known = new Set(nextMedia.flatMap(({ id, url }) => [`id ${id}`, `url ${url}`]));
  if (journal.media?.length) nextMedia = [...nextMedia];
  for (const item of journal.media || []) {
    if (known.has(`id ${item.id}`) || known.has(`url ${item.url}`)) continue;
    known.add(`id ${item.id}`).add(`url ${item.url}`);
    nextMedia.push({ ...item });
    restored += 1;
    unsaved.media.push(item);
  }
  return { shots: nextShots, videoTasks: withoutCollectedImageTasks(nextTasks, nextMedia), mediaItems: nextMedia, restored, unsaved };
};

