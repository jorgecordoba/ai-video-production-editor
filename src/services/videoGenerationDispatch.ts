/**
 * The one place that knows which service films with each model (#113), as `imageGenerationDispatch.ts` for images.
 * Filming and the Video page describe the take as a `VideoJob`. Runway is apart: its tasks are kept on a shot or in the
 * page's list while they run (`generateRunwayVideo`, one function for its whole family).
 */
import { modelTable } from '../utils/modelTable.ts';
import type { MediaItem } from '../types';
import {
  generateVideoWithKling, generateVideoWithKling26, generateVideoWithKlingMotionControl, generateVideoWithLtx, generateVideoWithLtx23Fast, generateVideoWithLtx23Pro,
  generateVideoWithLtxAudioToVideo, generateVideoWithPVideo, generateVideoWithSeedance, generateVideoWithWanI2V,
} from './replicateService';
import {
  generateVideoWithFalCreatifyAurora, generateVideoWithFalFlux3Image, generateVideoWithFalFlux3Text, generateVideoWithFalGrokImagineI2V, generateVideoWithFalHappyHorseImage,
  generateVideoWithFalHappyHorseText, generateVideoWithFalKlingO3, generateVideoWithFalKlingV3Image, generateVideoWithFalKlingV3Text, generateVideoWithFalMinimaxH3Reference,
  generateVideoWithFalPixverseC1Reference, generateVideoWithFalSeedance25Image, generateVideoWithFalSeedance25Reference, generateVideoWithFalSeedance25Text, generateVideoWithFalSeedanceImage,
  generateVideoWithFalSeedanceReference, generateVideoWithFalWan30Image, generateVideoWithFalWan30Text, generateVideoWithFalWanV27Image, generateVideoWithFalWanV27Text,
} from './falAiService';
import { generateVideoWithGeminiOmni, generateVideoWithVeo } from './geminiService';
import type { GeminiOmniResolution } from './geminiOmniVideo';
import { generateVideoWithGrok } from './xaiService';
import { generateCatalogVideo } from './videoCatalogRouter';
import { getFalVideoCatalogEntry } from './falVideoCatalog';
import { DOP_ENTRY } from './higgsfieldService';
import { generateVideoWithMagi2 } from './magi2Editor';
import { generateVideoWithMachgen, type MachgenVideoModelId } from './machgenService';
import { getLocalModel, runLocalModel } from './localModelService';
import { videoSizeForAspect } from './localWorkflowFill';

type Payload = { base64: string; mimeType: string };
type KlingImageOptions = NonNullable<Parameters<typeof generateVideoWithFalKlingV3Image>[2]>;

export type VideoJob = {
  model: string;
  /** The text as the model reads it. */
  prompt: string;
  /** Seconds the model makes. */
  duration: number;
  /** A ratio of this model. */
  aspectRatio: string;
  /** Unset: the one the model is used with. */
  resolution?: string;
  fps?: number;
  startImage?: Payload;
  /** The start frame's public address: Grok takes no file. */
  startImageUrl?: string;
  endImage?: Payload;
  /** Images to film from, in the order the text numbers them (with the start frame, when it is one of them). */
  references?: Payload[];
  /** Videos to follow: reference clips, or the motion of Kling and MAGI-2. */
  videos?: Payload[];
  /** A voice or track: what the model speaks to, or its reference sound. */
  audios?: Payload[];
  /** The model makes its own sound. */
  generateAudio?: boolean;
  /** A Burst Frame list: the model must read it unchanged. */
  exactPrompt?: boolean;
  kling?: Pick<KlingImageOptions, 'negativePrompt' | 'cfgScale' | 'voiceIds' | 'multiPrompt' | 'shotType' | 'elements' | 'referenceImages'> & {
    motion?: NonNullable<Parameters<typeof generateVideoWithKlingMotionControl>[3]>;
    /** Kling O3 follows the reference video. */
    useReferenceVideo?: boolean;
  };
  cameraMotion?: NonNullable<Parameters<typeof generateVideoWithLtx23Pro>[1]>['cameraMotion'];
  draft?: boolean;
  promptUpsampling?: boolean;
  onStatus?: (message: string) => void;
};

