import type { UsageRecord } from '../types';
import { isMockJob, isPaidFor } from './providerMode.ts';

type UsageListener = (entry: UsageRecord) => void;

const listeners = new Set<UsageListener>();

const buildId = () => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `usage_${Date.now()}_${Math.random().toString(16).slice(2)}`;
};

export const subscribeUsage = (listener: UsageListener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const recordUsage = (
  entry: Omit<UsageRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  /** The provider's id of the job, where it is known: it tells better than the mode what was paid. */
  jobId?: string,
) => {
  const normalized: UsageRecord = {
    id: entry.id || buildId(),
    createdAt: entry.createdAt || new Date().toISOString(),
    provider: entry.provider,
    model: entry.model,
    kind: entry.kind,
    units: entry.units,
    unitLabel: entry.unitLabel,
    note: entry.note,
    ...(entry.listed !== undefined ? { listed: entry.listed } : {}),
  };
  // #124: what the app answered itself was not paid.
  if (jobId ? isMockJob(jobId) : !isPaidFor(entry.provider, entry.model ?? '')) return normalized;
  // Called between paying for a file and handing it over: a failure here must not lose the file.
  listeners.forEach((listener) => {
    try { listener(normalized); } catch (error) { console.error('Usage record failed', error); }
  });
  return normalized;
};
