/**
 * Start-frame video models that can render a Burst Frame (one start frame →
 * 20 static compositions with hard cuts), with the per-model settings the
 * burst needs: nearest valid clip length to 5 s, aspect ratio, audio off and
 * the prompt length limit. Pure data + helpers, no browser imports, so the
 * storyboard flow, the Video workspace and the MCP tools share one table.
 *
 * Prompt limits: MiniMax documents 2000 characters for Hailuo prompts; H3 and
 * the MachGen-hosted MiniMax models are treated the same way. Kling takes 2500.
 * Models without a documented limit get none.
 */
import { ratePrice } from '../utils/providerPrices.ts';
import { resolveCatalogProvider } from './higgsfieldVideoModels.ts';
import { higgsfieldRate, VIDEO_MODELS, videoModelProvider, videoModelSpec } from './videoModels.ts';
import { BURST_FRAME_SETTINGS, fitBurstFramePrompt, nearestAspectRatio, type BurstFit, type BurstFrameInput, type BurstNumbering } from './burstFrame.ts';

export type BurstModelFamily = 'seedance' | 'kling' | 'wan' | 'minimax';
/** Which provider call renders the model (see burstModelRunner.ts). */
export type BurstModelRunner = 'seedance-2.5-i2v' | 'seedance-2.0-i2v' | 'fal-catalog' | 'machgen';

export type BurstModelProfile = {
  id: string;
  /** Ids the same model has elsewhere (Video workspace, Project Hub filming list). */
  aliases?: string[];
  label: string;
  provider: string;
  family: BurstModelFamily;
  runner: BurstModelRunner;
  /** Our id or the MachGen model name passed to the runner. */
  target: string;
  durations: number[];
  aspectRatios: string[];
  /** Prompt length limit in characters. */
  promptLimit?: number;
  numbering?: BurstNumbering;
  /** Lead-in command (MiniMax understands "[Static shot]"). */
  leadIn?: string;
  /** Rough USD per output second (for the cost hint). */
  usdPerSecond?: number;
  /** The cost rate with the provider's price (utils/providerPrices.ts), used instead when there is one. */
  rateId?: string;
  note?: string;
};

export const BURST_MODELS: BurstModelProfile[] = VIDEO_MODELS.flatMap((spec): BurstModelProfile[] => (spec.burst ? [{
  ...spec.burst, id: spec.id, aliases: [...(spec.pageId ? [spec.pageId] : []), ...(spec.burst.aliases ?? [])], label: spec.label, provider: videoModelProvider(spec),
  runner: spec.machgen ? 'machgen' : spec.request ? 'fal-catalog' : spec.id === 'seedance-2.5-i2v-fal' ? 'seedance-2.5-i2v' : 'seedance-2.0-i2v',
  target: spec.machgen?.model ?? spec.id, durations: [...spec.durations], aspectRatios: [...spec.aspectRatios],
  // The price of a model with a body of its own is for another resolution than the burst's.
  usdPerSecond: (spec.machgen || spec.request) && spec.price && 'usdPerSecond' in spec.price ? spec.price.usdPerSecond : undefined,
}] : []));

export const DEFAULT_BURST_MODEL_ID = 'seedance-2.5-i2v-fal';

export const getBurstModel = (id: string | null | undefined): BurstModelProfile | null =>
  (id && BURST_MODELS.find((model) => model.id === id || model.aliases?.includes(id))) || null;

export const isMiniMaxBurstModel = (id: string | null | undefined) => getBurstModel(id)?.family === 'minimax';

/** Nearest valid length to `target` (ties go to the longer clip, so cuts stay ≥ 0.25 s). */
export const nearestBurstDuration = (durations: number[], target: number = BURST_FRAME_SETTINGS.durationSeconds) =>
  durations.reduce((best, option) => {
    const d = Math.abs(option - target);
    const b = Math.abs(best - target);
    return d < b || (d === b && option > best) ? option : best;
  }, durations[0] ?? target);

export type BurstParams = {
  modelId: string;
  durationSeconds: number;
  secondsPerShot: number;
  shotCount: number;
  aspectRatio: string;
  audio: false;
  promptLimit?: number;
  numbering: BurstNumbering;
  leadIn?: string;
  /** Rough cost in USD, when known. */
  estimatedUsd?: number;
  /** The day the provider's price was read (#73). */
  priceDate?: string;
};

/** Cost of a burst of this length: the provider's price, or the app's own estimate (no date). */
export const burstCost = (model: BurstModelProfile, durationSeconds: number): { usd: number; date?: string } | null => {
  const spec = model.runner === 'fal-catalog' ? videoModelSpec(model.target) : undefined;
  const there = spec?.request?.higgsfield && resolveCatalogProvider(spec.id) === 'higgsfield';
  const rate = there ? higgsfieldRate(spec, { seconds: durationSeconds, silent: true }) : undefined;
  const price: { usd: number; date?: string } | null = there ? (rate ? ratePrice(rate.id) ?? { usd: rate.unitCost } : null)
    : model.rateId ? ratePrice(model.rateId) : model.usdPerSecond ? { usd: model.usdPerSecond } : null;
  return price && { ...price, usd: Math.round(price.usd * durationSeconds * 100) / 100 };
};

/** Settings for a burst on this model: 5 s (or the nearest valid length), audio off, aspect of the start frame. */
export function resolveBurstParams(modelId: string, source: { width?: number; height?: number; aspectRatio?: string } = {}): BurstParams {
  const model = getBurstModel(modelId);
  if (!model) throw new Error(`Unknown Burst Frame model "${modelId}". Use one of: ${BURST_MODELS.map((entry) => entry.id).join(', ')}.`);
  const durationSeconds = nearestBurstDuration(model.durations);
  const aspectRatio = source.aspectRatio && model.aspectRatios.includes(source.aspectRatio)
    ? source.aspectRatio
    : source.width && source.height
      ? nearestAspectRatio(source.width, source.height, model.aspectRatios)
      : source.aspectRatio && /^\d+(\.\d+)?:\d+$/.test(source.aspectRatio)
        ? nearestAspectRatio(Number(source.aspectRatio.split(':')[0]) * 1000, Number(source.aspectRatio.split(':')[1]) * 1000, model.aspectRatios)
        : model.aspectRatios.includes('16:9') ? '16:9' : model.aspectRatios[0];
  const cost = burstCost(model, durationSeconds);
  return {
    modelId: model.id,
    durationSeconds,
    secondsPerShot: durationSeconds / BURST_FRAME_SETTINGS.shotCount,
    shotCount: BURST_FRAME_SETTINGS.shotCount,
    aspectRatio,
    audio: false,
    promptLimit: model.promptLimit,
    numbering: model.numbering ?? 'brackets',
    leadIn: model.leadIn,
    estimatedUsd: cost?.usd,
    priceDate: cost?.date,
  };
}

/** The burst prompt for one model: its clip length, numbering, lead-in and prompt limit. */
export function buildBurstPromptForModel(modelId: string, input: BurstFrameInput, source?: Parameters<typeof resolveBurstParams>[1]): BurstFit & { params: BurstParams } {
  const params = resolveBurstParams(modelId, source);
  const fit = fitBurstFramePrompt({ ...input, durationSeconds: params.durationSeconds, numbering: params.numbering, leadIn: params.leadIn }, params.promptLimit);
  return { ...fit, params };
}