/** What a model cannot film without. */
const NEEDS: Record<string, { label: string; start?: true; references?: 'images' | 'images or videos'; audio?: true; video?: true }> = modelTable({
  'ltx-audio-to-video': { label: 'LTX Audio-to-Video', audio: true },
  'aurora-fal': { label: 'Creatify Aurora', start: true, audio: true },
  'seedance-2.0-fal': { label: 'Seedance 2.0', start: true },
  'seedance-2.0-omni-fal': { label: 'Seedance 2.0 Omni', references: 'images or videos' },
  'seedance-2.5-i2v-fal': { label: 'Seedance 2.5 I2V', start: true },
  'seedance-2.5-omni-fal': { label: 'Seedance 2.5 Omni', references: 'images or videos' },
  'minimax-h3-reference-fal': { label: 'MiniMax H3 Reference', references: 'images' },
  'pixverse-c1-reference-fal': { label: 'PixVerse C1 Reference', references: 'images' },
  'wan-2.2-i2v-fast': { label: 'Wan 2.2 I2V Fast', start: true },
  'wan-2.7-i2v-fal': { label: 'WAN 2.7 I2V', start: true },
  'wan-3.0-i2v-fal': { label: 'Wan 3.0 I2V', start: true },
  'flux-3-i2v-fal': { label: 'FLUX.3 I2V', start: true },
  'happy-horse-i2v-fal': { label: 'Happy Horse I2V', start: true },
  'grok-imagine-i2v-fal': { label: 'Grok Imagine I2V', start: true },
  'kling-v2.5-turbo-pro': { label: 'Kling 2.5 Turbo', start: true },
  'kling-v2.6-motion-control': { label: 'Kling Motion Control', start: true, video: true },
  'kling-o3-pro-fal': { label: 'Kling O3 Pro', start: true },
  'kling-v3-pro-i2v-fal': { label: 'Kling v3 Pro I2V', start: true },
});

const MACHGEN: Record<string, MachgenVideoModelId> = modelTable({
  'machgen-minimax-h3-turbo': 'MiniMax-H3-Turbo', 'machgen-minimax-h3': 'MiniMax-H3', 'machgen-ltx-23-pro': 'LTX-2.3-Pro', 'machgen-vidu-q3-turbo': 'Vidu-Q3-Turbo', 'machgen-wan22-a14b': 'Wan2.2-A14B',
});

const listed = <T,>(items: T[] | undefined): T[] | undefined => (items?.length ? items : undefined);

/** What is missing to film with this model, or null: nothing is sent then. */
export const videoJobProblem = (job: VideoJob): string | null => {
  const needs = NEEDS[job.model];
  const catalog = job.model === 'higgsfield-dop-lite' ? DOP_ENTRY : getFalVideoCatalogEntry(job.model);
  const missing = needs?.start && !job.startImage || catalog && !needs && !catalog.paths.text && !job.startImage ? 'a storyboard or start frame'
    : needs?.references && !job.references?.length && !(needs.references === 'images or videos' && job.videos?.length) ? 'a start frame or reference images'
    : needs?.audio && !job.audios?.length ? 'an audio track'
    : (needs?.video || job.model === 'kling-o3-pro-fal' && job.kling?.useReferenceVideo) && !job.videos?.length ? 'a reference video'
    : null;
  return missing && `${needs?.label ?? catalog?.label ?? job.model} requires ${missing}. Nothing was sent.`;
};

