/**
 * The provider prices the app shows (#39, #73): the ones written here, read by hand on the
 * providers' pages, and the ones read again each time the app starts (utils/livePrices.ts), which
 * replace them. Every price keeps the day it was read. No browser imports: pure and testable.
 */

/** The day the prices written in this file were read. */
export const BUILT_IN_PRICES_DATE = '2026-12-26';

/**
 * Dollars, by "provider:model". Per size [1K, 2K, 4K] unless the comment says otherwise. A live
 * price replaces a whole row, so it has the same number of values.
 */
export const BUILT_IN_PRICES = {
  'google:gemini-3.1-flash-image': [0.067, 0.101, 0.151],
  'google:gemini-nano-banana-2.1': [0.0336, 0.0504, 0.113],
  'google:gemini-nano-banana-3': [0.0336, 0.0504, 0.113],
  'google:gemini-3-pro-image': [0.134, 0.134, 0.24, 0.0011], // + each input image
  // Up to 1.5K, 2K, each input image (5.0 Pro: from the second one).
  'byteplus:seedream-5.5': [0.02, 0.035, 0.008],
  'byteplus:seedream-5.0-pro': [0.045, 0.09, 0.003],
  'fal:seedream-5.5': [0.03, 0.0525, 0.012],
  'fal:seedream-5.0-pro': [0.0675, 0.135, 0.0045],
  'fal:seedream-5-lite': [0.035],
  'fal:grok-imagine-image': [0.02],
  'fal:wan-2.7-pro': [0.075],
  'fal:nano-banana-2': [0.08, 0.12, 0.16],
  'fal:nano-banana-2.1': [0.04, 0.059, 0.134, 0.002], // + each input image
  'fal:gpt-image-2': [0.145, 0.211, 0.007], // high quality: 4:3, square, each input image
  'fal:krea-2-large': [0.06, 0.065], // without and with style images
  'fal:krea-2-turbo': [0.008], // per megapixel
  'fal:ideogram-v4': [0.0075, 0.025], // per megapixel: Turbo, Quality
  'fal:krea-3': [0.03, 0.02], // 1K, each input image
  'fal:flux-3': [0.048, 0.1, 0.607],
  'replicate:nano-banana-pro': [0.15, 0.15, 0.3],
  'replicate:seedream-4.5': [0.04],
  'replicate:wan-2.7-image-pro': [0.03],
  'replicate:flux-1.1-pro': [0.04],
  'replicate:flux-2-klein-9b-base': [0.011, 0.011], // per megapixel: output, input
  'replicate:qwen-image-edit-2511': [0.03],
  'replicate:qwen-image-2512': [0.02],
  'replicate:qwen-edit-multiangle': [0.03],
  'replicate:z-image-turbo': [0.005], // 1 megapixel
  // Billed by run time: a typical image.
  'replicate:flux-2-turbo': [0.15],
  'replicate:firered-image-edit': [0.045],
  'replicate:z-image': [0.16],
  // Upscaling, by the output (upscalePrices.ts has the limits of each value).
  'replicate:crystal-upscaler': [0.05, 0.1, 0.2, 0.4, 0.8, 1.6, 3.2], // per image
  'replicate:topaz-image-upscale': [0.05, 0.05, 0.1, 0.1, 0.15, 0.2, 0.24, 0.29, 0.53, 0.82], // per image
  'replicate:crystal-video-upscaler': [0.1, 0.2, 0.3], // per megapixel and second
  'runway-hdr:ruby': [0.2, 0.4], // per second; the second one above 4 megapixels
  'replicate:topaz-video-upscale': [0.027, 0.053, 0.093, 0.187, 0.373, 0.747], // for 5 seconds
  'higgsfield:soul-standard': [0.0938, 0.1875], // 720p, 1080p
  'higgsfield:soul-2': [0.0032, 0.0057], // 720p, 1080p
  'higgsfield:muse-image-2.0': [0.02], // 1K and 2K
  'machgen:flux-2-dev': [0.004], // per megapixel
  'machgen:hidream-o1': [0.003], // per megapixel
  // Video: dollars per million output tokens, then tokens per second at 360p, 720p, 1080p and 4K.
  'google:gemini-omni-1.2-flash': [12, 1931, 5792, 8688, 17376],
} as const satisfies Record<string, readonly number[]>;


export type PriceKey = keyof typeof BUILT_IN_PRICES;

/**
 * Prices for the app's cost rates (src/app/costRates.ts), by rate id: dollars per second of video, per image or
 * per request. The rates in src/app/costRates.ts stay as they are, because a saved rate that still has that
 * value is one the user never changed (withProviderPrices).
 */
