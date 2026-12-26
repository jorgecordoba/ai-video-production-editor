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
import { BURST_FRAME_SETTINGS, fitBurstFramePrompt, nearestAspectRatio, type BurstFit, type BurstFrameInput, type BurstNumbering } from './burstFrame.ts';

export type BurstModelFamily = 'seedance' | 'kling' | 'wan' | 'minimax';
/** Which provider call renders the model (see burstModelRunner.ts). */
export type BurstModelRunner = 'seedance-2.5-i2v' | 'seedance-2.0-i2v' | 'fal-catalog' | 'machgen';

export type BurstModelProfile = {
  id: string;
  /** Ids the same model has elsewhere (Video workspace, Project Hub filming list). */
  aliases?: string[];
  label: string;
  provider: 'FAL' | 'MachGen';
  family: BurstModelFamily;
  runner: BurstModelRunner;
  /** fal catalog id or MachGen model name passed to the runner. */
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

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const WIDE_ASPECTS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];

/** MiniMax / Hailuo read square brackets as camera commands: number with "#07" and lead with "[Static shot]". */
const MINIMAX = { family: 'minimax' as const, promptLimit: 2000, numbering: 'hash' as const, leadIn: '[Static shot]' };

export const BURST_MODELS: BurstModelProfile[] = [
  {
    id: 'seedance-2.5-i2v-fal', aliases: ['seedance-25-i2v-fal'], label: 'Seedance 2.5 I2V (FAL)', provider: 'FAL', family: 'seedance',
    runner: 'seedance-2.5-i2v', target: 'seedance-2.5-i2v', durations: range(4, 30), aspectRatios: WIDE_ASPECTS,
    note: 'Reference model for Burst Frame: holds identity and set across hard cuts.',
  },
  {
    id: 'seedance-2.0-fal', aliases: ['seedance-2-fal'], label: 'Seedance 2.0 I2V (FAL)', provider: 'FAL', family: 'seedance',
    runner: 'seedance-2.0-i2v', target: 'seedance-2.0-i2v', durations: range(4, 15), aspectRatios: WIDE_ASPECTS,
  },
  {
    id: 'kling-v3-std-fal', label: 'Kling 3.0 Standard (FAL)', provider: 'FAL', family: 'kling', runner: 'fal-catalog', target: 'kling-v3-std-fal',
    durations: range(3, 15), aspectRatios: ['16:9', '9:16', '1:1'], promptLimit: 2500, rateId: 'burst-kling-v3-std-silent',
  },
  {
    id: 'wan-3.0-fal', label: 'Wan 3.0 (FAL)', provider: 'FAL', family: 'wan', runner: 'fal-catalog', target: 'wan-3.0-fal',
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'], rateId: 'fal-catalog-wan-3.0-fal-image-to-video',
  },
  {
    id: 'minimax-h3-fal', label: 'MiniMax H3 (FAL)', provider: 'FAL', ...MINIMAX, runner: 'fal-catalog', target: 'minimax-h3-fal',
    durations: [4, 5, 6, 8, 10], aspectRatios: ['16:9', '9:16', '1:1'], rateId: 'fal-catalog-minimax-h3-fal-image-to-video',
  },
  {
    id: 'hailuo-2.3-fal', aliases: ['hailuo-23-fal'], label: 'MiniMax Hailuo 2.3 (FAL)', provider: 'FAL', ...MINIMAX, runner: 'fal-catalog', target: 'hailuo-2.3-fal',
    durations: [6, 10], aspectRatios: ['16:9'], rateId: 'fal-catalog-hailuo-2.3-fal-image-to-video',
    note: 'Hailuo 2.3 renders 6 or 10 s: the burst runs 6 s (0.3 s per shot).',
  },
  {
    id: 'machgen-minimax-h3-turbo', label: 'MiniMax H3 Turbo (MachGen)', provider: 'MachGen', ...MINIMAX, runner: 'machgen', target: 'MiniMax-H3-Turbo',
    durations: [5, 6, 8, 10, 12, 15], aspectRatios: WIDE_ASPECTS, usdPerSecond: 0.02,
  },
  {
    id: 'machgen-minimax-h3', label: 'MiniMax H3 (MachGen)', provider: 'MachGen', ...MINIMAX, runner: 'machgen', target: 'MiniMax-H3',
    durations: [5, 6, 8, 10, 12, 15], aspectRatios: WIDE_ASPECTS, usdPerSecond: 0.04,
  },
];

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
  const price: { usd: number; date?: string } | null = model.rateId ? ratePrice(model.rateId) : model.usdPerSecond ? { usd: model.usdPerSecond } : null;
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