export const generateVideo = async (job: VideoJob): Promise<MediaItem> => {
  const problem = videoJobProblem(job);
  if (problem) throw new Error(problem);
  const { model, prompt, duration, startImage, endImage, generateAudio, onStatus } = job;
  const start = startImage as Payload; // Models that need it were refused above.
  const [video] = job.videos ?? [];
  const [audio] = job.audios ?? [];
  // Each service names the ratios and lengths its model makes; the callers give one of them.
  const aspectRatio = job.aspectRatio as '16:9';
  const seconds = duration as 6 | 8 | 10;
  const kling = job.kling ?? {};

  switch (model) {
    // Google and xAI
    case 'veo-3.1-fast-generate-preview':
    case 'veo-3.1-generate-preview': return generateVideoWithVeo(prompt, onStatus ?? (() => {}), aspectRatio, startImage, model);
    case 'gemini-omni-1.2-flash':
      // The Gemini API takes no end frame alone.
      return generateVideoWithGeminiOmni(prompt, { aspectRatio, resolution: (job.resolution ?? '720p') as GeminiOmniResolution, durationSeconds: duration, startFrame: startImage, endFrame: startImage && endImage, references: job.references ?? [] }, onStatus);
    case 'grok-imagine-video': return generateVideoWithGrok({ prompt, duration, aspectRatio, resolution: '720p', imageUrl: job.startImageUrl, onProgress: onStatus });
    case 'grok-imagine-i2v-fal': return generateVideoWithFalGrokImagineI2V(prompt, start, { duration, aspectRatio, resolution: '720p' });

    // ByteDance
    case 'seedance-1.5-pro': return generateVideoWithSeedance(prompt, startImage);
    case 'seedance-2.0-fal': return generateVideoWithFalSeedanceImage(prompt, start, { endImage, duration, aspectRatio, resolution: '720p', generateAudio });
    case 'seedance-2.0-omni-fal':
      return generateVideoWithFalSeedanceReference(prompt, { images: listed(job.references), videos: listed(job.videos), audios: listed(job.audios), duration, aspectRatio, resolution: '720p', generateAudio });
    case 'seedance-2.5-t2v-fal': return generateVideoWithFalSeedance25Text(prompt, { duration, aspectRatio, resolution: (job.resolution ?? '720p') as '720p', generateAudio });
    case 'seedance-2.5-i2v-fal': return generateVideoWithFalSeedance25Image(prompt, start, { endImage, duration, resolution: (job.resolution ?? '720p') as '720p', generateAudio });
    case 'seedance-2.5-omni-fal':
      return generateVideoWithFalSeedance25Reference(prompt, { images: listed(job.references), videos: listed(job.videos), audios: listed(job.audios), duration, aspectRatio, resolution: (job.resolution ?? '720p') as '720p', generateAudio });

    // MiniMax and PixVerse references
    case 'minimax-h3-reference-fal':
      // H3 names references "Image 1", "Image 2" … in the order they are sent (the map is in the prompt).
      return generateVideoWithFalMinimaxH3Reference(prompt, { images: (job.references ?? []).slice(0, 9), duration, aspectRatio, resolution: '768P', promptExpansion: job.exactPrompt ? 'disabled' : 'balanced' });
    case 'pixverse-c1-reference-fal':
      return generateVideoWithFalPixverseC1Reference(prompt, (job.references ?? []).map((image, index) => (index === 0 ? { refName: 'subject', type: 'subject' as const, image } : { refName: `background_${index}`, type: 'background' as const, image })), { duration, aspectRatio, resolution: '720p', generateAudio });

    // Wan, FLUX and Happy Horse
    case 'wan-2.2-i2v-fast': return generateVideoWithWanI2V(prompt, start, { fps: 16, numFrames: Math.max(33, Math.round(duration * 16) + 1) });
    case 'wan-2.7-t2v-fal': return generateVideoWithFalWanV27Text(prompt, { duration, aspectRatio, resolution: '1080p', audio });
    case 'wan-2.7-i2v-fal': return generateVideoWithFalWanV27Image(prompt, start, { endImage, duration, aspectRatio, resolution: '1080p', audio });
    case 'wan-3.0-t2v-fal': return generateVideoWithFalWan30Text(prompt, { duration, aspectRatio, resolution: '1080p', audio: true });
    case 'wan-3.0-i2v-fal': return generateVideoWithFalWan30Image(prompt, start, { endImage, duration, aspectRatio, resolution: '1080p', audio: true });
    case 'flux-3-t2v-fal': return generateVideoWithFalFlux3Text(prompt, { duration, aspectRatio, resolution: '1080p', audio: true });
    case 'flux-3-i2v-fal': return generateVideoWithFalFlux3Image(prompt, start, { duration, aspectRatio, resolution: '1080p', audio: true });
    case 'happy-horse-t2v-fal': return generateVideoWithFalHappyHorseText(prompt, { duration, aspectRatio, resolution: '1080p' });
    case 'happy-horse-i2v-fal': return generateVideoWithFalHappyHorseImage(prompt, start, { duration, resolution: '1080p' });

    // LTX, P-Video and Aurora
    case 'ltx-2-fast': return generateVideoWithLtx(prompt, { image: startImage, duration: seconds, resolution: '1080p', generateAudio: true });
    case 'ltx-2.3-fast': return generateVideoWithLtx23Fast(prompt, { image: startImage, lastFrameImage: endImage, aspectRatio, duration: seconds, resolution: job.resolution as '1080p', fps: job.fps as 24 });
    case 'ltx-2.3-pro':
      return generateVideoWithLtx23Pro(prompt, {
        image: startImage, lastFrameImage: endImage, audio, task: audio ? 'audio_to_video' : startImage ? 'image_to_video' : 'text_to_video',
        aspectRatio, duration: seconds, resolution: job.resolution as '1080p', fps: job.fps as 24, cameraMotion: job.cameraMotion, generateAudio,
      });
    case 'ltx-audio-to-video': return generateVideoWithLtxAudioToVideo(audio, { prompt, image: startImage, duration: seconds, resolution: job.resolution as '1080p' });
    case 'p-video':
      return generateVideoWithPVideo(prompt, { image: startImage, audio, duration, aspectRatio, resolution: job.resolution as '720p', fps: job.fps as 24, draftMode: job.draft, promptUpsampling: job.promptUpsampling });
    case 'aurora-fal': return generateVideoWithFalCreatifyAurora(start, audio, { prompt, resolution: '720p' });

    // Kling
    case 'kling-v2.5-turbo-pro': return generateVideoWithKling(prompt, start);
    case 'kling-v2.6': return generateVideoWithKling26(prompt, { startImage, aspectRatio, duration: duration >= 8 ? 10 : 5, generateAudio: true });
    case 'kling-v2.6-motion-control': return generateVideoWithKlingMotionControl(prompt, start, video, kling.motion ?? { mode: 'std', characterOrientation: 'image', keepOriginalSound: false });
    case 'kling-o3-pro-fal':
      return generateVideoWithFalKlingO3(prompt, start, {
        endImage, duration, generateAudio, aspectRatio, multiPrompt: listed(kling.multiPrompt), shotType: kling.shotType === 'static' ? 'static' : 'dynamic',
        referenceImages: kling.referenceImages, elements: kling.elements, referenceVideo: kling.useReferenceVideo ? video : undefined,
      });
    case 'kling-v3-pro-i2v-fal':
    case 'kling-v3-pro-t2v-fal': {
      const options = {
        duration, aspectRatio, generateAudio, negativePrompt: kling.negativePrompt || undefined, cfgScale: Number.isFinite(kling.cfgScale) ? kling.cfgScale : 0.5,
        voiceIds: listed(kling.voiceIds), multiPrompt: listed(kling.multiPrompt), shotType: kling.shotType, elements: kling.elements, referenceImages: kling.referenceImages,
      };
      return model === 'kling-v3-pro-i2v-fal' ? generateVideoWithFalKlingV3Image(prompt, start, { ...options, endImage }) : generateVideoWithFalKlingV3Text(prompt, options);
    }

    case 'magi-2':
      // A start frame (and its end frame), or a clay or previs render to follow.
      return generateVideoWithMagi2(prompt, { image: startImage, endImage: startImage && !video ? endImage : undefined, referenceVideo: video, duration, aspectRatio, audio: generateAudio }, onStatus);

    default: {
      const machgen = MACHGEN[model];
      if (machgen) {
        return generateVideoWithMachgen(machgen, prompt, { duration, aspectRatio, startImage, endImage: startImage && endImage, ...(job.exactPrompt ? { audio: false, enhancePrompt: false } : {}) });
      }
      if (getLocalModel(model)?.kind === 'video') {
        const [width, height] = videoSizeForAspect(aspectRatio);
        return runLocalModel(model, startImage ? 'i2v' : 't2v', { prompt, width, height, durationSeconds: duration, fps: 24, images: startImage && [startImage] }, onStatus);
      }
      // Models of the catalog, on fal or Higgsfield (Settings).
      const catalog = model === 'higgsfield-dop-lite' ? DOP_ENTRY : getFalVideoCatalogEntry(model);
      if (catalog) {
        // Not uploaded at all when the model has no end-image field.
        return generateCatalogVideo(model, prompt, { image: startImage, endImage: catalog.endField ? endImage : undefined, duration, aspectRatio, audio: generateAudio, negativePrompt: kling.negativePrompt || undefined });
      }
      // A stale or agent-supplied id: refuse instead of filming with another model.
      throw new Error(`Unknown video model "${String(model)}". Nothing was sent.`);
    }
  }
};
