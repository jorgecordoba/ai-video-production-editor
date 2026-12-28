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

export const paidMedia = {
  /** App sets who writes into a project that was left. */
  setKeeper: (keeper: Keeper | null) => { keep = keeper ?? nobody; },
  /** How many are being made for the open project. */
  runningCount: () => [...running.values()].filter((scope) => scope === providerJobs.scope()).length,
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
    if (!isLeft() || await keep(scope!, Array.isArray(made) ? made : [made])) end();
    return made;
  } catch (error) {
    if (!isLeft()) end();
    throw error;
  } finally {
    running.delete(work);
  }
};

/** For what is of no project (the sample of a voice): its end is written at once. */
export const alone: typeof forItsProject = (make) => make((end) => { end(); });
