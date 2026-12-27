/**
 * What each generation cost, kept with its usage record (#75). Prices are read again on every start, so an amount
 * calculated later with today's rate would change what was already spent. Pure: no React, no storage.
 */
import type { CostRate, ListedPrice, UsageEntry, UsageKind, UsageProvider, UsageRecord, UsageUnit } from '../types.ts';
import { normalizeModelForRateLookup, rateTitle } from './generationPricing.ts';
import { imagePrice, type ImagePriceRequest } from './imagePrices.ts';
import { priceRow, priceUpdatedText, ratePrice } from './providerPrices.ts';
import { isPricedByOutput, upscalePrice } from './upscalePrices.ts';
import type { UpscaledOutput } from './upscaleRequest.ts';

const roundUsd = (usd: number) => Math.round(usd * 100000) / 100000;
/** Past a billion it is a damaged file, and could turn the totals into infinity. */
const isAmount = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1e9;
const unitsOf = (entry: UsageEntry) => (isAmount(entry.units) ? entry.units : 0);

/** The provider's price for the images a request returned, by its size and references; undefined when the app has none, and the model's rate is used. */
export const listedImages = (model: string, request: Partial<ImagePriceRequest>, count = 1): ListedPrice | undefined => {
  const price = imagePrice(model, { imageSize: '1K', aspectRatio: '16:9', images: 0, ...request });
  return price?.usd == null ? undefined : { usd: price.usd * count, date: price.updatedAt };
};

/** Seedream on fal without an aspect ratio makes a 2K image, which costs more than the size the windows ask for. */
export const listedFalSeedream2K = (version: '5.0-pro' | '5.5' | undefined, images: number): ListedPrice => {
  const { values, date } = priceRow(version === '5.5' ? 'fal:seedream-5.5' : 'fal:seedream-5.0-pro');
  return { usd: values[1] + values[2] * (version === '5.5' ? images : Math.max(0, images - 1)), date };
};

const GEMINI_IMAGES = new Map([['gemini-3.1-flash-image', 'nano'], ['gemini-nano-banana-2.1', 'nano-21'], ['gemini-nano-banana-3', 'nano-3'], ['gemini-3-pro-image', 'gemini-pro']]);
/** The same for Google's own API, by its model id. */
export const listedGeminiImage = (model: string, imageSize: string, aspectRatio: string, images: number): ListedPrice | undefined => {
  const id = GEMINI_IMAGES.get(model);
  return id && (imageSize === '1K' || imageSize === '2K' || imageSize === '4K') ? listedImages(id, { imageSize, aspectRatio, images }) : undefined;
};

/** The same for an upscale. Null: the price depends on an output that is not known, so no other price stands for it. */
export const listedUpscale = (model: string, output: UpscaledOutput | null): ListedPrice | null | undefined =>
  (isPricedByOutput(model) ? output && upscalePrice(model, output) : undefined);

const rateLookup = (rates: readonly CostRate[]) => {
  const byKey = new Map<string, CostRate>();
  rates.forEach((rate) => byKey.set(`${rate.provider}:${rate.model ? normalizeModelForRateLookup(rate.model) : ''}:${rate.kind}`, rate));
  /** The model's own rate or its provider's average; never another model's. */
  return (entry: UsageEntry) => (entry.model && byKey.get(`${entry.provider}:${normalizeModelForRateLookup(entry.model)}:${entry.kind}`)) || byKey.get(`${entry.provider}::${entry.kind}`);
};

type Priced = Pick<UsageEntry, 'usd' | 'priceDate'>;
const UNKNOWN: Priced = { usd: null };

const byRate = (entry: UsageEntry, rate: CostRate | undefined): Priced => {
  if (entry.provider === 'local') return { usd: 0 };
  // A rate just added has 0 until the user types one, and 0 seconds means the length was not read: neither is free.
  if (!rate || !isAmount(rate.unitCost) || (rate.unitCost === 0 && !rate.custom) || (unitsOf(entry) === 0 && entry.unitLabel !== 'credit')) return UNKNOWN;
  const usd = roundUsd(rate.unitCost * (entry.rateUnits || unitsOf(entry)));
  return isAmount(usd) ? { usd, ...(rate.priceDate ? { priceDate: rate.priceDate } : {}) } : UNKNOWN;
};

