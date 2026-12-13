import type { CostRate } from '../types';
import type { GenerationCostEstimate } from '../utils/generationPricing';
import { runwayUsageModelKey, type RunwayResolution, type RunwayVideoModel } from './runwayVideoRequest.ts';

/**
 * Runway video prices, in credits per second of output. One credit is $0.01.
 * Checked against https://docs.dev.runwayml.com/guides/pricing/ on 2026-12-08 (list prices;
 * the Kling 4.0 launch discount ended 2026-11-30). Not listed there, so not offered: Kling 4.0 at 4K
 * and its HDR surcharge. The Seedance draft rate (20/s, same as 480p) is an assumption: verify it.
 */
export const RUNWAY_USD_PER_CREDIT = 0.01;

/**
 * Usage records for what Runway actually charged: units are credits, read from the finished
 * task's `cost.credits` (0 when Runway refunded it). Priced by runwayCreditCostRates.
 */
export const RUNWAY_CREDITS_USAGE_MODEL = 'credits';

/**
 * Usage-dashboard rates for charged credits, one per usage kind Runway tasks record. The credits
 * are what Runway charged; their price carries the billing margin like every other rate, and the
 * label says so (review 6, L10: it read as Runway's own price).
 */
export const runwayCreditCostRates = (withMargin: (usd: number) => number): CostRate[] =>
  (['video', 'audio', 'edit'] as const).map((kind) => ({
    id: `runway-credits-${kind}`,
    provider: 'runway' as const,
    model: RUNWAY_CREDITS_USAGE_MODEL,
    kind,
    unitCost: withMargin(RUNWAY_USD_PER_CREDIT),
    unitLabel: 'credit' as const,
    label: `Runway credits charged (${kind}): $0.01 each plus the billing margin`,
  }));

export const RUNWAY_CREDITS_PER_SECOND: Record<RunwayVideoModel, Partial<Record<RunwayResolution, number>>> = {
  'gen4.5': { '720p': 12 },
  seedance2_5: { '480p': 20, '720p': 30, '1080p': 68, '4k': 110 },
  kling_4: { '720p': 15.7, '1080p': 23.5 },
  hailuo3: { '768p': 10, '2k': 15 },
  wan3: { '480p': 5, '720p': 10, '1080p': 20 },
  wan3_prime: { '480p': 6.8, '720p': 14, '1080p': 28 },
};

/** Minimum charge per generation (Seedance 2.5: 80 credits). */
const MIN_CREDITS: Partial<Record<RunwayVideoModel, number>> = { seedance2_5: 80 };
/** MiniMax H3 adds 2 credits per reference image or keyframe, start frame included. */
const CREDITS_PER_IMAGE: Partial<Record<RunwayVideoModel, number>> = { hailuo3: 2 };

const LABELS: Record<RunwayVideoModel, string> = {
  'gen4.5': 'Runway Gen-4.5',
  seedance2_5: 'Runway Seedance 2.5',
  kling_4: 'Runway Kling 4.0',
  hailuo3: 'Runway MiniMax H3',
  wan3: 'Runway WAN 3.0',
  wan3_prime: 'Runway WAN 3.0 Prime',
};

/** Resolutions with a listed price, in the order shown in the UI. */
export const runwayPricedResolutions = (model: RunwayVideoModel): RunwayResolution[] =>
  Object.keys(RUNWAY_CREDITS_PER_SECOND[model]) as RunwayResolution[];

export const estimateRunwayVideoCost = (
  model: RunwayVideoModel,
  resolution: RunwayResolution,
  seconds: number,
  opts: { draft?: boolean; imageCount?: number } = {},
): GenerationCostEstimate | null => {
  const billedResolution: RunwayResolution = opts.draft && model === 'seedance2_5' ? '480p' : resolution;
  const creditsPerSecond = RUNWAY_CREDITS_PER_SECOND[model][billedResolution];
  if (creditsPerSecond === undefined) return null;
  const units = Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
  const raw = creditsPerSecond * units + (CREDITS_PER_IMAGE[model] || 0) * (opts.imageCount || 0);
  // Runway rounds each charge up to the next credit.
  const credits = Math.ceil(Math.max(MIN_CREDITS[model] || 0, raw) - 1e-9);
  const usd = Number((credits * RUNWAY_USD_PER_CREDIT).toFixed(4));
  return {
    rate: {
      id: `runway-${runwayUsageModelKey(model, billedResolution)}`,
      provider: 'runway',
      model: runwayUsageModelKey(model, billedResolution),
      kind: 'video',
      unitCost: creditsPerSecond * RUNWAY_USD_PER_CREDIT,
      unitLabel: 'second',
    },
    units,
    unitLabel: 'second',
    providerUsd: usd,
    hostedUsd: usd,
    credits,
  };
};

/** One cost line under the model picker. */
export const runwayVideoCostDetail = (
  model: RunwayVideoModel,
  resolution: RunwayResolution,
  unitSummary: string,
  opts: { draft?: boolean } = {},
): string => {
  const output = opts.draft && model === 'seedance2_5' ? 'Draft renders at 480p (draft price is an estimate)' : `Output ${resolution.replace(/k$/, 'K')}`;
  const extras = [
    MIN_CREDITS[model] ? `minimum ${MIN_CREDITS[model]} credits` : '',
    CREDITS_PER_IMAGE[model] ? `plus ${CREDITS_PER_IMAGE[model]} credits per start frame or reference image` : '',
  ].filter(Boolean).join(', ');
  return `${output}; ${unitSummary}${extras ? ` (${extras})` : ''}. Runway bills your own key directly.`;
};

/**
 * Usage-dashboard rates, one per model and resolution, keyed like the usage records written by
 * runwayService. `withMargin` is the app's billing margin.
 */
export const runwayVideoCostRates = (withMargin: (usd: number) => number): CostRate[] =>
  (Object.keys(RUNWAY_CREDITS_PER_SECOND) as RunwayVideoModel[]).flatMap((model) =>
    runwayPricedResolutions(model).map((resolution) => {
      const key = runwayUsageModelKey(model, resolution);
      const legacyId = model === 'gen4.5' ? 'runway-gen45-video' : model === 'seedance2_5' ? `runway-seedance25-${resolution}` : `runway-${key.replace(':', '-')}`;
      const label = model === 'gen4.5' ? LABELS[model] : `${LABELS[model]} ${resolution}${model === 'seedance2_5' && resolution === '480p' ? ' / draft' : ''}`;
      return {
        id: legacyId,
        provider: 'runway' as const,
        model: key,
        kind: 'video' as const,
        unitCost: withMargin(RUNWAY_CREDITS_PER_SECOND[model][resolution]! * RUNWAY_USD_PER_CREDIT),
        unitLabel: 'second' as const,
        label,
      };
    }));
