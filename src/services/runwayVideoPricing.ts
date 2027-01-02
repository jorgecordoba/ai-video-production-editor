import type { CostRate } from '../types';
import type { GenerationCostEstimate } from '../utils/generationPricing';
import { livePrice } from '../utils/providerPrices.ts';
import { RUNWAY_AUDIO_PRICED_MODELS, RUNWAY_VIDEO_SPECS, runwayUsageModelKey, type RunwayResolution, type RunwayVideoModel } from './runwayVideoRequest.ts';

/**
 * Runway video prices, in credits per second of output. One credit is $0.01.
 * Checked against https://docs.dev.runwayml.com/guides/pricing/ on 2026-12-08 (list prices;
 * the Kling 4.0 launch discount ended 2026-11-30). Kling 4.0 at 4K (54.9) is only in Runway's
 * changelog, so it is not read again on a start; its HDR surcharge is not offered. Kling 4.5 (24.6/s at 1080p, 74-credit minimum) was checked on 2026-12-18, Seedance 2.6 (32/72/117 a second at 720p/1080p/4K, 128-credit minimum; reference audio and images free) on 2026-12-19. A Seedance draft bills at the 480p rate (pricing page, 2027-01-01).
 * The models added on 2026-12-13 were checked against the same page that day. Not listed there, so
 * not offered: MiniMax H3 High-speed and Lite. Kling 3.0 4K and Kling O3 list one rate, audio or not. Input-video surcharges are not modelled: the editor
 * sends no reference video to these models.
 */
export const RUNWAY_USD_PER_CREDIT = 0.01;

/** The day the prices below were read, for the ones not read again on this start (#73). */
const RUNWAY_VIDEO_PRICES_DATE = '2026-12-19';

/**
 * Usage records for what Runway actually charged: units are credits, read from the finished
 * task's `cost.credits` (0 when Runway refunded it). Priced by runwayCreditCostRates.
 */
export const RUNWAY_CREDITS_USAGE_MODEL = 'credits';

/** Usage-dashboard rates for charged credits, one per usage kind Runway tasks record. */
export const runwayCreditCostRates = (withMargin: (usd: number) => number): CostRate[] =>
  (['video', 'audio', 'edit', 'image'] as const).map((kind) => ({
    id: `runway-credits-${kind}`,
    provider: 'runway' as const,
    model: RUNWAY_CREDITS_USAGE_MODEL,
    kind,
    unitCost: withMargin(RUNWAY_USD_PER_CREDIT),
    unitLabel: 'credit' as const,
    label: `Runway credits charged (${kind})`,
  }));

export const RUNWAY_CREDITS_PER_SECOND: Record<RunwayVideoModel, Partial<Record<RunwayResolution, number>>> = {
  'gen4.5': { '720p': 12 },
  seedance2_5: { '480p': 20, '720p': 30, '1080p': 68, '4k': 110 },
  seedance2_6: { '720p': 32, '1080p': 72, '4k': 117 },
  kling_4: { '720p': 15.7, '1080p': 23.5, '4k': 54.9 },
  kling_4_5: { '1080p': 24.6 },
  hailuo3: { '768p': 10, '2k': 15 },
  wan3: { '480p': 5, '720p': 10, '1080p': 20 },
  wan3_prime: { '480p': 6.8, '720p': 14, '1080p': 28 },
  'gemini_omni_flash_1.2': { '360p': 2, '720p': 7, '1080p': 10, '4k': 21 },
  kling_4_flash: { '720p': 9.4 },
  // Kling 3.0 Standard and Pro: the rate without audio; RUNWAY_AUDIO_CREDITS_PER_SECOND with audio.
  'kling3.0_standard': { '720p': 9 },
  'kling3.0_pro': { '1080p': 12 },
  'kling3.0_4k': { '4k': 43 },
  klingO3_standard: { '720p': 13 },
  klingO3_pro: { '1080p': 17 },
  klingO3_4k: { '4k': 43 },
  'kling2.5_turbo_pro': { '1080p': 12 },
  seedance2: { '480p': 14, '720p': 30, '1080p': 40, '4k': 150 },
  seedance2_fast: { '480p': 11, '720p': 24 },
  seedance2_mini: { '480p': 7, '720p': 15 },
  seedance2_5_flash: { '480p': 13, '720p': 20 },
  h3_max: { '480p': 5, '768p': 8 },
  happywan: { '480p': 5, '720p': 10, '1080p': 20 },
  happywan_prime: { '480p': 6.8, '720p': 14, '1080p': 28, '4k': 51 },
  grok_imagine_1_5: { '480p': 10, '720p': 16, '1080p': 29 },
  grok_imagine_1_5_lite: { '480p': 2, '720p': 3, '1080p': 14 },
};

