/**
 * The one place that knows which service films with each model (#113), as `imageGenerationDispatch.ts` for images.
 * Filming and the Video page describe the take as a `VideoJob`. Runway is apart: its tasks are kept on a shot or in the
 * page's list while they run (`generateRunwayVideo`, one function for its whole family).
 * What each model takes is in `videoModelSpecs.ts`; here, only how a model with a body of its own is asked.
 */
import { modelTable } from '../utils/modelTable.ts';
import { PIXVERSE_C1_REFERENCE, nameEveryPixverseImage, pixverseImageName } from '../utils/filmingShotReferences.ts';
import { isPublicHttpsUrl } from '../utils/publicUrl.ts';
import type { MediaItem } from '../types';
import { klingSegmentsProblem } from './klingRequest.ts';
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
import { needsStartFrame, pickVideoAspect, pickVideoDuration, promptLengthProblem, videoModelSpec, type MachgenVideoModelId, type OwnRequestModelId } from './videoModels';
import { generateVideoWithMagi2 } from './magi2Editor';
import { generateVideoWithMachgen } from './machgenService';
import { runLocalModel } from './localModelService';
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
  /** Which of them show a place (Filming, whose text already names them). */
  referencePlaces?: boolean[];
  /** Videos to follow: reference clips, or the motion of Kling and MAGI-2. */
  videos?: Payload[];
  /** A voice or track: what the model speaks to, or its reference sound. */
  audios?: Payload[];
  /** The model makes its own sound. */
  generateAudio?: boolean;
  /** A Burst Frame list: the model must read it unchanged. */
  exactPrompt?: boolean;
  kling?: Pick<KlingImageOptions, 'negativePrompt' | 'cfgScale' | 'multiPrompt' | 'shotType' | 'elements'> & {
    motion?: NonNullable<Parameters<typeof generateVideoWithKlingMotionControl>[3]>;
    /** Kling O3 follows the reference video. */
    useReferenceVideo?: boolean;
  };
  cameraMotion?: NonNullable<Parameters<typeof generateVideoWithLtx23Pro>[1]>['cameraMotion'];
  draft?: boolean;
  promptUpsampling?: boolean;
  onStatus?: (message: string) => void;
};

const listed = <T,>(items: T[] | undefined): T[] | undefined => (items?.length ? items : undefined);

/** PixVerse C1 only follows the references that its text names. Filming names them itself; the Video page's text may say "Image 2" or nothing. */
const sentPrompt = ({ model, prompt, references, referencePlaces }: VideoJob): string =>
  (model === PIXVERSE_C1_REFERENCE && !referencePlaces ? nameEveryPixverseImage(prompt, references?.length ?? 0) : prompt);

/** What is missing to film with this model, or null: nothing is sent then. */
export const videoJobProblem = (job: VideoJob): string | null => {
  const spec = videoModelSpec(job.model);
  if (spec?.id !== job.model) return null; // refused by `generateVideo`
  const missing = needsStartFrame(spec) && !job.startImage ? 'a storyboard or start frame'
    // Seedance Omni also films from a clip alone.
    : spec.modes.every((mode) => mode === 'reference') && !job.references?.length && !(spec.video && job.videos?.length) ? 'a start frame or reference images'
    : spec.audio === 'required' && !job.audios?.length ? 'an audio track'
    : (spec.video === 'required' || spec.video === 'when chosen' && job.kling?.useReferenceVideo) && !job.videos?.length ? 'a reference video'
    : null;
  if (missing) return `${spec.label.replace(/ \(FAL\)$/, '')} requires ${missing}. Nothing was sent.`;
  // Kling's segments take the place of the prompt.
  const tooLong = job.kling?.multiPrompt?.length ? null : promptLengthProblem(spec.id, sentPrompt(job));
  if (tooLong) return `${tooLong} Nothing was sent.`;
  return spec.settings === 'kling-o3' || spec.settings === 'kling-v3' ? klingSegmentsProblem(job.kling?.multiPrompt, pickVideoDuration(spec, job.duration), Boolean(spec.end && job.endImage)) : null;
};