export const BUILT_IN_RATE_PRICES: Readonly<Record<string, number>> = {
  'fal-wan-v27-t2v': 0.15, // 1080p, as it is asked for
  'fal-wan-v27-i2v': 0.15,
  'fal-wan-30-t2v': 0.2,
  'fal-catalog-wan-3.0-fal-text-to-video': 0.2,
  'fal-wan-30-i2v': 0.2,
  'fal-catalog-wan-3.0-fal-image-to-video': 0.2,
  'fal-catalog-wan-3.0-prime-fal-text-to-video': 0.28,
  'fal-catalog-wan-3.0-prime-fal-image-to-video': 0.28,
  'fal-catalog-happy-wan-fal-text-to-video': 0.2,
  'fal-catalog-happy-wan-fal-image-to-video': 0.2,
  'fal-catalog-happy-wan-prime-fal-text-to-video': 0.28,
  'fal-catalog-happy-wan-prime-fal-image-to-video': 0.28,
  'fal-happy-horse-t2v': 0.28,
  'fal-happy-horse-i2v': 0.28,
  'fal-seedance-2-i2v': 0.3034,
  'fal-seedance-2-ref': 0.3024,
  'fal-seedance-2-ref-clip': 0.185795, // each second of the take and of the clip
  'fal-seedance-25-t2v': 0.473,
  'fal-seedance-25-i2v': 0.473,
  'fal-seedance-25-ref': 0.473,
  'fal-seedance-25-ref-clip': 0.27648,
  'fal-minimax-h3-ref': 0.06, // at 768p
  'fal-flux-3-t2v': 0.29,
  'fal-flux-3-i2v': 0.29,
  'fal-flux-3-klein-t2i': 0.009,
  'fal-flux-3-klein-edit': 0.009,
  'fal-kling-o3': 0.14,
  'fal-kling-o3-silent': 0.112,
  'fal-kling-o3-ref': 0.14,
  'fal-kling-o3-ref-silent': 0.112,
  'fal-kling-v3-i2v': 0.168,
  'fal-kling-v3-i2v-silent': 0.112,
  'fal-kling-v3-t2v': 0.168,
  'fal-kling-v3-t2v-silent': 0.112,
  'fal-catalog-kling-v3-std-fal-text-to-video': 0.126,
  'fal-catalog-kling-v3-std-fal-image-to-video': 0.126,
  'fal-catalog-kling-v3-std-fal-text-to-video-silent': 0.084,
  'fal-catalog-kling-v3-std-fal-image-to-video-silent': 0.084,
  'burst-kling-v3-std-silent': 0.084, // Burst Frame films without sound
  'fal-catalog-kling-v3-4k-fal-text-to-video': 0.42,
  'fal-catalog-kling-v3-4k-fal-image-to-video': 0.42,
  'fal-catalog-kling-4.5-fal-text-to-video': 0.246,
  'fal-catalog-kling-4.5-fal-image-to-video': 0.246,
  'fal-catalog-minimax-h3-fal-text-to-video': 0.13,
  'fal-catalog-minimax-h3-fal-image-to-video': 0.13,
  'fal-catalog-hailuo-2.3-fal-text-to-video': 0.0466667,
  'fal-catalog-hailuo-2.3-fal-image-to-video': 0.0466667,
  'fal-catalog-hailuo-2.3-fal-text-to-video-long': 0.056, // 10 s
  'fal-catalog-hailuo-2.3-fal-image-to-video-long': 0.056,
  'fal-catalog-pixverse-v6-fal-text-to-video': 0.115,
  'fal-catalog-pixverse-v6-fal-image-to-video': 0.115,
  'fal-catalog-pixverse-v6-fal-text-to-video-silent': 0.09,
  'fal-catalog-pixverse-v6-fal-image-to-video-silent': 0.09,
  'fal-pixverse-c1-ref': 0.065,
  'fal-pixverse-c1-ref-silent': 0.05,
  'fal-catalog-ltx-2.5-pro-fal-pro': 0.17,
  'fal-catalog-ltx-2.5-pro-fal-pro-image': 0.17,
  // The same models on Higgsfield, whose prices are its own.
  'higgsfield-kling-v3-std-fal': 0.1071,
  'higgsfield-kling-v3-std-fal-silent': 0.0714,
  'higgsfield-kling-v3-4k-fal': 0.3151,
  'higgsfield-kling-4.5-fal': 0.197,
  'higgsfield-hailuo-2.3-fal': 0.0467,
  'higgsfield-hailuo-2.3-fal-long': 0.056, // 10 s
  'higgsfield-ltx-2.5-pro-fal': 0.17,
  'higgsfield-wan-3.0-fal': 0.15,
  'higgsfield-wan-3.0-prime-fal': 0.21,
  'higgsfield-happy-wan-fal': 0.2,
  'higgsfield-happy-wan-prime-fal': 0.28,
  'higgsfield-seedance-2.6-hf': 0.2647,
  'higgsfield-seedance-2.6-flash-hf': 0.24,
  'higgsfield-kling-4.0-hf': 0.1879,
  'higgsfield-kling-4.0-flash-hf': 0.094,
  'fal-aurora': 0.14,
  'fal-grok-i2v': 0.07,
  'xai-grok-video': 0.05,
  'replicate-veo-fast': 0.15,
  'replicate-veo-hq': 0.4,
  'replicate-kling-26': 0.14,
  'replicate-kling-turbo': 0.07,
  'replicate-ltx': 0.04,
  'replicate-ltx-23-fast': 0.06,
  'replicate-ltx-23-pro': 0.08,
  'replicate-ltx-audio': 0.1,
  'replicate-p-video': 0.02,
  'replicate-flux-schnell': 0.003,
  'replicate-runway-gen4': 0.03,
  'replicate-flux-edit': 0.04,
  'replicate-upscale-real': 0.002,
  'replicate-upscale-clarity': 0.013, // billed by run time: a typical image
};