/** Rates with audio on, for the models whose audio switch changes the price. */
export const RUNWAY_AUDIO_CREDITS_PER_SECOND: Partial<Record<RunwayVideoModel, Partial<Record<RunwayResolution, number>>>> = {
  'kling3.0_standard': { '720p': 13 },
  'kling3.0_pro': { '1080p': 17 },
};

/** Minimum charge per generation, in credits. */
const MIN_CREDITS: Partial<Record<RunwayVideoModel, number>> = {
  seedance2_5: 80, 'gemini_omni_flash_1.2': 6, kling_4_flash: 29, kling_4_5: 74,
  seedance2: 56, seedance2_fast: 44, seedance2_mini: 28, seedance2_5_flash: 52, seedance2_6: 128,
};
/**
 * Credits per input (`runwayBilledInputs`), an image in most models (reference image or keyframe, start frame included): MiniMax H3 2,
 * Gemini Omni Flash 1.2 and Grok Imagine 1.5 1, Grok Imagine 1.5 Lite 1 (it takes a start frame only).
 */
const CREDITS_PER_IMAGE: Partial<Record<RunwayVideoModel, number>> = {
  hailuo3: 2, 'gemini_omni_flash_1.2': 1, grok_imagine_1_5: 1, grok_imagine_1_5_lite: 1,
};

const label = (model: RunwayVideoModel) => RUNWAY_VIDEO_SPECS[model].label;

const hasAudioPrice = (model: RunwayVideoModel, resolution: RunwayResolution, audio: boolean) =>
  audio && RUNWAY_AUDIO_PRICED_MODELS.has(model) && RUNWAY_AUDIO_CREDITS_PER_SECOND[model]?.[resolution] !== undefined;
/** The key the price read on start has (utils/livePrices.ts). */
const priceKey = (model: RunwayVideoModel, resolution: RunwayResolution, audio: boolean) =>
  `runway:${model}:${resolution}${hasAudioPrice(model, resolution, audio) ? ':audio' : ''}`;

/** The list price written in the app. */
const builtInCredits = (model: RunwayVideoModel, resolution: RunwayResolution, audio = true) =>
  (hasAudioPrice(model, resolution, audio) ? RUNWAY_AUDIO_CREDITS_PER_SECOND[model]?.[resolution] : undefined)
  ?? RUNWAY_CREDITS_PER_SECOND[model][resolution];

/** Credits per second at this resolution, with the audio rate where audio changes the price. */
const creditsPerSecond = (model: RunwayVideoModel, resolution: RunwayResolution, audio = true) =>
  livePrice(priceKey(model, resolution, audio))?.values[0] ?? builtInCredits(model, resolution, audio);

/** The provider's price for one of the Runway video cost rates, by its usage model key; null for other rates. */
export const runwayRatePrice = (usageModel: string | undefined): { usd: number; date: string } | null => {
  const [model, resolution, audio] = (usageModel === 'gen4.5' ? 'gen4.5:720p' : usageModel || '').split(':') as [RunwayVideoModel, RunwayResolution, string?];
  if (!RUNWAY_CREDITS_PER_SECOND[model]?.[resolution]) return null;
  return {
    usd: creditsPerSecond(model, resolution, audio === 'audio')! * RUNWAY_USD_PER_CREDIT,
    date: livePrice(priceKey(model, resolution, audio === 'audio'))?.date ?? RUNWAY_VIDEO_PRICES_DATE,
  };
};