/** The record as it is saved, with its amount: a rate the user typed goes first, then the provider's price for this request, then the model's rate. */
export const priceUsage = ({ listed, ...record }: UsageRecord, rates: readonly CostRate[]): UsageEntry => {
  const rate = rateLookup(rates)(record);
  // As in the Images window: a typed rate is for the model's basic image, and a larger one costs more in proportion. Upscales use it as it is, as their window does.
  const base = rate && listed && isAmount(listed.usd) && !isPricedByOutput(record.model) ? ratePrice(rate.id)?.usd : undefined;
  const entry: UsageEntry = base && listed ? { ...record, rateUnits: Number((listed.usd / base).toPrecision(6)) } : record;
  if (rate?.priceDate === 'user' || listed === undefined) return { ...entry, ...byRate(entry, rate) };
  if (!listed || !isAmount(listed.usd)) return { ...entry, ...UNKNOWN, exact: true };
  return { ...entry, usd: roundUsd(listed.usd), ...(listed.date ? { priceDate: listed.date } : {}), exact: true };
};

const text = (value: unknown, fallback: string) => (typeof value === 'string' && value ? value : fallback);
/** The records of an opened project, which can be damaged or written by someone else. None is dropped: what cannot be read has no price. */
export const openedUsage = (entries: readonly UsageEntry[]): UsageEntry[] => entries.map((entry) => {
  const { model, note, usd, priceDate, exact, rateUnits, ...rest } = entry;
  return {
    ...rest,
    id: text(entry.id, ''),
    provider: text(entry.provider, 'unknown') as UsageProvider,
    kind: text(entry.kind, 'other') as UsageKind,
    unitLabel: text(entry.unitLabel, 'request') as UsageUnit,
    createdAt: text(entry.createdAt, ''),
    units: unitsOf(entry),
    ...(typeof model === 'string' && model ? { model } : {}),
    ...(typeof note === 'string' ? { note } : {}),
    ...(usd === null || isAmount(usd) ? { usd } : {}),
    ...(typeof priceDate === 'string' && /^(user|\d{4}-\d{2}-\d{2})$/.test(priceDate) ? { priceDate } : {}),
    ...(exact === true ? { exact } : {}),
    ...(isAmount(rateUnits) && rateUnits > 0 ? { rateUnits } : {}),
  };
});

/** A record from before #75, or from a damaged file: it has no amount and is calculated with today's rate. */
const isSaved = (entry: UsageEntry) => entry.usd === null || isAmount(entry.usd);

/** The record at today's rate, or itself when that changes nothing or would lose the price of its own size. */
const atTodaysRate = (entry: UsageEntry, rate: CostRate | undefined): UsageEntry => {
  if (!isSaved(entry) || (entry.exact && rate?.priceDate !== 'user')) return entry;
  const priced = byRate(entry, rate);
  if (priced.usd == null || priced.usd === entry.usd) return entry;
  const { usd: _usd, priceDate: _date, exact: _exact, ...rest } = entry;
  return { ...rest, ...priced };
};

export type UsageLine = {
  key: string;
  provider: UsageProvider;
  kind: UsageKind;
  model?: string;
  label: string;
  units: number;
  unitLabel: string;
  /** Dollars of the records with a price. */
  cost: number;
  /** Dollars per unit of those records, an average when `varies`; null when none has a price. */
  unitCost: number | null;
  varies: boolean;
  /** Records with a price, and without a known one: these are not in `cost`. */
  priced: number;
  unknown: number;
  /** Records from before amounts were saved, at today's rate. */
  approximate: number;
  /** Records that today's rate would change, and what the line would then cost. */
  outdated: number;
  recalculatedCost: number;
  title?: string;
};

