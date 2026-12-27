import type { CostRate, UsageKind, UsageProvider, UsageUnit } from '../types';
import { priceUpdatedText, ratePrice } from './providerPrices.ts';
import { runwayRatePrice } from '../services/runwayVideoPricing.ts';

/**
 * Upstream: 1.02, a 2% margin of its hosted version with managed keys. This fork charges nothing on
 * top of provider prices, so rates are provider prices and the multiplier is 1 (review 6, L10).
 */
export const BILLING_MARGIN_MULTIPLIER = 1;

/** Upstream's default rates were provider price × this. */
export const UPSTREAM_MARGIN_MULTIPLIER = 1.02;

/**
 * Saved cost settings keep their rates. A saved rate still at upstream's default (provider price
 * + 2%) goes to the provider price; a rate the user changed stays as it is (review 6, L10).
 */
export const withoutUpstreamMargin = (rates: CostRate[], defaults: CostRate[]): CostRate[] => {
  const byId = new Map(defaults.map((rate) => [rate.id, rate]));
  return rates.map((rate) => {
    const fallback = byId.get(rate.id);
    if (!fallback || rate.custom || rate.unitCost === fallback.unitCost) return rate;
    const upstreamDefault = Number((fallback.unitCost * UPSTREAM_MARGIN_MULTIPLIER).toFixed(6));
    return Math.abs(rate.unitCost - upstreamDefault) < 1e-9 ? { ...rate, unitCost: fallback.unitCost } : rate;
  });
};


/**
 * Saved rates win, but rates added to the defaults later (a new model) are appended, so a new
 * model is not priced at another model's rate, and retired model ids move to their stable id.
 */
export const mergeSavedCostRates = (saved: CostRate[], defaults: CostRate[]): CostRate[] => {
  const kept = withoutUpstreamMargin(saved, defaults).map((rate) =>
    rate.model && RETIRED_MODEL_IDS.has(rate.model) ? { ...rate, model: RETIRED_MODEL_IDS.get(rate.model) } : rate);
  const savedIds = new Set(saved.map((rate) => rate.id));
  return [...kept, ...defaults.filter((rate) => !savedIds.has(rate.id))];
};

/**
 * The rates to calculate with (#73): a rate the user never changed gets the provider's price read
 * last, with its date; one the user typed stays as it is. The result is not saved.
 */
export const withProviderPrices = (rates: CostRate[], defaults: CostRate[]): CostRate[] => {
  const byId = new Map(defaults.map((rate) => [rate.id, rate]));
  return rates.map((rate) => {
    const fallback = byId.get(rate.id);
    if (!fallback || rate.custom || Math.abs(rate.unitCost - fallback.unitCost) > 1e-9) return { ...rate, priceDate: 'user' };
    const price = rate.provider === 'runway' && rate.kind === 'video' ? runwayRatePrice(rate.model) : ratePrice(rate.id);
    return price ? { ...rate, unitCost: price.usd, priceDate: price.date } : rate;
  });
};

/** Hover text of a price calculated with this rate. */
export const rateTitle = (rate: Pick<CostRate, 'priceDate'> | null | undefined): string | undefined => {
  if (!rate) return undefined;
  if (rate.priceDate === 'user') return 'Rate saved in this project (Usage & Cost), used instead of the provider\'s price';
  return rate.priceDate
    ? `${priceUpdatedText(rate.priceDate)} from the provider's list price. The provider bills the final amount.`
    : 'Estimate kept in the app: its price is not read from the provider\'s page';
};

const roundUsd = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100000) / 100000;
};

/** Google retired these image ids; saved rates are moved to the stable id they became (#32). */
const RETIRED_MODEL_IDS = new Map([
  ['gemini-3-pro-image-preview', 'gemini-3-pro-image'],
  ['gemini-3.1-flash-image-preview', 'gemini-3.1-flash-image'],
]);

export const normalizeModelForRateLookup = (model?: string | null): string => {
  if (!model) return '';
  const stable = RETIRED_MODEL_IDS.get(model);
  if (stable) return stable;
  if (model.startsWith('prunaai/z-image:')) return 'prunaai/z-image';
  if (model.startsWith('prunaai/firered-image-edit:')) return 'prunaai/firered-image-edit';
  return model;
};

const matchesModel = (left?: string | null, right?: string | null): boolean => {
  if (!left || !right) return false;
  if (left === right) return true;
  return normalizeModelForRateLookup(left) === normalizeModelForRateLookup(right);
};

export const resolveCostRate = (opts: {
  rates: CostRate[];
  provider: UsageProvider;
  kind: UsageKind;
  model?: string | null;
}): CostRate | null => {
  const { rates, provider, kind, model } = opts;
  if (!rates.length) return null;

  const scoped = rates.filter((rate) => rate.provider === provider && rate.kind === kind);
  if (!scoped.length) return null;

  if (model) {
    const exact = scoped.find((rate) => rate.model === model);
    if (exact) return exact;

    const normalized = scoped.find((rate) => matchesModel(rate.model, model));
    if (normalized) return normalized;
  }

  const fallback = scoped.find((rate) => !rate.model);
  return fallback || scoped[0] || null;
};

export type GenerationCostEstimate = {
  rate: CostRate;
  units: number;
  unitLabel: UsageUnit;
  hostedUsd: number;
  providerUsd: number;
  credits: number;
};

export const estimateGenerationCost = (opts: {
  rates: CostRate[];
  provider: UsageProvider;
  kind: UsageKind;
  model?: string | null;
  units?: number;
  marginMultiplier?: number;
}): GenerationCostEstimate | null => {
  const {
    rates,
    provider,
    kind,
    model,
    units = 1,
    marginMultiplier = BILLING_MARGIN_MULTIPLIER,
  } = opts;

  const resolvedRate = resolveCostRate({ rates, provider, kind, model });
  if (!resolvedRate) return null;

  const safeUnits = Number.isFinite(units) && units > 0 ? units : 1;
  const hostedUsd = roundUsd(resolvedRate.unitCost * safeUnits);
  const providerUnitUsd = marginMultiplier > 0 ? resolvedRate.unitCost / marginMultiplier : resolvedRate.unitCost;
  const providerUsd = roundUsd(providerUnitUsd * safeUnits);
  const credits = hostedUsd > 0 ? Math.max(1, Math.ceil(hostedUsd * 100)) : 0;

  return {
    rate: resolvedRate,
    units: safeUnits,
    unitLabel: resolvedRate.unitLabel,
    hostedUsd,
    providerUsd,
    credits,
  };
};

export const formatUsd = (amount: number): string => {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  if (abs >= 1) return `$${safe.toFixed(2)}`;
  if (abs >= 0.1) return `$${safe.toFixed(3)}`;
  return `$${safe.toFixed(4)}`;
};

export const formatUnitSummary = (units: number, unitLabel: UsageUnit): string => {
  const safeUnits = Number.isFinite(units) ? units : 0;
  const unitText = Number.isInteger(safeUnits) ? safeUnits.toFixed(0) : safeUnits.toFixed(2);
  const suffix = safeUnits === 1 ? '' : 's';
  return `${unitText} ${unitLabel}${suffix}`;
};
