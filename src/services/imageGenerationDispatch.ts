/**
 * The one place that knows which service makes an image with each model (#113). Storyboard, Concept, Marketing, the edits
 * (outfits, garments, angles) and the Images page describe the image as an `ImageJob`; what differs between them is in
 * the job, never in a second list of models. Providers switched off, removed models, usage and prices, and Runway's
 * task list stay in the services this calls. `tests/fixtures/provider-requests.json` has what every model sends.
 */
import { modelTable } from '../utils/modelTable.ts';
import type { MediaItem } from '../types';
import {
  editImageWithFireRed, editImageWithQwen, editImageWithQwenMultiAngle, generateImageWithFlux, generateImageWithFlux2Turbo, generateImageWithFluxKlein,
  generateImageWithGemini3ProReplicate, generateImageWithGptImage15, generateImageWithNanoBananaPro, generateImageWithQwenImage, generateImageWithRunwayGen4Turbo,
  generateImageWithSeedream, generateImageWithSeedreamReferences, generateImageWithWan27ImagePro, generateImageWithZImage, generateImageWithZTurbo, generateImageWithZTurboImg2Img,
} from './replicateService';
import {
  editImageWithFalFlux3, editImageWithFalFlux3Klein, editImageWithFalGptImage2, editImageWithFalGptImage25, editImageWithFalKrea3, editImageWithFalNanoBanana2,
  editImageWithFalQwenImage21, editImageWithFalQwenMultiAngle, editImageWithFalSeedreamV5Pro, editImageWithFalWanV27Pro, generateImageWithFalFlux3, generateImageWithFalFlux3Klein,
  generateImageWithFalGptImage2, generateImageWithFalGptImage25, generateImageWithFalGrokImagine, generateImageWithFalIdeogramV4, generateImageWithFalKrea2, generateImageWithFalKrea3,
  generateImageWithFalNanoBanana2, generateImageWithFalQwenImage21, generateImageWithFalQwenImageMax, generateImageWithFalSeedreamV5Lite, generateImageWithFalSeedreamV5Pro,
  generateImageWithFalWanV27Pro, toFlux3Options,
} from './falAiService';
import { GEMINI_NANO_BANANA_21_IMAGE_MODEL, GEMINI_NANO_BANANA_3_IMAGE_MODEL, generateImageWithGemini3Pro, generateImageWithImagen, generateImageWithNano, generateImageWithReferences } from './geminiService';
import { generateImageWithGrok } from './xaiService';
import { generateImageWithHiggsfield } from './higgsfieldService';
import { generateImageWithMachgen } from './machgenService';
import { generateImageWithDrawThings } from './drawThingsService';
import { getLocalModel, runLocalModel, sizeForAspect } from './localModelService';
import { generateImageWithRunway } from './runwayService';
import { isRunwayImageModel } from './runwayImageRequest.ts';

export type ImagePayload = { base64: string; mimeType: string };

export type ImageJob = {
  model: string;
  /** The text as the model reads it: shaped for it, with its closing instruction. */
  prompt: string;
  /** An aspect ratio this model makes. */
  aspectRatio: string;
  /** The frame wanted, when it can be one the other models don't make (cinemascope): Higgsfield, Runway and FLUX.3 choose from it. */
  frame?: string;
  size: '1K' | '2K' | '4K';
  /** The images to send, in order: the ones the review showed, already cut to what the model takes here. A model that reads only the text ignores them. */
  references?: ImagePayload[];
  /** A sketch or pose map that Gemini reads apart from the references. */
  composition?: ImagePayload;
  lora?: { loraUrl: string; loraScale: number };
  negativePrompt?: string;
  /** Draw Things: how much of the start image is redrawn (1: it is only a reference). */
  strength?: number;
  /** Runway: the project session when Generate was pressed (`providerJobs.scope()`). */
  scope?: number;
  onStatus?: (message: string) => void;
};

/** The edits that have nothing to work on without an image. */
const NEEDS_REFERENCE: Record<string, string> = modelTable({
  'firered': 'FireRed Edit', 'gpt-image-2-fal': 'GPT Image 2', 'qwen': 'Qwen 2511', 'qwen-multiangle': 'Qwen Multi-Angle', 'qwen-multiangle-fal': 'Qwen Image Max Edit (FAL)', 'z-turbo-img2img': 'Z-Image Turbo Img2Img', 'flux-3-klein-edit-fal': 'FLUX.3 Klein Edit',
});
/** The longest text fal takes for each, in characters: more is refused there after the images went up. */
const PROMPT_LIMITS: Record<string, number> = modelTable({ 'wan-2.7-pro-fal': 2000, 'krea-2-turbo-fal': 5000, 'krea-2-large-fal': 5000, 'krea-3-fal': 5000, 'krea-3-edit-fal': 5000, 'grok-image-fal': 8000 });
const GEMINI_MODELS = modelTable({ 'nano': 'gemini-3.1-flash-image', 'nano-21': GEMINI_NANO_BANANA_21_IMAGE_MODEL, 'nano-3': GEMINI_NANO_BANANA_3_IMAGE_MODEL, 'gemini-pro': 'gemini-3-pro-image' } as const);