/** Resolutions with a listed price, in the order shown in the UI. */
export const runwayPricedResolutions = (model: RunwayVideoModel): RunwayResolution[] =>
  Object.keys(RUNWAY_CREDITS_PER_SECOND[model]) as RunwayResolution[];

export const estimateRunwayVideoCost = (
  model: RunwayVideoModel,
  resolution: RunwayResolution,
  seconds: number,
  opts: { draft?: boolean; imageCount?: number; audio?: boolean } = {},
): (GenerationCostEstimate & { credits: number }) | null => {
  const billedResolution: RunwayResolution = opts.draft && model === 'seedance2_5' ? '480p' : resolution;
  const rate = creditsPerSecond(model, billedResolution, opts.audio);
  if (rate === undefined) return null;
  const units = Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
  const raw = rate * units + (CREDITS_PER_IMAGE[model] || 0) * Math.max(0, opts.imageCount || 0);
  // Runway rounds each charge up to the next credit.
  const credits = Math.ceil(Math.max(MIN_CREDITS[model] || 0, raw) - 1e-9);
  const usd = Number((credits * RUNWAY_USD_PER_CREDIT).toFixed(4));
  // Audio is on unless switched off, as in buildRunwayVideoRequest.
  const key = runwayUsageModelKey(model, billedResolution, opts.audio !== false);
  return {
    rate: {
      id: `runway-${key}`,
      provider: 'runway',
      model: key,
      kind: 'video',
      unitCost: rate * RUNWAY_USD_PER_CREDIT,
      priceDate: livePrice(priceKey(model, billedResolution, opts.audio !== false))?.date ?? RUNWAY_VIDEO_PRICES_DATE,
      unitLabel: 'second',
    },
    units,
    unitLabel: 'second',
    providerUsd: usd,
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
  const output = opts.draft && model === 'seedance2_5' ? 'Draft renders at 480p' : `Output ${resolution.replace(/k$/, 'K')}`;
  const extras = [
    MIN_CREDITS[model] ? `minimum ${MIN_CREDITS[model]} credits` : '',
    CREDITS_PER_IMAGE[model] ? `plus ${CREDITS_PER_IMAGE[model]} credit${CREDITS_PER_IMAGE[model] === 1 ? '' : 's'} per start frame${model === 'grok_imagine_1_5' ? ', reference image or reference audio' : ' or reference image'}` : '',
    RUNWAY_AUDIO_PRICED_MODELS.has(model) ? 'audio costs more' : '',
  ].filter(Boolean).join(', ');
  return `${output}; ${unitSummary}${extras ? ` (${extras})` : ''}. Runway bills your own key directly.`;
};

/**
 * Usage-dashboard rates, one per model and resolution, keyed like the usage records written by
 * runwayService. `withMargin` is the app's rate function (provider price; no margin in this fork).
 */
export const runwayVideoCostRates = (withMargin: (usd: number) => number): CostRate[] =>
  (Object.keys(RUNWAY_CREDITS_PER_SECOND) as RunwayVideoModel[]).flatMap((model) =>
    runwayPricedResolutions(model).flatMap((resolution) =>
      (RUNWAY_AUDIO_PRICED_MODELS.has(model) ? [false, true] : [false]).map((audio) => {
        const key = runwayUsageModelKey(model, resolution, audio);
        const legacyId = model === 'gen4.5' ? 'runway-gen45-video' : model === 'seedance2_5' ? `runway-seedance25-${resolution}` : `runway-${key.replace(/:/g, '-')}`;
        const name = model === 'gen4.5' ? label(model) : `${label(model)} ${resolution}${model === 'seedance2_5' && resolution === '480p' ? ' / draft' : ''}${audio ? ' with audio' : ''}`;
        return {
          id: legacyId,
          provider: 'runway' as const,
          model: key,
          kind: 'video' as const,
          unitCost: withMargin(builtInCredits(model, resolution, audio)! * RUNWAY_USD_PER_CREDIT),
          unitLabel: 'second' as const,
          label: name,
        };
      })));
