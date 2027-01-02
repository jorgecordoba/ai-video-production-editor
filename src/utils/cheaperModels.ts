/**
 * The same take for less (#285): which models can make it, what each costs by its provider's list price, and which of
 * them are worth a line next to the price. Nothing here changes a model: the user does, with a click.
 * Pure: `videoPriceOptions.ts` and `imagePriceOptions.ts` say what each model takes and costs.
 */
import { modelTable } from './modelTable.ts';
import { MODEL_HOST_LABELS, type ModelHost } from './modelHosts.ts';

/** One model (and tier) that several providers sell, by the names of every page. By hand: names that look alike can be other models. */
const SAME_MODEL_GROUPS: Readonly<Record<string, readonly string[]>> = {
  'seedance-2.6': ['seedance-2.6-hf', 'runway-seedance26'],
  'seedance-2.5': ['seedance-2.5-i2v-fal', 'seedance-2.5-t2v-fal', 'seedance-2.5-omni-fal', 'runway-seedance25'],
  'seedance-2.0': ['seedance-2.0-fal', 'seedance-2.0-omni-fal', 'runway-seedance2'],
  'kling-4.5': ['kling-4.5-fal', 'runway-kling45'],
  'kling-4.0': ['kling-4.0-hf', 'runway-kling4'],
  'kling-4.0-flash': ['kling-4.0-flash-hf', 'runway-kling4-flash'],
  'kling-3.0-standard': ['kling-v3-std-fal', 'runway-kling3-standard'],
  'kling-3.0-pro': ['kling-v3-pro-i2v-fal', 'kling-v3-pro-t2v-fal', 'runway-kling3-pro'],
  'kling-3.0-4k': ['kling-v3-4k-fal', 'runway-kling3-4k'],
  'kling-o3-pro': ['kling-o3-pro-fal', 'runway-klingo3-pro'],
  'kling-2.5-turbo-pro': ['kling-v2.5-turbo-pro', 'runway-kling25-turbo'],
  'minimax-h3': ['minimax-h3-fal', 'minimax-h3-reference-fal', 'runway-hailuo3', 'machgen-minimax-h3'],
  'ltx-2.3-pro': ['ltx-2.3-pro', 'machgen-ltx-23-pro'],
  'wan-3.0': ['wan-3.0-fal', 'runway-wan3'],
  'wan-3.0-prime': ['wan-3.0-prime-fal', 'runway-wan3-prime'],
  happywan: ['happy-wan-fal', 'runway-happywan'],
  'happywan-prime': ['happy-wan-prime-fal', 'runway-happywan-prime'],
  'gemini-omni-flash-1.2': ['gemini-omni-1.2-flash', 'runway-gemini-omni-flash-12'],
  'nano-banana-2': ['nano', 'gemini-flash', 'nano-banana-2-fal'],
  'nano-banana-2.1': ['nano-21', 'nano-banana-21-fal'],
  'gemini-3-pro-image': ['gemini-pro', 'nano-banana-pro'],
  'seedream-5.5': ['seedream-v55-fal', 'seedream-v55-edit-fal', 'seedream-v55-fal-edit'],
  'seedream-5.0-pro': ['seedream-v5-pro-fal', 'seedream-v5-pro-edit-fal', 'seedream-v5-pro-fal-edit'],
  'wan-2.7-image-pro': ['wan-2.7-pro-fal', 'wan-2.7-image-pro', 'wan-v27-image-pro-replicate'],
};
export const sameModelIds = (): string[] => Object.values(SAME_MODEL_GROUPS).flat();
const GROUP_OF: Readonly<Record<string, string>> = modelTable(Object.fromEntries(Object.entries(SAME_MODEL_GROUPS).flatMap(([group, ids]) => ids.map((id) => [id, group]))));
/** The model behind an id, whoever sells it. */
export const sameModelKey = (id: string): string => GROUP_OF[id] ?? id;

/** A cheaper, quicker version of another model, by its name. */
export const isFastTier = (label: string): boolean => /\b(fast|lite|mini|turbo|draft|flash|klein|schnell)\b/i.test(label);