type Ready = VideoJob & {
  /** There when the model needs it: checked before. */
  start: Payload;
  audio: Payload;
  video: Payload;
  /** Each service names the ratios and lengths its model makes; the callers give one of them. */
  ratio: '16:9';
  seconds: 6 | 8 | 10;
  options: NonNullable<VideoJob['kling']>;
};

const klingV3 = ({ duration, generateAudio, options }: Ready) => ({
  duration, generateAudio, negativePrompt: options.negativePrompt || undefined, cfgScale: Number.isFinite(options.cfgScale) ? options.cfgScale : 0.5,
  multiPrompt: listed(options.multiPrompt), shotType: options.shotType,
});
const seedanceReferences = ({ references, videos, audios, duration, ratio, generateAudio }: Ready) =>
  ({ images: listed(references), videos: listed(videos), audios: listed(audios), duration, aspectRatio: ratio, generateAudio });

/** The models with a body of their own. */
const SENDERS: Record<OwnRequestModelId, (job: Ready) => Promise<MediaItem>> = modelTable({
  // Google and xAI
  'gemini-omni-1.2-flash': ({ prompt, ratio, resolution, duration, startImage, endImage, references, onStatus }) =>
    // The Gemini API takes no end frame alone.
    generateVideoWithGeminiOmni(prompt, { aspectRatio: ratio, resolution: (resolution ?? '720p') as GeminiOmniResolution, durationSeconds: duration, startFrame: startImage, endFrame: startImage && endImage, references: references ?? [] }, onStatus),
  'grok-imagine-video': async ({ prompt, duration, ratio, startImageUrl, onStatus }) => {
    // An address of this computer says nothing to xAI, and tells where the user's files are.
    if (startImageUrl && !isPublicHttpsUrl(startImageUrl)) throw new Error('Grok Imagine on xAI only takes a start image from a public web address. Take the image out, or choose Grok Imagine on fal. Nothing was sent.');
    return generateVideoWithGrok({ prompt, duration, aspectRatio: ratio, resolution: '720p', imageUrl: startImageUrl, onProgress: onStatus });
  },
  'grok-imagine-i2v-fal': ({ prompt, start, duration, ratio }) => generateVideoWithFalGrokImagineI2V(prompt, start, { duration, aspectRatio: ratio, resolution: '720p' }),

  // ByteDance
  'seedance-1.5-pro': ({ prompt, startImage }) => generateVideoWithSeedance(prompt, startImage),
  'seedance-2.0-fal': ({ prompt, start, endImage, duration, ratio, generateAudio }) => generateVideoWithFalSeedanceImage(prompt, start, { endImage, duration, aspectRatio: ratio, resolution: '720p', generateAudio }),
  'seedance-2.0-omni-fal': (job) => generateVideoWithFalSeedanceReference(job.prompt, { ...seedanceReferences(job), resolution: '720p' }),
  'seedance-2.5-t2v-fal': ({ prompt, duration, ratio, resolution, generateAudio }) => generateVideoWithFalSeedance25Text(prompt, { duration, aspectRatio: ratio, resolution: (resolution ?? '720p') as '720p', generateAudio }),
  'seedance-2.5-i2v-fal': ({ prompt, start, endImage, duration, resolution, generateAudio }) => generateVideoWithFalSeedance25Image(prompt, start, { endImage, duration, resolution: (resolution ?? '720p') as '720p', generateAudio }),
  'seedance-2.5-omni-fal': (job) => generateVideoWithFalSeedance25Reference(job.prompt, { ...seedanceReferences(job), resolution: (job.resolution ?? '720p') as '720p' }),

  // MiniMax and PixVerse references
  'minimax-h3-reference-fal': ({ prompt, references, duration, ratio, exactPrompt }) =>
    // H3 names references "Image 1", "Image 2" … in the order they are sent (the map is in the prompt).
    generateVideoWithFalMinimaxH3Reference(prompt, { images: (references ?? []).slice(0, 9), duration, aspectRatio: ratio, resolution: '768P', promptExpansion: exactPrompt ? 'disabled' : 'balanced' }),
  'pixverse-c1-reference-fal': ({ references, referencePlaces, duration, ratio, generateAudio, ...job }) =>
    generateVideoWithFalPixverseC1Reference(sentPrompt({ ...job, references, referencePlaces, duration, generateAudio }), (references ?? []).map((image, index) => (
      { refName: pixverseImageName(index), type: (referencePlaces ? referencePlaces[index] : index > 0) ? 'background' as const : 'subject' as const, image })), { duration, aspectRatio: ratio, resolution: '720p', generateAudio }),

  // Wan, FLUX and Happy Horse
  'wan-2.2-i2v-fast': ({ prompt, start, duration }) => generateVideoWithWanI2V(prompt, start, { fps: 16, numFrames: duration * 16 + 1 }),
  'wan-2.7-t2v-fal': ({ prompt, duration, ratio, audio }) => generateVideoWithFalWanV27Text(prompt, { duration, aspectRatio: ratio, resolution: '1080p', audio }),
  'wan-2.7-i2v-fal': ({ prompt, start, endImage, duration, audio }) => generateVideoWithFalWanV27Image(prompt, start, { endImage, duration, resolution: '1080p', audio }),
  'wan-3.0-t2v-fal': ({ prompt, duration, ratio }) => generateVideoWithFalWan30Text(prompt, { duration, aspectRatio: ratio, resolution: '1080p', audio: true }),
  'wan-3.0-i2v-fal': ({ prompt, start, endImage, duration, ratio }) => generateVideoWithFalWan30Image(prompt, start, { endImage, duration, aspectRatio: ratio, resolution: '1080p', audio: true }),
  'flux-3-t2v-fal': ({ prompt, duration, ratio }) => generateVideoWithFalFlux3Text(prompt, { duration, aspectRatio: ratio, resolution: '1080p', audio: true }),
  'flux-3-i2v-fal': ({ prompt, start, duration, ratio }) => generateVideoWithFalFlux3Image(prompt, start, { duration, aspectRatio: ratio, resolution: '1080p', audio: true }),
  'happy-horse-t2v-fal': ({ prompt, duration, ratio }) => generateVideoWithFalHappyHorseText(prompt, { duration, aspectRatio: ratio, resolution: '1080p' }),
  'happy-horse-i2v-fal': ({ prompt, start, duration }) => generateVideoWithFalHappyHorseImage(prompt, start, { duration, resolution: '1080p' }),

  // LTX, P-Video and Aurora
  'ltx-2-fast': ({ prompt, startImage, seconds }) => generateVideoWithLtx(prompt, { image: startImage, duration: seconds, resolution: '1080p', generateAudio: true }),
  'ltx-2.3-fast': ({ prompt, startImage, endImage, ratio, seconds, resolution, fps }) => generateVideoWithLtx23Fast(prompt, { image: startImage, lastFrameImage: endImage, aspectRatio: ratio, duration: seconds, resolution: resolution as '1080p', fps: fps as 24 }),
  'ltx-2.3-pro': ({ prompt, startImage, endImage, audio, ratio, seconds, resolution, fps, cameraMotion, generateAudio }) => generateVideoWithLtx23Pro(prompt, {
    image: startImage, lastFrameImage: endImage, audio, task: audio ? 'audio_to_video' : startImage ? 'image_to_video' : 'text_to_video',
    aspectRatio: ratio, duration: seconds, resolution: resolution as '1080p', fps: fps as 24, cameraMotion, generateAudio,
  }),
  'ltx-audio-to-video': ({ prompt, audio, startImage }) => generateVideoWithLtxAudioToVideo(audio, { prompt, image: startImage }),
  'p-video': ({ prompt, startImage, audio, duration, ratio, resolution, fps, draft, promptUpsampling }) =>
    generateVideoWithPVideo(prompt, { image: startImage, audio, duration, aspectRatio: ratio, resolution: resolution as '720p', fps: fps as 24, draft, promptUpsampling }),
  'aurora-fal': ({ prompt, start, audio }) => generateVideoWithFalCreatifyAurora(start, audio, { prompt, resolution: '720p' }),

  // Kling
  'kling-v2.5-turbo-pro': ({ prompt, start }) => generateVideoWithKling(prompt, start),
  'kling-v2.6': ({ prompt, startImage, ratio, duration }) => generateVideoWithKling26(prompt, { startImage, aspectRatio: ratio, duration: duration >= 8 ? 10 : 5, generateAudio: true }),
  'kling-v2.6-motion-control': ({ prompt, start, video, options }) => generateVideoWithKlingMotionControl(prompt, start, video, options.motion ?? { mode: 'std', characterOrientation: 'image', keepOriginalSound: false }),
  'kling-o3-pro-fal': ({ prompt, start, endImage, video, duration, ratio, generateAudio, options }) => generateVideoWithFalKlingO3(prompt, start, {
    endImage, duration, generateAudio, aspectRatio: ratio, multiPrompt: listed(options.multiPrompt), shotType: options.shotType,
    elements: options.elements, referenceVideo: options.useReferenceVideo ? video : undefined,
  }),
  'kling-v3-pro-i2v-fal': (job) => generateVideoWithFalKlingV3Image(job.prompt, job.start, { ...klingV3(job), endImage: job.endImage, elements: job.options.elements }),
  'kling-v3-pro-t2v-fal': (job) => generateVideoWithFalKlingV3Text(job.prompt, { ...klingV3(job), aspectRatio: job.ratio }),

  // A start frame (and its end frame), or a clay or previs render to follow.
  'magi-2': ({ prompt, startImage, endImage, video, duration, ratio, generateAudio, onStatus }) =>
    generateVideoWithMagi2(prompt, { image: startImage, endImage: startImage && !video ? endImage : undefined, referenceVideo: video, duration, aspectRatio: ratio, audio: generateAudio }, onStatus),
});