const only = (items: MediaItem[], model: string): MediaItem => {
  if (!items[0]) throw new Error(`${NEEDS_REFERENCE[model] || model} returned no images.`);
  return items[0];
};

/** The models with a camera parameter: several views of the same image in one request. */
export const generateAngles = (model: 'qwen-multiangle' | 'qwen-multiangle-fal', prompt: string, references: ImagePayload[], numOutputs?: number): Promise<MediaItem[]> => (
  model === 'qwen-multiangle' ? editImageWithQwenMultiAngle(prompt, references[0]) : editImageWithFalQwenMultiAngle(prompt, references, { numOutputs })
);

export const generateImage = async (job: ImageJob): Promise<MediaItem> => {
  const { model, prompt, size, lora, negativePrompt } = job;
  const frame = job.frame ?? job.aspectRatio;
  // Each service names the ratios its model makes; the callers give one of them.
  const aspectRatio = job.aspectRatio as '16:9';
  const references = job.references ?? [];
  const some = references.length > 0 ? references : undefined;
  if (!some && NEEDS_REFERENCE[model]) throw new Error(`${NEEDS_REFERENCE[model]} needs at least one reference image. Nothing was sent.`);
  const longest = PROMPT_LIMITS[model];
  if (longest && prompt.length > longest) throw new Error(`This model allows up to ${longest.toLocaleString('en-US')} characters; this prompt has ${prompt.length.toLocaleString('en-US')}. Shorten it to continue. Nothing was sent.`);

  if (isRunwayImageModel(model)) return generateImageWithRunway({ model, prompt, aspectRatio: frame, size, references, scope: job.scope });

  switch (model) {
    // Google
    case 'nano':
    case 'nano-21':
    case 'nano-3':
    case 'gemini-pro': {
      const config = { aspectRatio, imageSize: size };
      if (some || job.composition) return generateImageWithReferences(prompt, references, job.composition, GEMINI_MODELS[model], config);
      return model === 'gemini-pro' ? generateImageWithGemini3Pro(prompt, aspectRatio, size) : generateImageWithNano(prompt, { ...config, model: GEMINI_MODELS[model] });
    }
    case 'gemini-pro-replicate': return generateImageWithGemini3ProReplicate(prompt, aspectRatio, size, some);
    case 'nano-banana-pro': return generateImageWithNanoBananaPro(prompt, aspectRatio, size, references);
    case 'imagen': return generateImageWithImagen(prompt, aspectRatio);
    case 'nano-banana-2-fal':
    case 'nano-banana-21-fal': {
      const options = { aspectRatio, resolution: size, version: model === 'nano-banana-21-fal' ? '2.1' as const : '2' as const };
      return some ? only(await editImageWithFalNanoBanana2(prompt, some, { ...options, numOutputs: 1 }), model) : generateImageWithFalNanoBanana2(prompt, options);
    }

    // ByteDance and Wan
    case 'seedream': {
      const seedreamSize = size === '4K' ? '4K' : '2K';
      return some ? generateImageWithSeedreamReferences(prompt, some, aspectRatio, seedreamSize) : generateImageWithSeedream(prompt, aspectRatio, seedreamSize);
    }
    case 'seedream-v5-lite-fal': return generateImageWithFalSeedreamV5Lite(prompt, { aspectRatio });
    case 'seedream-v5-pro-fal':
    case 'seedream-v55-fal':
    case 'seedream-v5-pro-edit-fal':
    case 'seedream-v55-edit-fal': {
      const options = { version: model.startsWith('seedream-v55') ? '5.5' as const : '5.0-pro' as const, aspectRatio, resolution: size === '1K' ? '1K' as const : '2K' as const, outputFormat: 'png' as const };
      return some && model.includes('-edit-') ? only(await editImageWithFalSeedreamV5Pro(prompt, some, { ...options, numOutputs: 1 }), model) : generateImageWithFalSeedreamV5Pro(prompt, options);
    }
    case 'wan-2.7-image-pro': return generateImageWithWan27ImagePro(prompt, aspectRatio, size, some);
    case 'wan-2.7-pro-fal': return some ? only(await editImageWithFalWanV27Pro(prompt, some, { aspectRatio, numOutputs: 1 }), model) : generateImageWithFalWanV27Pro(prompt, { aspectRatio });

    // OpenAI and xAI
    case 'gpt-image-1.5': return generateImageWithGptImage15(prompt, aspectRatio, some);
    case 'gpt-image-2-fal': return only(await editImageWithFalGptImage2(prompt, references, { aspectRatio, numOutputs: 1, quality: 'high', outputFormat: 'png' }), model);
    case 'gpt-image-2-fal-t2i': return generateImageWithFalGptImage2(prompt, { aspectRatio, numOutputs: 1, quality: 'high', outputFormat: 'png' });
    case 'gpt-image-26-flare-fal':
    case 'gpt-image-26-sunburst-fal':
    case 'gpt-image-25-flare-fal':
    case 'gpt-image-25-sunburst-fal': {
      const options = { variant: model.includes('sunburst') ? 'sunburst' as const : 'flare' as const, version: model.startsWith('gpt-image-26-') ? '2.6' as const : '2.5' as const, aspectRatio, numOutputs: 1, quality: 'high' as const, outputFormat: 'png' as const };
      return some ? only(await editImageWithFalGptImage25(prompt, some, options), model) : generateImageWithFalGptImage25(prompt, options);
    }
    case 'grok-image': return generateImageWithGrok(prompt);
    case 'grok-image-fal': return generateImageWithFalGrokImagine(prompt, { aspectRatio });

    // Krea, Ideogram and FLUX
    case 'krea-2-large-fal':
    case 'krea-2-turbo-fal':
      return generateImageWithFalKrea2(prompt, { variant: model === 'krea-2-large-fal' ? 'large' : 'turbo', aspectRatio, styleReferences: model === 'krea-2-large-fal' ? some : undefined });
    case 'krea-3-fal':
    case 'krea-3-edit-fal': {
      const options = { aspectRatio };
      return some && model === 'krea-3-edit-fal' ? only(await editImageWithFalKrea3(prompt, some, options), model) : generateImageWithFalKrea3(prompt, { ...options, negativePrompt });
    }
    case 'ideogram-v4-fal': return generateImageWithFalIdeogramV4(prompt, { aspectRatio, renderingSpeed: size === '1K' ? 'TURBO' : 'QUALITY' });
    case 'flux-3-fal':
    case 'flux-3-edit-fal':
      return some && model === 'flux-3-edit-fal' ? only(await editImageWithFalFlux3(prompt, some, toFlux3Options(frame, size)), model) : generateImageWithFalFlux3(prompt, toFlux3Options(frame, size));
    case 'flux-3-klein-fal': return generateImageWithFalFlux3Klein(prompt, { aspectRatio });
    case 'flux-3-klein-edit-fal': return only(await editImageWithFalFlux3Klein(prompt, references, { aspectRatio }), model);
    case 'flux': return generateImageWithFlux(prompt, aspectRatio);
    case 'flux-klein': return generateImageWithFluxKlein(prompt, aspectRatio, references[0]);
    case 'flux-2-turbo': return generateImageWithFlux2Turbo(prompt, aspectRatio, references[0]);

    // Qwen, Z-Image and FireRed
    case 'qwen': return editImageWithQwen(prompt, references[0], { aspectRatio, extraImages: references.slice(1) });
    case 'qwen-2512': return generateImageWithQwenImage(prompt, aspectRatio, references[0]);
    case 'qwen-max-fal': return generateImageWithFalQwenImageMax(prompt, { aspectRatio });
    case 'qwen-multiangle':
    case 'qwen-multiangle-fal': return only(await generateAngles(model, prompt, references, 1), model);
    case 'qwen-image-21-fal': {
      const options = { aspectRatio, imageSize: size, negativePrompt };
      return some ? only(await editImageWithFalQwenImage21(prompt, some, options), model) : generateImageWithFalQwenImage21(prompt, options);
    }
    case 'z-image': return generateImageWithZImage(prompt, aspectRatio, lora);
    case 'z-turbo': return generateImageWithZTurbo(prompt, aspectRatio, lora);
    case 'z-turbo-img2img': return generateImageWithZTurboImg2Img(prompt, references[0], lora);
    case 'firered': return editImageWithFireRed(prompt, references, { aspectRatio });

    // Other hosts
    case 'gen4-turbo': return generateImageWithRunwayGen4Turbo(prompt, aspectRatio);
    case 'soul-2-hf':
    case 'soul-standard-hf':
    case 'soul-cinema-hf': return generateImageWithHiggsfield(model, prompt, { aspectRatio: frame });
    case 'muse-image-2-hf': return generateImageWithHiggsfield(model, prompt, { aspectRatio: frame, resolution: size === '1K' ? '1k' : '2k', references: some });
    case 'machgen-flux2-dev':
    case 'machgen-hidream-o1': return generateImageWithMachgen(model === 'machgen-flux2-dev' ? 'FLUX.2-dev' : 'HiDream-O1-Image', prompt, { aspectRatio, imageSize: size, references: model === 'machgen-flux2-dev' ? some : undefined });

    // This computer
    case 'draw-things': {
      const [width, height] = sizeForAspect(aspectRatio, size);
      return generateImageWithDrawThings({ prompt, negativePrompt, width, height, image: references[0], strength: some && job.strength });
    }
    default: {
      const local = getLocalModel(model);
      if (local?.kind === 'image') {
        const images = local.workflows.edit && some;
        const [width, height] = sizeForAspect(aspectRatio, size);
        return runLocalModel(model, images ? 'edit' : 't2i', { prompt, negativePrompt, width, height, images, enhance: true }, job.onStatus); // The enhancer runs when its file is installed.
      }
      // A stale or agent-supplied id: refuse instead of billing another model (#32).
      throw new Error(`Unknown image model "${String(model)}". Nothing was sent.`);
    }
  }
};
