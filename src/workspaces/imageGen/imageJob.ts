/**
 * The models of the Images page (#113): the formats and references each one takes here, and the job they are for
 * `generateImage`. The page lists a model and its edit as two entries; the dispatch knows one model.
 */
import { modelTable } from '../../utils/modelTable.ts';
import type { ImageJob, ImagePayload } from '../../services/imageGenerationDispatch.ts';
import { imageSizeFor } from '../../utils/storyboardImageReview.ts';
import { RUNWAY_IMAGE_MODEL_IDS, isRunwayImageModel, RUNWAY_IMAGE_SPECS, type RunwayImageModelId } from '../../services/runwayImageRequest.ts';

export type ImageModelId =
  | 'auto'
  | 'gemini-flash'
  | 'gemini-nano-3'
  | 'gemini-pro'
  | 'imagen'
  | 'grok-image'
  | 'gen4-turbo'
  | 'flux-pro'
  | 'flux-2-klein'
  | 'flux-2-turbo'
  | 'seedream'
  | 'wan-v27-image-pro-replicate'
  | 'seedream-v5-lite-fal'
  | 'soul-2-hf'
  | 'soul-standard-hf'
  | 'soul-cinema-hf'
  | 'seedream-v55-fal'
  | 'seedream-v55-fal-edit'
  | 'seedream-v5-pro-fal'
  | 'seedream-v5-pro-fal-edit'
  | 'krea-2-large-fal'
  | 'krea-2-turbo-fal'
  | 'ideogram-v4-fal'
  | 'machgen-flux2-dev'
  | 'muse-image-2-hf'
  | 'machgen-hidream-o1'
  | 'krea-3-fal'
  | 'krea-3-fal-edit'
  | 'flux-3-fal'
  | 'flux-3-fal-edit'
  | 'flux-3-klein-fal'
  | 'flux-3-klein-fal-edit'
  | 'wan-v27-pro-fal'
  | 'wan-v27-pro-edit-fal'
  | 'nano-banana-2-fal'
  | 'nano-banana-2-fal-edit'
  | 'firered'
  | 'qwen'
  | 'qwen-max-fal-t2i'
  | 'qwen-max-fal-edit'
  | 'qwen-21-fal'
  | 'qwen-21-fal-edit'
  | 'gpt-image-2-fal'
  | 'gpt-image-2-fal-edit'
  | 'gpt-image-26-flare-fal'
  | 'gpt-image-26-flare-fal-edit'
  | 'gpt-image-26-sunburst-fal'
  | 'gpt-image-26-sunburst-fal-edit'
  | 'gpt-image-25-flare-fal'
  | 'gpt-image-25-flare-fal-edit'
  | 'gpt-image-25-sunburst-fal'
  | 'gpt-image-25-sunburst-fal-edit'
  | 'gpt-image-1-5'
  | 'z-image'
  | 'z-turbo'
  | 'z-turbo-img2img'
  | 'comfyui'
  | 'flux-3-klein-local'
  | 'qwen-image-21-local'
  | 'qwen-image-21-turbo-local'
  | 'z-image-turbo-local'
  | 'flux-2-klein-4b-local'
  | 'draw-things'
  | RunwayImageModelId;