export const generateVideo = async (job: VideoJob): Promise<MediaItem> => {
  const problem = videoJobProblem(job);
  if (problem) throw new Error(problem);
  const { model, prompt, duration, aspectRatio, startImage, endImage, generateAudio, onStatus } = job;
  const spec = videoModelSpec(model);
  // A stale or agent-supplied id: refuse instead of filming with another model.
  if (!spec || spec.id !== model) throw new Error(`Unknown video model "${String(model)}". Nothing was sent.`);

  if (spec.request) {
    // Not uploaded at all when the model has no end-image field.
    return generateCatalogVideo(model, prompt, { image: startImage, endImage: spec.end ? endImage : undefined, duration, aspectRatio, audio: generateAudio, negativePrompt: job.kling?.negativePrompt || undefined });
  }
  if (spec.host === 'veo') return generateVideoWithVeo(prompt, onStatus ?? (() => {}), aspectRatio as '16:9', startImage, model, duration);
  if (spec.machgen) {
    return generateVideoWithMachgen(spec.machgen.model as MachgenVideoModelId, prompt, { duration, aspectRatio, startImage, endImage: startImage && endImage, ...(job.exactPrompt ? { audio: false, enhancePrompt: false } : {}) });
  }
  if (spec.host === 'local') {
    const [width, height] = videoSizeForAspect(aspectRatio);
    return runLocalModel(model, startImage ? 'i2v' : 't2v', { prompt, width, height, durationSeconds: duration, fps: 24, images: startImage && [startImage] }, onStatus);
  }
  // Auto or an agent may give what this model does not make. The words of a service ("auto", "adaptive") stay.
  const seconds = pickVideoDuration(spec, duration);
  return SENDERS[model as OwnRequestModelId]({
    ...job, duration: seconds, start: startImage as Payload, audio: job.audios?.[0] as Payload, video: job.videos?.[0] as Payload,
    ratio: (/^\d/.test(aspectRatio) ? pickVideoAspect(spec, aspectRatio) : aspectRatio) as '16:9', seconds: seconds as 6, options: job.kling ?? {},
  });
};