const lineKey = (entry: UsageEntry) => `${entry.provider}:${entry.model || ''}:${entry.kind}`;
const savedTitle = (date: string | undefined) => (date === 'user' ? 'Saved with each generation, at the rate typed in this project' : date
  ? `Saved with each generation. ${priceUpdatedText(date)} from the provider's list price. The provider bills the final amount.`
  : 'Saved with each generation, at an estimate kept in the app');

export const summarizeUsage = (entries: readonly UsageEntry[], rates: readonly CostRate[]) => {
  const rateOf = rateLookup(rates);
  type Draft = UsageLine & { pricedUnits: number; unitCosts: Set<number>; titles: Set<string> };
  const lines = new Map<string, Draft>();
  for (const entry of entries) {
    const key = lineKey(entry);
    const rate = rateOf(entry);
    let line = lines.get(key);
    if (!line) {
      line = {
        key, provider: entry.provider, kind: entry.kind, model: entry.model, label: rate?.label || entry.model || `${entry.provider} ${entry.kind}`,
        units: 0, unitLabel: entry.unitLabel, cost: 0, unitCost: null, varies: false, priced: 0, unknown: 0, approximate: 0, outdated: 0, recalculatedCost: 0,
        pricedUnits: 0, unitCosts: new Set(), titles: new Set(),
      };
      lines.set(key, line);
    }
    const saved = isSaved(entry);
    const { usd, priceDate } = saved ? entry : byRate(entry, rate);
    const units = unitsOf(entry);
    line.units += units;
    if (usd == null) line.unknown += 1;
    else {
      line.cost += usd;
      line.priced += 1;
      line.pricedUnits += units;
      if (units > 0 && line.unitCosts.size < 2) line.unitCosts.add(Number((usd / units).toPrecision(3)));
      if (!saved) line.approximate += 1;
      line.titles.add(saved ? savedTitle(priceDate) : `Recorded before the app saved amounts: calculated with today's rate. ${rateTitle(rate) ?? ''}`.trim());
    }
    const today = atTodaysRate(entry, rate);
    if (today !== entry) line.outdated += 1;
    line.recalculatedCost += (today === entry ? usd : today.usd) ?? 0;
  }
  const done = [...lines.values()].map(({ pricedUnits, unitCosts, titles, ...line }): UsageLine => ({
    ...line,
    cost: roundUsd(line.cost),
    recalculatedCost: roundUsd(line.recalculatedCost),
    unitCost: pricedUnits > 0 ? line.cost / pricedUnits : null,
    varies: unitCosts.size > 1,
    title: (titles.size > 6 ? [...[...titles].slice(0, 6), `…and ${titles.size - 6} more prices`] : [...titles]).join('\n') || undefined,
  }));
  const sum = (pick: (line: UsageLine) => number) => done.reduce((total, line) => total + pick(line), 0);
  return { lines: done, usageTotal: roundUsd(sum((line) => line.cost)), unknown: sum((line) => line.unknown), approximate: sum((line) => line.approximate) };
};

/**
 * The amounts saved for one line, at today's rate; only when the user asks for it. `changed` has each new record
 * with the one it replaces, to undo it.
 */
export const recalculateUsage = (entries: readonly UsageEntry[], key: string, rates: readonly CostRate[]): { entries: UsageEntry[]; changed: Map<UsageEntry, UsageEntry> } => {
  const rateOf = rateLookup(rates);
  const changed = new Map<UsageEntry, UsageEntry>();
  const next = entries.map((entry) => {
    if (lineKey(entry) !== key) return entry;
    const today = atTodaysRate(entry, rateOf(entry));
    if (today !== entry) changed.set(today, entry);
    return today;
  });
  return { entries: next, changed };
};

export const undoRecalculation = (entries: readonly UsageEntry[], changed: ReadonlyMap<UsageEntry, UsageEntry>): UsageEntry[] => entries.map((entry) => changed.get(entry) ?? entry);