export const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9', '235:100', '239:100'] as const;
export type AspectRatioOption = (typeof ASPECT_RATIOS)[number];
const STANDARD: AspectRatioOption[] = ['16:9', '9:16', '1:1', '4:3', '3:4'];
/** 2.35 and 2.39 are asked as 21:9, almost the same. */
const WITHOUT_2_1: AspectRatioOption[] = ASPECT_RATIOS.filter((ratio) => ratio !== '2:1');
export const MODEL_ASPECT_RATIOS: Record<ImageModelId, AspectRatioOption[]> = modelTable({
  // Runway sends the closest of its ratios for the size (runwayImageRatio).
  ...(Object.fromEntries(RUNWAY_IMAGE_MODEL_IDS.map((id) => [id, [...ASPECT_RATIOS]])) as Record<RunwayImageModelId, AspectRatioOption[]>),
  auto: STANDARD,
  'gemini-flash': STANDARD,
  'gemini-nano-3': STANDARD,
  // Gemini API image ratios: 1:1 2:3 3:2 3:4 4:3 4:5 5:4 9:16 16:9 21:9 (+ extreme 1:4/4:1/1:8/8:1) — no 2:1 or 2.35/2.39.
  'gemini-pro': ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  imagen: STANDARD,
  'grok-image': ['4:3'],
  'gen4-turbo': WITHOUT_2_1,
  'flux-pro': [...ASPECT_RATIOS],
  'flux-2-klein': WITHOUT_2_1,
  'flux-2-turbo': [...ASPECT_RATIOS],
  seedream: WITHOUT_2_1,
  'wan-v27-image-pro-replicate': STANDARD,
  'seedream-v5-lite-fal': STANDARD,
  'soul-2-hf': STANDARD,
  'soul-standard-hf': STANDARD,
  'soul-cinema-hf': STANDARD,
  'seedream-v55-fal': STANDARD,
  'seedream-v55-fal-edit': STANDARD,
  'seedream-v5-pro-fal': STANDARD,
  'seedream-v5-pro-fal-edit': STANDARD,
  'krea-2-large-fal': [...STANDARD, '235:100'],
  'krea-2-turbo-fal': STANDARD,
  'ideogram-v4-fal': STANDARD,
  'machgen-flux2-dev': STANDARD,
  'muse-image-2-hf': [...STANDARD, '21:9'],
  'machgen-hidream-o1': STANDARD,
  'krea-3-fal': STANDARD,
  'krea-3-fal-edit': STANDARD,
  'flux-3-fal': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9', '235:100'],
  'flux-3-fal-edit': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9', '235:100'],
  'flux-3-klein-fal': STANDARD,
  'flux-3-klein-fal-edit': STANDARD,
  'wan-v27-pro-fal': STANDARD,
  'wan-v27-pro-edit-fal': STANDARD,
  'nano-banana-2-fal': ['21:9', '16:9', '9:16', '1:1', '4:3', '3:4'],
  'nano-banana-2-fal-edit': ['21:9', '16:9', '9:16', '1:1', '4:3', '3:4'],
  firered: STANDARD,
  qwen: [...ASPECT_RATIOS],
  'qwen-max-fal-t2i': STANDARD,
  'qwen-max-fal-edit': STANDARD,
  'qwen-21-fal': STANDARD,
  'qwen-21-fal-edit': STANDARD,
  'gpt-image-2-fal': STANDARD,
  'gpt-image-2-fal-edit': STANDARD,
  'gpt-image-26-flare-fal': STANDARD,
  'gpt-image-26-flare-fal-edit': STANDARD,
  'gpt-image-26-sunburst-fal': STANDARD,
  'gpt-image-26-sunburst-fal-edit': STANDARD,
  'gpt-image-25-flare-fal': STANDARD,
  'gpt-image-25-flare-fal-edit': STANDARD,
  'gpt-image-25-sunburst-fal': STANDARD,
  'gpt-image-25-sunburst-fal-edit': STANDARD,
  'gpt-image-1-5': [...ASPECT_RATIOS],
  'z-image': [...ASPECT_RATIOS],
  'z-turbo': [...ASPECT_RATIOS],
  'z-turbo-img2img': [...ASPECT_RATIOS],
  comfyui: [...ASPECT_RATIOS],
  'flux-3-klein-local': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9'],
  'qwen-image-21-local': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9'],
  'qwen-image-21-turbo-local': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9'],
  'z-image-turbo-local': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9'],
  'flux-2-klein-4b-local': ['16:9', '9:16', '1:1', '4:3', '3:4', '2:1', '21:9'],
  'draw-things': STANDARD,
});

/** How many references are sent. */
export const MODEL_REFERENCE_LIMITS: Record<ImageModelId, number> = modelTable({
  ...(Object.fromEntries(RUNWAY_IMAGE_MODEL_IDS.map((id) => [id, RUNWAY_IMAGE_SPECS[id].maxReferences])) as Record<RunwayImageModelId, number>),
  auto: 10,
  'gemini-flash': 10,
  'gemini-nano-3': 14,
  'gemini-pro': 8,
  imagen: 0,
  'grok-image': 0,
  'gen4-turbo': 0,
  'flux-pro': 0,
  'flux-2-klein': 1,
  'flux-2-turbo': 1,
  seedream: 8,
  'wan-v27-image-pro-replicate': 9,
  'seedream-v5-lite-fal': 0,
  'soul-2-hf': 0,
  'soul-standard-hf': 0,
  'soul-cinema-hf': 0,
  'seedream-v55-fal': 0,
  'seedream-v55-fal-edit': 10,
  'seedream-v5-pro-fal': 0,
  'seedream-v5-pro-fal-edit': 10,
  'krea-2-large-fal': 3,
  'krea-2-turbo-fal': 0,
  'ideogram-v4-fal': 0,
  'machgen-flux2-dev': 4,
  'muse-image-2-hf': 10,
  'machgen-hidream-o1': 0,
  'krea-3-fal': 0,
  'krea-3-fal-edit': 8,
  'flux-3-fal': 0,
  'flux-3-fal-edit': 10,
  'flux-3-klein-fal': 0,
  'flux-3-klein-fal-edit': 10,
  'wan-v27-pro-fal': 0,
  'wan-v27-pro-edit-fal': 4,
  'nano-banana-2-fal': 0,
  'nano-banana-2-fal-edit': 14,
  firered: 8,
  qwen: 8,
  'qwen-max-fal-t2i': 0,
  'qwen-max-fal-edit': 1,
  'qwen-21-fal': 0,
  'qwen-21-fal-edit': 10,
  'gpt-image-2-fal': 0,
  'gpt-image-2-fal-edit': 8,
  'gpt-image-26-flare-fal': 0,
  'gpt-image-26-flare-fal-edit': 16,
  'gpt-image-26-sunburst-fal': 0,
  'gpt-image-26-sunburst-fal-edit': 16,
  'gpt-image-25-flare-fal': 0,
  'gpt-image-25-flare-fal-edit': 16,
  'gpt-image-25-sunburst-fal': 0,
  'gpt-image-25-sunburst-fal-edit': 16,
  'gpt-image-1-5': 6,
  'z-image': 0,
  'z-turbo': 0,
  'z-turbo-img2img': 1,
  comfyui: 1,
  // As many references as the model's edit workflow has image inputs.
  'flux-3-klein-local': 1,
  'qwen-image-21-local': 2,
  'qwen-image-21-turbo-local': 1,
  'z-image-turbo-local': 0,
  'flux-2-klein-4b-local': 1,
  'draw-things': 1,
});

