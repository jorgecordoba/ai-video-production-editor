/**
 * What one image costs, shown before the user pays (#39). Only list prices read on the provider's
 * own page are here: a model without one returns null, and the review then says
 * the app has no price. It never borrows another model's rate or an average.
 *
 * The size and the images follow what Project Hub's requests really ask for: many fal models get a
 * size preset (about 1 MP) whatever the 1K/2K/4K setting says.
 */
import { estimateRunwayImageCost, isRunwayImageModel, runwayImagePriceDate } from '../services/runwayImageRequest.ts';
import { priceRow, priceUpdatedText, type PriceKey } from './providerPrices.ts';

export type ImagePrice = {
  /** Dollars per image; 0 for local models, null when a subscription pays. */
  usd: number | null;
  /** "$0.067", "about $0.022", "free (runs on your computer)"… */
  label: string;
  /** Whose list price it is; null when nothing is billed per image. */
  source: string | null;
  /** The day the price was read (YYYY-MM-DD). */
  updatedAt?: string;
};

export type ImagePriceRequest = {
  imageSize: '1K' | '2K' | '4K';
  aspectRatio: string;
  /** Images sent with the prompt (after the model's limit). */
  images: number;
  /** Where the request goes (resolveImageModelHost): Seedream may run on BytePlus, Gemini 3 Pro on Replicate. */
  host?: string;
  /** A LoRA is set: Z-Image then runs on another model, whose price is not known. */
  lora?: boolean;
};

/** At least two decimals, up to four: $0.08, $0.0336, $0.211. */
export const formatImageUsd = (usd: number) => {
  const [whole, decimals] = usd.toFixed(4).split('.');
  return `$${whole}.${decimals.replace(/0{1,2}$/, '')}`;
};

const bySize = (size: string, values: readonly number[]) => (size === '4K' ? values[2] : size === '2K' ? values[1] : values[0]);
/** `about`: the provider bills by run time, by tokens, or by the size it returns. */
type Rate = { usd: number; about?: boolean; key: PriceKey };

const SOURCES: Record<string, string> = { google: 'Google', byteplus: 'BytePlus', fal: 'fal', replicate: 'Replicate', machgen: 'MachGen', higgsfield: 'Higgsfield' };

/** Output megapixels of a MachGen request (machgenService's sizes). */
const machgenMegapixels = (aspectRatio: string, size: string) => {
  const base = aspectRatio === '1:1' ? 1024 * 1024 : aspectRatio === '4:3' || aspectRatio === '3:4' ? 1152 * 864 : 1344 * 768;
  return (base * bySize(size, [1, 1.5, 2]) ** 2) / 1_000_000;
};

