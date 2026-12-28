import { backend, type PaidJob } from '../backend/client.ts';
import { providerJobs } from './providerTasks.ts';

/**
 * Paid requests of the open project that nobody knows the end of (#127): no clear answer came, or the app closed before
 * the result. They stay here until the user says that they were checked, or their result arrives.
 */
let jobs: readonly PaidJob[] = [];
let asked = 0;
let shownFor: string | undefined;
const listeners = new Set<() => void>();

export const lostPaidJobs = {
  current: () => jobs,
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  /** Reads the record again. Answers what it says now. */
  refresh: async (): Promise<readonly PaidJob[]> => {
    const mine = ++asked;
    const folderPath = providerJobs.folder() ?? '';
    // Those of the project that was open before are not shown over this one.
    if (shownFor !== folderPath) { shownFor = folderPath; if (jobs.length) { jobs = []; listeners.forEach((listener) => listener()); } }
    let found: PaidJob[];
    try {
      found = (await backend().paidJobs?.open({ folderPath }) ?? []).filter((job) => job.state === 'unknown');
    } catch (error) {
      console.warn('[paid jobs] the record could not be read', error);
      return jobs;
    }
    // Another project was opened, or it was asked again, meanwhile.
    if (mine === asked && (providerJobs.folder() ?? '') === folderPath) { jobs = found; listeners.forEach((listener) => listener()); }
    return found;
  },
  checked: async (jobId: string) => {
    await backend().paidJobs?.checked({ jobIds: [jobId] });
    await lostPaidJobs.refresh();
  },
};