/** The page's own names for a model of `generateImage`. */
const DISPATCHED: Partial<Record<ImageModelId, string>> = modelTable({
  'gemini-flash': 'nano',
  'gemini-nano-3': 'nano-3',
  'flux-pro': 'flux',
  'flux-2-klein': 'flux-klein',
  'wan-v27-image-pro-replicate': 'wan-2.7-image-pro',
  'seedream-v55-fal-edit': 'seedream-v55-edit-fal',
  'seedream-v5-pro-fal-edit': 'seedream-v5-pro-edit-fal',
  'krea-3-fal-edit': 'krea-3-edit-fal',
  'flux-3-fal-edit': 'flux-3-edit-fal',
  'flux-3-klein-fal-edit': 'flux-3-klein-edit-fal',
  'wan-v27-pro-fal': 'wan-2.7-pro-fal',
  'wan-v27-pro-edit-fal': 'wan-2.7-pro-fal',
  'nano-banana-2-fal-edit': 'nano-banana-2-fal',
  qwen: 'qwen-2512',
  'qwen-max-fal-t2i': 'qwen-max-fal',
  'qwen-max-fal-edit': 'qwen-multiangle-fal',
  'qwen-21-fal': 'qwen-image-21-fal',
  'qwen-21-fal-edit': 'qwen-image-21-fal',
  'gpt-image-2-fal': 'gpt-image-2-fal-t2i',
  'gpt-image-2-fal-edit': 'gpt-image-2-fal',
  'gpt-image-26-flare-fal-edit': 'gpt-image-26-flare-fal',
  'gpt-image-26-sunburst-fal-edit': 'gpt-image-26-sunburst-fal',
  'gpt-image-25-flare-fal-edit': 'gpt-image-25-flare-fal',
  'gpt-image-25-sunburst-fal-edit': 'gpt-image-25-sunburst-fal',
  'gpt-image-1-5': 'gpt-image-1.5',
});

/** The model of `generateImage` behind an entry of the page. */
export const dispatchedImageModel = (modelId: ImageModelId): string => DISPATCHED[modelId] ?? modelId;

export type ImagePageRequest = {
  modelId: ImageModelId;
  label: string;
  prompt: string;
  references: ImagePayload[];
  aspectRatio: AspectRatioOption;
  imageSize: ImageJob['size'];
  loraOptions?: ImageJob['lora'];
  negativePrompt: string;
  /** There is no Gemini key and there is one of Replicate, which has Gemini 3 Pro. */
  geminiFallsBackToReplicate: boolean;
  scope?: number;
  onStatus?: (message: string) => void;
};

/** Auto may pick a model that does not make the format chosen: 16:9 then. */
const formatFor = (modelId: ImageModelId, wanted: AspectRatioOption): string => {
  // Krea 2 Large has its own cinemascope.
  if (modelId === 'krea-2-large-fal' && wanted === '235:100') return '2.35:1';
  return MODEL_ASPECT_RATIOS[modelId].includes(wanted) ? wanted : '16:9';
};

export const imagePageJob = (request: ImagePageRequest): ImageJob => {
  const { modelId, label, geminiFallsBackToReplicate } = request;
  // Never swapped to Nano Banana Pro on Replicate without a Gemini key (#32).
  if (geminiFallsBackToReplicate && (modelId === 'gemini-flash' || modelId === 'gemini-nano-3')) throw new Error(`${label} needs a Gemini key. Nothing was generated.`);
  const references = request.references.slice(0, MODEL_REFERENCE_LIMITS[modelId]);
  if (/-edit(-fal)?$/.test(modelId) && references.length === 0) throw new Error(`${label} requires at least one reference image. Nothing was sent.`);
  return {
    model: geminiFallsBackToReplicate && modelId === 'gemini-pro' ? 'gemini-pro-replicate' : dispatchedImageModel(modelId),
    prompt: request.prompt,
    aspectRatio: formatFor(modelId, request.aspectRatio),
    frame: request.aspectRatio,
    size: isRunwayImageModel(modelId) ? request.imageSize : imageSizeFor(dispatchedImageModel(modelId), request.imageSize),
    references,
    lora: request.loraOptions,
    negativePrompt: request.negativePrompt.trim() || undefined,
    scope: request.scope,
    onStatus: request.onStatus,
  };
};
