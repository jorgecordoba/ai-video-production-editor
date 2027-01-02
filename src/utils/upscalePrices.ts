/** Upscale prices that depend on the output (#74): its megapixels for an image, also its frame rate and length for a video. */
import { priceRow, ratePrice } from './providerPrices.ts';
import { UPSCALERS, topazVideoSize, type UpscaledOutput } from './upscaleRequest.ts';

/** Crystal Image: up to these output pixels, then one more price for anything larger. */
export const CRYSTAL_PIXELS = [4_400_000, 8_800_000, 17_600_000, 27_500_000, 55_000_000, 110_000_000] as const;
/** Crystal Video: up to these frames per second, then one more price. Per megapixel and second. */
export const CRYSTAL_VIDEO_FPS = [30, 60] as const;
/** Topaz Image: the megapixels in its table. */
export const TOPAZ_MEGAPIXELS = [12, 24, 36, 48, 60, 96, 132, 168, 336, 512] as const;
/** Topaz Video: its table, for 5 seconds. */
export const TOPAZ_VIDEO_ROWS = ['720p/30', '720p/60', '1080p/30', '1080p/60', '4K/30', '4K/60'] as const;

/** Runway Ruby (HDR): above these pixels of the source, its second price. */
export const RUBY_PIXELS = 4_000_000;

/** Models whose price depends on the output. When this output has none, no other price stands for it. */
export const isPricedByOutput = (model: string | undefined) => ([UPSCALERS.crystal, UPSCALERS.topaz, UPSCALERS.crystalVideo, UPSCALERS.topazVideo, UPSCALERS.ruby] as Array<string | undefined>).includes(model);

const step = (limits: readonly number[], value: number) => {
  const index = limits.findIndex((limit) => value <= limit);
  return index < 0 ? limits.length : index;
};

/** What the provider bills for this output, or null for a model without such a price (or a size not in its table). */
export const upscalePrice = (model: string | undefined, { width, height, fps, seconds }: UpscaledOutput): { usd: number; date: string } | null => {
  const isVideo = model === UPSCALERS.crystalVideo || model === UPSCALERS.topazVideo || model === UPSCALERS.ruby;
  // Without a size or a length there is no price: 0 would read as free. `fps` can be Infinity: not known, the highest price.
  if (![width, height, ...(isVideo ? [seconds] : [])].every((value) => Number.isFinite(value) && value > 0) || (isVideo && !(fps > 0))) return null;
  const pixels = width * height;
  if (!Number.isFinite(pixels)) return null;
  switch (model) {
    case UPSCALERS.crystal: {
      const { values, date } = priceRow('replicate:crystal-upscaler');
      return { usd: values[step(CRYSTAL_PIXELS, pixels)], date };
    }
    case UPSCALERS.topaz: {
      const { values, date } = priceRow('replicate:topaz-image-upscale');
      // Between two rows of the table, the higher one.
      const usd = values[step(TOPAZ_MEGAPIXELS, pixels / 1_000_000)];
      return usd === undefined ? null : { usd, date };
    }
    case UPSCALERS.crystalVideo: {
      const { values, date } = priceRow('replicate:crystal-video-upscaler');
      return { usd: values[step(CRYSTAL_VIDEO_FPS, fps)] * (pixels / 1_000_000) * seconds, date };
    }
    case UPSCALERS.topazVideo: {
      const { values, date } = priceRow('replicate:topaz-video-upscale');
      const size = topazVideoSize(Math.min(width, height)).id;
      const row = size === '720p' ? 0 : size === '1080p' ? 2 : 4;
      // The table has 30 and 60 fps; in between, in proportion.
      const share = Math.min(1, Math.max(0, (fps - 30) / 30));
      return { usd: ((values[row] + (values[row + 1] - values[row]) * share) / 5) * seconds, date };
    }
    case UPSCALERS.ruby: {
      const { values, date } = priceRow('runway-hdr:ruby');
      return { usd: values[pixels > RUBY_PIXELS ? 1 : 0] * seconds, date };
    }
    case UPSCALERS.clarity: return ratePrice('replicate-upscale-clarity');
    case UPSCALERS.realEsrgan: return ratePrice('replicate-upscale-real');
    default: return null;
  }
};
