import type { UsageEntry, UsageRecord } from '../types';
import { priceUsage } from '../utils/usagePrice';
import { setUsageLedger } from './appState.ts';
import { getEffectiveCostRates } from './effectiveCostRates.ts';

/** Adds paid work to the project's record. Its amount is saved now: a price read later must not change what was already spent (#75). */
export const recordUsage = (record: UsageRecord) => {
    const { listed: _listed, ...entry } = record;
    let priced: UsageEntry = { ...entry, usd: null };
    try { priced = priceUsage(record, getEffectiveCostRates()); } catch (error) { console.error('Usage price failed', error); }
    setUsageLedger((prev) => ({ ...prev, entries: [...prev.entries, priced] }));
};
