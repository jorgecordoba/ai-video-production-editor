import type { MediaItem } from '../types';
import type { AtEnd } from './paidSubmit.ts';
import { providerJobs } from './providerTasks.ts';

/**
 * Paid results that no Collect can fetch again: the provider answers in the request itself, or its task has no Collect
 * (#118). The app is the only one that has them, so one that arrives after another project was opened goes to the project
 * it was made for, whatever its caller does with the answer.
 */
/** Says whether all of them have a place now. */
type Keeper = (scope: number, items: MediaItem[]) => Promise<boolean> | boolean;
const nobody: Keeper = () => false;
let keep = nobody;
const running = new Map<symbol, number | undefined>();
/** Given to the open project, and not in a save of it yet: a project is left some time after its last save (the user picks the next one). */
let handed: Array<{ scope: number | undefined; at: number; item: MediaItem }> = [];
/** One that its caller made into something else (cut, resized) is in no save as it came. */
const CHANGED_MS = 30_000;
/** When the last task that a Collect could fetch ended here: it is on no list any more, and may be only in this page. */
let endedAt = 0;
providerJobs.subscribe((event) => { if (event.type === 'ended' && !event.kept && (event.scope === undefined || event.scope === providerJobs.scope())) endedAt = Date.now(); });
const holds = (value: unknown, url: string): boolean => value === url || (typeof value === 'object' && value !== null && Object.values(value).some((entry) => holds(entry, url)));

export const paidMedia = {
  /** App sets who writes into a project that was left. */
  setKeeper: (keeper: Keeper | null) => { keep = keeper ?? nobody; },
  /** How many are being made for the open project. */
  runningCount: () => [...running.values()].filter((scope) => scope === providerJobs.scope()).length,
  /** A save that began at `startedAt` wrote `state`. */
  saved: (state: unknown, startedAt: number) => { handed = handed.filter(({ at, item }) => at > startedAt || (startedAt - at < CHANGED_MS && !holds(state, item.url))); },
  /** Whether one came since then that no save has: it is not left for the next autosave (#167). */
  isWaitingSince: (at: number) => (endedAt > at && Date.now() - endedAt < CHANGED_MS) || handed.some((entry) => entry.at > at && entry.scope === providerJobs.scope()),
  /** What the project that is being left never saved. */
  takeUnsaved: (scope: number): MediaItem[] => {
    const items = handed.filter((entry) => entry.scope === scope).map(({ item }) => item);
    handed = [];
    endedAt = 0;
    return items;
  },
};

/**
 * `make` gives its `atEnd` to `submitPaid` and `untilPaidTaskEnds`: the record of the work says that it ended only when
 * its result is where it belongs. If it failed, or could not be kept, after its project was left, it stays: that project says it.
 */
export const forItsProject = async <T extends MediaItem | MediaItem[]>(make: (atEnd: AtEnd) => Promise<T>): Promise<T> => {
  const scope = providerJobs.scope();
  const isLeft = () => scope !== undefined && scope !== providerJobs.scope();
  const work = Symbol('paid media');
  const ends: Array<() => unknown> = [];
  const end = () => { for (const each of ends) each(); };
  running.set(work, scope);
  try {
    const made = await make(Object.assign((each: () => unknown) => { ends.push(each); }, { scope }));
    // Before the caller gets it: one that does not want it any more may free its address.
    const items: MediaItem[] = Array.isArray(made) ? made : [made];
    if (!isLeft()) { handed.push(...items.map((item) => ({ scope, at: Date.now(), item }))); end(); } else if (await keep(scope!, items)) end();
    return made;
  } catch (error) {
    if (!isLeft()) end();
    throw error;
  } finally {
    running.delete(work);
  }
};

/** For what is of no project (the sample of a voice): its end is written at once. */
export const alone: typeof forItsProject = (make) => make(Object.assign((end: () => unknown) => { end(); }, { isAlone: true }));