/** Cost rates that are one value of a row above, times a number when it is for another amount. */
const RATE_ROWS: Readonly<Record<string, readonly [PriceKey, number, number?]>> = {
  'gemini-flash-image': ['google:gemini-3.1-flash-image', 0],
  'gemini-nano-banana-21': ['google:gemini-nano-banana-2.1', 0],
  'gemini-nano-banana-3': ['google:gemini-nano-banana-3', 0],
  'gemini-pro-image': ['google:gemini-3-pro-image', 0],
  'byteplus-seedream-55': ['byteplus:seedream-5.5', 1],
  'byteplus-seedream-55-edit': ['byteplus:seedream-5.5', 1], // each input image adds to it
  'byteplus-seedream-50-pro': ['byteplus:seedream-5.0-pro', 1],
  'byteplus-seedream-50-pro-edit': ['byteplus:seedream-5.0-pro', 1], // the first image is free
  'fal-nano-banana-2-t2i': ['fal:nano-banana-2', 0],
  'fal-nano-banana-2-edit': ['fal:nano-banana-2', 0],
  'fal-nano-banana-21-t2i': ['fal:nano-banana-2.1', 0],
  'fal-nano-banana-21-edit': ['fal:nano-banana-2.1', 0],
  'fal-seedream-v5-lite-t2i': ['fal:seedream-5-lite', 0],
  'fal-seedream-v55-t2i': ['fal:seedream-5.5', 0],
  'fal-seedream-v55-edit': ['fal:seedream-5.5', 0],
  'fal-seedream-v5-pro-t2i': ['fal:seedream-5.0-pro', 0],
  'fal-seedream-v5-pro-edit': ['fal:seedream-5.0-pro', 0],
  'fal-wan-v27-pro-t2i': ['fal:wan-2.7-pro', 0],
  'fal-wan-v27-pro-edit': ['fal:wan-2.7-pro', 0],
  'fal-gpt-image-2': ['fal:gpt-image-2', 0],
  'fal-gpt-image-2-edit': ['fal:gpt-image-2', 0],
  'fal-krea-2-large': ['fal:krea-2-large', 0],
  'fal-krea-2-turbo': ['fal:krea-2-turbo', 0],
  'fal-ideogram-v4': ['fal:ideogram-v4', 1],
  'fal-krea-3-t2i': ['fal:krea-3', 0],
  'fal-krea-3-edit': ['fal:krea-3', 0],
  'fal-flux-3-t2i': ['fal:flux-3', 0],
  'fal-flux-3-edit': ['fal:flux-3', 0],
  'replicate-nano-banana-image': ['replicate:nano-banana-pro', 0],
  'replicate-nano-banana-edit': ['replicate:nano-banana-pro', 0],
  'replicate-seedream': ['replicate:seedream-4.5', 0],
  'replicate-wan27-image-pro': ['replicate:wan-2.7-image-pro', 0],
  'replicate-flux': ['replicate:flux-1.1-pro', 0],
  'replicate-qwen-edit': ['replicate:qwen-image-edit-2511', 0],
  'replicate-qwen-image': ['replicate:qwen-image-2512', 0],
  'replicate-qwen-multi': ['replicate:qwen-edit-multiangle', 0],
  'replicate-z-image': ['replicate:z-image-turbo', 0],
  'replicate-z-image-base': ['replicate:z-image', 0],
  'replicate-z-image-versioned': ['replicate:z-image', 0],
  'replicate-flux-klein': ['replicate:flux-2-klein-9b-base', 0],
  'replicate-flux-2-turbo': ['replicate:flux-2-turbo', 0],
  'replicate-firered-edit': ['replicate:firered-image-edit', 0],
  // Usage & Cost has one rate per model: the smallest image, and video at 1080p and 30 fps.
  'replicate-upscale-crystal': ['replicate:crystal-upscaler', 0],
  'replicate-upscale-topaz': ['replicate:topaz-image-upscale', 0],
  'replicate-video-upscale-crystal': ['replicate:crystal-video-upscaler', 0, (1920 * 1080) / 1_000_000],
  'replicate-video-upscale-topaz': ['replicate:topaz-video-upscale', 2, 1 / 5],
  'runway-ruby': ['runway-hdr:ruby', 0],
  'higgsfield-soul-standard': ['higgsfield:soul-standard', 1],
  'higgsfield-soul-2': ['higgsfield:soul-2', 1],
  'higgsfield-muse-image-2': ['higgsfield:muse-image-2.0', 0],
  'higgsfield-muse-image-2-edit': ['higgsfield:muse-image-2.0', 0],
  'machgen-flux2-dev': ['machgen:flux-2-dev', 0],
  'machgen-flux2-dev-edit': ['machgen:flux-2-dev', 0],
  'machgen-hidream-o1': ['machgen:hidream-o1', 0],
};

