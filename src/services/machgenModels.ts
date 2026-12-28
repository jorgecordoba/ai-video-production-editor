/**
 * MachGen model specs and request building, kept free of browser imports so it can be
 * unit-tested. The network side lives in machgenService.ts.
 */
import { modelTable } from '../utils/modelTable.ts';
import { VIDEO_MODELS, type MachgenVideoModelId } from './videoModels.ts';

// ---------------------------------------------------------------------------
// Models (the self-hosted ones listed in https://www.machgen.ai/docs/models)
// ---------------------------------------------------------------------------

export type { MachgenVideoModelId } from './videoModels.ts';
export type MachgenImageModelId = 'FLUX.2-dev' | 'HiDream-O1-Image';

export type MachgenVideoSpec = {
  /** Short-edge heights, best first. */
  heights: number[];
  aspectRatios: string[];
  durations: number[];
  fps: number;
  audio: boolean;
  /** Second image = end frame. */
  endFrame: boolean;
};

export const MACHGEN_VIDEO_MODELS = modelTable(Object.fromEntries(VIDEO_MODELS.flatMap((spec) => (spec.machgen ? [[spec.machgen.model, {
  heights: [...spec.machgen.heights], aspectRatios: [...spec.aspectRatios], durations: [...spec.durations], fps: spec.machgen.fps, audio: Boolean(spec.nativeAudio), endFrame: Boolean(spec.end),
}]] : [])))) as Record<MachgenVideoModelId, MachgenVideoSpec>;

export const nearestOption = (value: number, options: number[]) =>
  options.reduce((best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best), options[0]);

export type MachgenVideoRequestOptions = {
  duration?: number;
  aspectRatio?: string;
  height?: number;
  audio?: boolean;
  seed?: number;
  enhancePrompt?: boolean;
};

/**
 * The TaskInput for POST /api/v0/generate. `startUrls` are uploaded "@input/…" frames
 * (start, then end) for image-to-video; `referenceUrls` are subjects for reference-to-video.
 */
export const buildMachgenVideoInput = (
  model: MachgenVideoModelId,
  prompt: string,
  opts: MachgenVideoRequestOptions = {},
  uploads: { startUrls?: string[]; referenceUrls?: string[] } = {}
) => {
  const spec = MACHGEN_VIDEO_MODELS[model];
  const aspectRatio = opts.aspectRatio && spec.aspectRatios.includes(opts.aspectRatio) ? opts.aspectRatio : spec.aspectRatios[0];
  const duration = nearestOption(opts.duration || spec.durations[0], spec.durations);
  const height = opts.height && spec.heights.includes(opts.height) ? opts.height : spec.heights[0];
  const input: Record<string, unknown> = {
    model,
    prompt,
    task_type: 'T2V',
    video_config: {
      duration_secs: duration,
      height,
      aspect_ratio: aspectRatio,
      fps: spec.fps,
      ...(spec.audio ? { audio: opts.audio !== false } : {}),
    },
  };
  if (typeof opts.seed === 'number') input.seed = opts.seed;
  if (typeof opts.enhancePrompt === 'boolean') input.enhance_prompt = opts.enhancePrompt;
  if (uploads.startUrls?.length) {
    input.task_type = 'I2V';
    input.src_image_urls = spec.endFrame ? uploads.startUrls.slice(0, 2) : uploads.startUrls.slice(0, 1);
  } else if (uploads.referenceUrls?.length) {
    const urls = uploads.referenceUrls;
    input.task_type = 'R2V';
    input.src_image_urls = urls;
    input.subject_to_image_ids = Object.fromEntries(urls.map((_, index) => [`ref${index + 1}`, [index]]));
    // Every unquoted @handle must name a subject; mention the references if the prompt does not.
    if (!/@ref\d/.test(prompt)) input.prompt = `${prompt}\nReferences: ${urls.map((_, index) => `@ref${index + 1}`).join(', ')}.`;
  }
  return { input, duration };
};

/** Maximum reference images for reference-to-video. */
export const machgenReferenceLimit = (model: MachgenVideoModelId) => (model === 'Vidu-Q3-Turbo' ? 7 : 9);