const rateFor = (model: string, { imageSize: size, aspectRatio, images, host, lora }: ImagePriceRequest): Rate | null => {
  const n = Math.max(0, images);
  const square = aspectRatio === '1:1';
  /** `usd` from the row's values. */
  const rate = (key: PriceKey, usd: (values: readonly number[]) => number = (values) => values[0], about = false): Rate => ({ key, usd: usd(priceRow(key).values), about });
  const sized = (values: readonly number[]) => bySize(size, values);
  switch (model) {
    // Google
    case 'nano': return rate('google:gemini-3.1-flash-image', sized);
    case 'nano-21': return rate('google:gemini-nano-banana-2.1', sized);
    case 'nano-3': return rate('google:gemini-nano-banana-3', sized);
    case 'gemini-pro':
      return host === 'replicate' ? rate('replicate:nano-banana-pro', sized) : rate('google:gemini-3-pro-image', (v) => sized(v) + v[3] * n);

    // ByteDance: BytePlus or fal. Edits send no size to BytePlus (it uses 2K); fal gets a size preset.
    case 'seedream-v55-fal':
    case 'seedream-v55-edit-fal': {
      const sent = model === 'seedream-v55-edit-fal' ? n : 0;
      return host === 'byteplus'
        ? rate('byteplus:seedream-5.5', (v) => (size === '1K' && !sent ? v[0] : v[1]) + v[2] * sent)
        : rate('fal:seedream-5.5', (v) => v[0] + v[2] * sent, true);
    }
    case 'seedream-v5-pro-fal':
    case 'seedream-v5-pro-edit-fal': {
      const sent = model === 'seedream-v5-pro-edit-fal' ? n : 0;
      const extra = Math.max(0, sent - 1); // the first image is free
      return host === 'byteplus'
        ? rate('byteplus:seedream-5.0-pro', (v) => (size === '1K' && !sent ? v[0] : v[1]) + v[2] * extra)
        : rate('fal:seedream-5.0-pro', (v) => v[0] + v[2] * extra, true);
    }
    case 'seedream-v5-lite-fal': return rate('fal:seedream-5-lite');
    case 'seedream': return rate('replicate:seedream-4.5');

    // fal
    case 'grok-image-fal': return rate('fal:grok-imagine-image');
    case 'wan-2.7-pro-fal': return rate('fal:wan-2.7-pro');
    case 'nano-banana-2-fal': return rate('fal:nano-banana-2', sized);
    case 'nano-banana-21-fal': return rate('fal:nano-banana-2.1', (v) => sized(v) + v[3] * n, n > 0);
    case 'gpt-image-2-fal-t2i': return rate('fal:gpt-image-2', (v) => (square ? v[1] : v[0]), true);
    case 'gpt-image-2-fal': return rate('fal:gpt-image-2', (v) => (square ? v[1] : v[0]) + v[2] * n, true);
    case 'krea-2-large-fal': return rate('fal:krea-2-large', (v) => (n > 0 ? v[1] : v[0]));
    case 'krea-2-turbo-fal': return rate('fal:krea-2-turbo', undefined, true);
    case 'ideogram-v4-fal': return rate('fal:ideogram-v4', (v) => (size === '1K' ? v[0] : v[1]), true);
    case 'krea-3-fal': return rate('fal:krea-3', undefined, true);
    case 'krea-3-edit-fal': return rate('fal:krea-3', (v) => v[0] + v[1] * n, true);
    case 'flux-3-fal':
    case 'flux-3-edit-fal': return rate('fal:flux-3', sized);

    // Replicate
    case 'nano-banana-pro': return rate('replicate:nano-banana-pro', sized);
    case 'wan-2.7-image-pro': return rate('replicate:wan-2.7-image-pro');
    case 'flux': return rate('replicate:flux-1.1-pro');
    case 'flux-klein': return rate('replicate:flux-2-klein-9b-base', (v) => v[0] + v[1] * n, true);
    case 'flux-2-turbo': return rate('replicate:flux-2-turbo', undefined, true);
    case 'firered': return rate('replicate:firered-image-edit', undefined, true);
    case 'qwen': return rate('replicate:qwen-image-edit-2511');
    case 'qwen-2512': return rate('replicate:qwen-image-2512');
    case 'qwen-multiangle': return rate('replicate:qwen-edit-multiangle');
    case 'z-image': return lora ? null : rate('replicate:z-image', undefined, true);
    case 'z-turbo': return lora ? null : rate('replicate:z-image-turbo', undefined, true);

    // Higgsfield: Soul is asked for in 1080p, Muse costs the same in its two sizes.
    case 'soul-standard-hf': return rate('higgsfield:soul-standard', (v) => v[1]);
    case 'soul-2-hf': return rate('higgsfield:soul-2', (v) => v[1]);
    case 'muse-image-2-hf': return rate('higgsfield:muse-image-2.0');

    // MachGen, per output megapixel ("from")
    case 'machgen-flux2-dev': return rate('machgen:flux-2-dev', (v) => v[0] * machgenMegapixels(aspectRatio, size), true);
    case 'machgen-hidream-o1': return rate('machgen:hidream-o1', (v) => v[0] * machgenMegapixels(aspectRatio, size), true);

    // Not found on the provider's page: Imagen, Grok 2 Image, GPT Image 1.5, Qwen Image Max and 2.1 (fal), Soul Cinema.
    default: return null;
  }
};

/** The price of one image, or null when the app does not know it (also for Auto: the model is not picked yet). */
export const imagePrice = (model: string, request: ImagePriceRequest): ImagePrice | null => {
  if (isRunwayImageModel(model)) {
    const runway = estimateRunwayImageCost(model, request.imageSize, request.aspectRatio, request.images);
    return { usd: runway.usd, label: runway.label, source: 'Runway', updatedAt: runwayImagePriceDate(model) };
  }
  if (model === 'draw-things' || model.endsWith('-local')) return { usd: 0, label: 'free (runs on your computer)', source: null };
  const rate = rateFor(model, request);
  if (!rate) return null;
  return {
    usd: rate.usd,
    // An approximate price keeps two significant digits, so it does not look exact.
    label: rate.about ? `about ${formatImageUsd(Number(rate.usd.toPrecision(2)))}` : formatImageUsd(rate.usd),
    source: SOURCES[rate.key.split(':')[0]],
    updatedAt: priceRow(rate.key).date,
  };
};

/** Hover text of a price: whose it is and the day it was read; undefined when there is none. */
export const imagePriceTitle = (price: ImagePrice | null | undefined) =>
  (price?.source ? `${price.source}'s list price${price.updatedAt ? `. ${priceUpdatedText(price.updatedAt)}` : ''}. ${price.source} bills the final amount.` : undefined);

/** Hover text of several prices: one line per provider and date. */
export const imagePriceTitles = (prices: ReadonlyArray<ImagePrice | null | undefined>) =>
  [...new Set(prices.map(imagePriceTitle).filter(Boolean))].join('\n') || undefined;

/** "$0.20" for several images together; empty when a price is missing or nothing is billed. */
export const imagesTotal = (prices: ReadonlyArray<ImagePrice | null | undefined>) => {
  if (!prices.length || prices.some((price) => price?.usd == null)) return '';
  const usd = prices.reduce((sum, price) => sum + (price?.usd || 0), 0);
  return usd > 0 ? `$${usd.toFixed(2) === '0.00' ? usd.toFixed(3) : usd.toFixed(2)}` : '';
};