/** `date`: YYYY-MM-DD, the day the values were read. */
export type LivePrice = { values: readonly number[]; date: string };

let live: ReadonlyMap<string, LivePrice> = new Map();
let version = 0;
const listeners = new Set<() => void>();

/** Prices read from the providers' pages; keys: a PriceKey, "rate:<id>" or "runway:…" (livePrices.ts). */
export const setLivePrices = (prices: ReadonlyMap<string, LivePrice>) => {
  live = prices;
  version += 1;
  listeners.forEach((listener) => listener());
};
export const livePrice = (key: string): LivePrice | undefined => live.get(key);
export const allLivePrices = () => live;
/** For useSyncExternalStore: components that show a price render again when the prices change. */
export const pricesVersion = () => version;
export const subscribePrices = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** A row of the table: the live one, else the one written here. */
export const priceRow = (key: PriceKey): LivePrice => live.get(key) ?? { values: BUILT_IN_PRICES[key], date: BUILT_IN_PRICES_DATE };

/** Gemini Omni Flash 1.2: dollars per second at a resolution (output tokens × their price). */
export const omniUsdPerSecond = (resolution: string): { usd: number; date: string } => {
  const { values, date } = priceRow('google:gemini-omni-1.2-flash');
  const index = resolution === '360p' ? 1 : resolution === '1080p' ? 3 : resolution === '4k' ? 4 : 2;
  return { usd: (values[index] * values[0]) / 1_000_000, date };
};

/** The provider's price for a cost rate, or null when the app has none that was read on its page. */
export const ratePrice = (rateId: string): { usd: number; date: string } | null => {
  const omni = /^gemini-omni-flash-(360p|720p|1080p|4k)$/.exec(rateId);
  if (omni) return omniUsdPerSecond(omni[1]);
  // A rate id can come from a project file: "toString" is not a price.
  const row = Object.hasOwn(RATE_ROWS, rateId) ? RATE_ROWS[rateId] : undefined;
  if (row) {
    const { values, date } = priceRow(row[0]);
    return { usd: values[row[1]] * (row[2] ?? 1), date };
  }
  const read = live.get(`rate:${rateId}`);
  if (read) return { usd: read.values[0], date: read.date };
  const builtIn = Object.hasOwn(BUILT_IN_RATE_PRICES, rateId) ? BUILT_IN_RATE_PRICES[rateId] : undefined;
  return builtIn === undefined ? null : { usd: builtIn, date: BUILT_IN_PRICES_DATE };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "26 Dec 2026", the same in every locale. */
export const formatPriceDate = (date: string) => {
  const match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date);
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : date;
};
/** The hover text every price in the app shows (#73). */
export const priceUpdatedText = (date: string) => `Price updated on ${formatPriceDate(date)}`;