/** 'ready': a click is enough. 'route': there is a key, and Settings sends the model elsewhere. 'key': the provider has no key here. */
export type PriceAccess = 'ready' | 'route' | 'key';
export type PriceOption = {
  id: string;
  /** The model whose name `id` is in the definitions, when a page gives it another one. */
  modelId?: string;
  label: string;
  host: ModelHost;
  access: PriceAccess;
  /** '720p', '2k'…; null: the provider's page does not say. */
  resolution: string | null;
  /** An image model that makes one size, whatever is chosen. */
  isOwnSize?: boolean;
  /** Null for an image, or when it lasts as long as a file nobody could measure. */
  seconds: number | null;
  /** Null: the app does not know whether it makes sound. */
  sound: boolean | null;
  /** The list price of the take. Null: not known, or only a part of it. */
  usd: number | null;
  /** When only a part is known: "more than US$ 0.48 (…)". */
  partial?: string;
  credits?: number;
  priceDate?: string;
  /** What Runway needs to make the same take; set with the model. */
  runway?: { resolution: string; imageMode: 'keyframes' | 'references' };
};

const HEIGHTS: Readonly<Record<string, number>> = modelTable({ '360p': 360, '480p': 480, '540p': 540, '720p': 720, '768p': 720, 'about 1k': 1000, '1k': 1000, '1080p': 1080, '2k': 1440, '4k': 2160 });
const heightOf = (resolution: string | null) => (resolution ? HEIGHTS[resolution.toLowerCase()] ?? null : null);
export const shownResolution = (resolution: string): string => resolution.replace(/k$/, 'K');
const isSameSize = (a: PriceOption, b: PriceOption) => a.resolution !== null && heightOf(a.resolution) === heightOf(b.resolution);

/** What is not the same in another take. Empty: nothing that the app knows of. */
export const differencesFrom = (current: PriceOption, other: PriceOption): string[] => {
  const isOne = isSameModel(current, other);
  const differences = [
    isSameSize(current, other) ? '' : other.resolution === null ? (other.isOwnSize ? "the model's own size" : 'resolution not known') : current.resolution === null ? shownResolution(other.resolution) : `${shownResolution(other.resolution)} instead of ${shownResolution(current.resolution)}`,
    current.seconds !== null && other.seconds !== null && current.seconds !== other.seconds ? `${other.seconds} s instead of ${current.seconds} s` : '',
    current.sound && other.sound === false ? 'no sound' : current.sound && other.sound === null ? 'may have no sound' : '',
    !isOne && isFastTier(other.label) && !isFastTier(current.label) ? 'fast tier' : '',
  ].filter(Boolean);
  return isOne ? differences : [...differences, 'different look'];
};
const idOf = (option: PriceOption) => option.modelId ?? option.id;
/** Two entries of one provider are two products of it, whatever the name. */
export const isSameModel = (a: PriceOption, b: PriceOption) => sameModelKey(idOf(a)) === sameModelKey(idOf(b)) && a.host !== b.host;

/** The take with the chosen model (null: Auto has not picked one, or it has no price of its own), and with every other one that can make it. */
export type PriceOptions = { current: PriceOption | null; others: PriceOption[] };

export type PriceComparison = {
  current: PriceOption;
  /** Cheapest first, each cheaper than the current one (all of them when its price is not known). */
  same: PriceOption[];
  similar: PriceOption[];
  lower: PriceOption[];
  /** The same for providers without a key: the same model first. */
  needKey: PriceOption[];
  /** They run on this computer. */
  local: PriceOption[];
  /** How many others can make this take with the keys there are. */
  fits: number;
  /** Can make it, with no price in the app. */
  unpriced: PriceOption[];
};

/** `others` can all make this take. */
export const comparePrices = (current: PriceOption, others: readonly PriceOption[]): PriceComparison => {
  const rest = others.filter((option) => option.id !== current.id || option.host !== current.host);
  const paid = rest.filter((option) => option.host !== 'local');
  const cheaper = paid.filter((option) => option.usd !== null && (current.usd === null || option.usd < current.usd - 1e-9)).sort((a, b) => a.usd! - b.usd!);
  const isSimilar = (option: PriceOption) => {
    const [now, then] = [heightOf(current.resolution), heightOf(option.resolution)];
    return now !== null && then !== null && then >= now && !(current.sound && !option.sound) && (isFastTier(current.label) || !isFastTier(option.label));
  };
  const rank = (option: PriceOption) => (isSameModel(current, option) ? 0 : isSimilar(option) ? 1 : 2);
  const usable = cheaper.filter((option) => option.access !== 'key');
  return {
    current,
    same: usable.filter((option) => rank(option) === 0),
    similar: usable.filter((option) => rank(option) === 1),
    lower: usable.filter((option) => rank(option) === 2),
    needKey: cheaper.filter((option) => option.access === 'key').sort((a, b) => rank(a) - rank(b) || a.usd! - b.usd!),
    local: rest.filter((option) => option.host === 'local'),
    fits: paid.filter((option) => option.access !== 'key').length,
    unpriced: paid.filter((option) => option.usd === null && option.access !== 'key'),
  };
};

