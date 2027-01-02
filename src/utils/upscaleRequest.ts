/**
 * What the upscale models on Replicate take and return (#74). Each names the size in its own way, and Replicate
 * ignores a name it does not know: the result then has the model's default size, at the price of that size.
 * Read on each model's page on 2026-12-27. Pure: the price and the request use the same numbers.
 */
export const UPSCALERS = {
  realEsrgan: 'nightmareai/real-esrgan',
  crystal: 'philz1337x/crystal-upscaler',
  clarity: 'philz1337x/clarity-upscaler',
  topaz: 'topazlabs/image-upscale',
  crystalVideo: 'philz1337x/crystal-video-upscaler',
  topazVideo: 'topazlabs/video-upscale',
  /** Runway's SDR to HDR, which keeps the size of its source. */
  ruby: 'ruby',
} as const;

/** `resolution`: "1080p", "4k" or "1920x1080" (Topaz Video). `fps`: only when the clip's own is known. */
export type UpscaleOptions = {
  scale?: number;
  resolution?: string;
  fps?: number;
  /** What the caller priced, for the usage record (#75); not sent. Without it the result is measured. */
  output?: UpscaledOutput;
};

const TOPAZ_FACTORS = [2, 4, 6] as const;
/** The factor Topaz Image is asked for: the smallest one that reaches the size. 1 enhances without enlarging. */
export const topazFactor = (scale: number): number => (scale <= 1 ? 1 : TOPAZ_FACTORS.find((factor) => factor >= scale) ?? 6);

export const TOPAZ_VIDEO_SIZES = [{ id: '720p', shortEdge: 720 }, { id: '1080p', shortEdge: 1080 }, { id: '4k', shortEdge: 2160 }] as const;
/** Topaz Video makes three sizes: the smallest one that reaches this short edge. */
export const topazVideoSize = (shortEdge: number) => TOPAZ_VIDEO_SIZES.find((size) => size.shortEdge >= shortEdge) ?? TOPAZ_VIDEO_SIZES[2];
/** What Topaz Video films when it is not told: its own default. */
export const TOPAZ_VIDEO_DEFAULT_FPS = 30;
export const topazVideoFps = (fps?: number) => (fps && Number.isFinite(fps) && fps > 0 ? Math.min(60, Math.max(15, Math.round(fps))) : TOPAZ_VIDEO_DEFAULT_FPS);

const shortEdgeOf = (resolution: string): number | null => {
  const text = resolution.trim().toLowerCase();
  const size = /^(\d{2,5})\s*[x×]\s*(\d{2,5})$/.exec(text);
  if (size) return Math.min(Number(size[1]), Number(size[2]));
  const lines = /^(\d{3,4})p$/.exec(text);
  if (lines) return Number(lines[1]);
  return text === '2k' ? 1440 : text === '4k' || text === '8k' ? 2160 : null;
};

/** The largest factor the app asks each model for. A node graph from someone else can hold any number, and a larger result costs more. */
export const maxScaleFor = (model: string): number => (model === UPSCALERS.clarity || model === UPSCALERS.crystalVideo || model === UPSCALERS.realEsrgan ? 4 : model === UPSCALERS.topaz ? 6 : 8);
/** Topaz Image can return more than was asked for: past this the app could not open what was paid for. */
export const MAX_RETURNED_PIXELS = 268_000_000;

/** The model's own options for this size, without the file. */
export const upscaleInput = (model: string, { scale, resolution, fps }: UpscaleOptions = {}): Record<string, unknown> => {
  const factor = scale !== undefined && Number.isFinite(scale) && scale > 0 ? Math.min(maxScaleFor(model), Math.max(1, scale)) : undefined;
  switch (model) {
    case UPSCALERS.realEsrgan: return { scale: factor ?? 4, face_enhance: true };
    case UPSCALERS.topaz: {
      if (factor === undefined) return {};
      const asked = topazFactor(factor);
      return { upscale_factor: asked === 1 ? 'None' : `${asked}x` };
    }
    case UPSCALERS.topazVideo: {
      const shortEdge = resolution ? shortEdgeOf(resolution) : null;
      return { ...(shortEdge ? { target_resolution: topazVideoSize(shortEdge).id } : {}), ...(fps && Number.isFinite(fps) && fps > 0 ? { target_fps: topazVideoFps(fps) } : {}) };
    }
    default: return factor === undefined ? {} : { scale_factor: factor };
  }
};

export type UpscaledOutput = { width: number; height: number; fps: number; seconds: number };

/** The size the model returns, which is what it bills: it can be larger than the one asked for, and is then reduced here. */
export const upscaledOutput = (model: string, source: { width: number; height: number }, target: { width: number; height: number; scale: number }): { width: number; height: number } => {
  const enlarged = (factor: number) => ({ width: Math.round(source.width * factor), height: Math.round(source.height * factor) });
  if (model === UPSCALERS.topaz) return enlarged(topazFactor(target.scale));
  if (model === UPSCALERS.topazVideo) return enlarged(topazVideoSize(Math.min(target.width, target.height)).shortEdge / Math.min(source.width, source.height));
  return enlarged(Math.max(1, target.scale));
};