export type PriceHint = { kind: 'same' | 'similar' | 'key'; option: PriceOption; /** Of all the items. */ saves: number; more: number };

export type HintRules = {
  isPro: boolean;
  /** Least that is worth a line, for one: 0.05 for a video, 0.01 for an image. */
  least: number;
  /** How many are made with one click. */
  count?: number;
  isDismissed?: (option: PriceOption) => boolean;
  /** The user went from a cheaper model to this one: not told to go back. */
  choseDearer?: boolean;
};

/** The one line worth showing by itself, or null. Only for the same size and length, so that the saving is a true one. */
export const priceHint = ({ current, same, similar, needKey, lower }: PriceComparison, { isPro, least, count = 1, isDismissed = () => false, choseDearer }: HintRules): PriceHint | null => {
  if (current.usd === null || current.usd <= 0) return null;
  const price = current.usd;
  const saving = (option: PriceOption) => (price - option.usd!) * count;
  const isWorth = (option: PriceOption, share = 0.15) => {
    const isEnough = saving(option) >= (count >= 5 ? 0.25 : least * count) - 1e-9;
    return isEnough && (price - option.usd!) / price >= share - 1e-9 && !isDismissed(option);
  };
  const isEqual = (option: PriceOption) => (isSameSize(current, option) || (heightOf(option.resolution) ?? 0) > (heightOf(current.resolution) ?? Infinity)) && option.seconds === current.seconds && !(current.sound && !option.sound);
  const hint = (kind: PriceHint['kind'], option: PriceOption | undefined): PriceHint | null =>
    (option ? { kind, option, saves: saving(option), more: same.length + similar.length + lower.length } : null);
  const own = same.find((option) => isEqual(option) && isWorth(option));
  if (own) return hint('same', own);
  if (!isPro) return null;
  const other = choseDearer ? undefined : similar.find((option) => option.seconds === current.seconds && isWorth(option));
  return hint('similar', other) ?? hint('key', needKey.find((option) => isSameModel(current, option) && isEqual(option) && isWorth(option, 0.25)));
};

/** For agents, which only read it: the user, or an agent with the user's word, changes the model. Null: nothing to compare. */
export const priceSummary = ({ current, others }: PriceOptions) => {
  if (!current || current.host === 'local') return null;
  const { same, similar, lower, needKey } = comparePrices(current, others);
  const shown = (option: PriceOption) => ({
    modelId: option.id, provider: hostName(option.host), usd: option.usd === null ? null : Number(option.usd.toFixed(4)), differences: differencesFrom(current, option),
    ...(option.access === 'route' ? { needs: 'another provider for this model, in Settings → API keys' } : option.access === 'key' ? { needs: 'an API key that is not in Settings' } : {}),
  });
  return {
    note: "Provider list prices for what is on the page now. Tell the user; change the model only when they want it.",
    current: { modelId: current.id, provider: hostName(current.host), usd: current.usd === null ? null : Number(current.usd.toFixed(4)) },
    cheaperSameModel: same.slice(0, 5).map(shown),
    cheaperWithKey: [...similar, ...lower].slice(0, 5).map(shown),
    cheaperWithoutKey: needKey.slice(0, 5).map(shown),
  };
};

/** "~$1.50": two decimals, and more for what costs cents. */
export const shownUsd = (usd: number): string => `~$${usd < 0.1 ? usd.toFixed(3) : usd.toFixed(2)}`;
export const hostName = (host: ModelHost): string => MODEL_HOST_LABELS[host].replace(/ \(.*/, '');
/** The name without the provider, which goes beside it. */
export const modelName = (label: string): string => label.replace(/ \((?:FAL|Higgsfield|Replicate|MachGen|Runway|Local)\)$/i, '').replace(/^Runway /, '');
/** "~$1.50 (150 credits)". */
export const priceText = (option: PriceOption): string => (option.usd === null ? option.partial ?? 'Price not in app' : `${shownUsd(option.usd)}${option.credits ? ` (${option.credits} credits)` : ''}`);
/** "5 s at 720p", "a 2K image". */
export const takeText = ({ seconds, resolution }: PriceOption): string => [seconds === null ? '' : `${Number(seconds.toFixed(1))} s`, resolution ? shownResolution(resolution) : ''].filter(Boolean).join(' at ');
export const priceTitle = ({ host, priceDate, usd }: PriceOption): string | undefined => (usd === null ? undefined
  : `${hostName(host)}'s list price. ${priceDate && priceDate !== 'user' ? `Price updated on ${priceDate}. ` : ''}${hostName(host)} bills the final amount.`);
