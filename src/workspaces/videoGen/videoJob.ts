/** The models of the Video page as jobs for `generateVideo` (#113). Runway's go through `useRunwayVideo`. */
import { modelTable } from '../../utils/modelTable.ts';
import type { VideoJob } from '../../services/videoGenerationDispatch.ts';
import { GEMINI_OMNI_FLASH_MODEL, geminiOmniAspectOrDefault, geminiOmniDuration, geminiOmniImagesText } from '../../services/geminiOmniVideo.ts';

type Payload = { base64: string; mimeType: string };

/** The page's own names for a model of `generateVideo`. */
const DISPATCHED: Record<string, string> = modelTable({
  'veo-fast': 'veo-3.1-fast-generate-preview',
  veo: 'veo-3.1-generate-preview',
  'gemini-omni-flash': GEMINI_OMNI_FLASH_MODEL,
  'grok-video': 'grok-imagine-video',
  seedance: 'seedance-1.5-pro',
  'seedance-2-fal': 'seedance-2.0-fal',
  'seedance-2-omni-fal': 'seedance-2.0-omni-fal',
  'seedance-25-t2v-fal': 'seedance-2.5-t2v-fal',
  'seedance-25-i2v-fal': 'seedance-2.5-i2v-fal',
  'seedance-25-ref-fal': 'seedance-2.5-omni-fal',
  'wan-i2v': 'wan-2.2-i2v-fast',
  'wan-v27-t2v-fal': 'wan-2.7-t2v-fal',
  'wan-v27-i2v-fal': 'wan-2.7-i2v-fal',
  'wan-30-t2v-fal': 'wan-3.0-t2v-fal',
  'wan-30-i2v-fal': 'wan-3.0-i2v-fal',
  'kling-26': 'kling-v2.6',
  'kling-25': 'kling-v2.5-turbo-pro',
  'kling-motion': 'kling-v2.6-motion-control',
  'pixverse-c1-ref-fal': 'pixverse-c1-reference-fal',
  ltx: 'ltx-2-fast',
  'ltx-23-fast': 'ltx-2.3-fast',
  'ltx-23-pro': 'ltx-2.3-pro',
  'ltx-audio': 'ltx-audio-to-video',
});
/** How many images of the list each model takes. */
const REFERENCES: Record<string, number> = modelTable({ 'seedance-2-omni-fal': 9, 'seedance-25-ref-fal': 30, 'pixverse-c1-ref-fal': 4 });
/** Models that get the end frame only when the page offers one (Auto may have picked them). */
const END_FRAME_IF_OFFERED = /^(ltx-23-|magi-2|machgen-|minimax-h3-fal|hailuo-|happy-wan-|kling-4\.5-)/;

export type VideoPageRequest = {
  modelId: string;
  prompt: string;
  duration: number;
  aspectRatio: string;
  availableAspectRatios: readonly string[];
  startImage?: Payload;
  /** Where the start frame comes from, to tell it from the other references. */
  startImageSource: string;
  startImageUrl?: string;
  endImage?: Payload;
  supportsEndFrame: boolean;
  /** The storyboard references, the start frame first when there is one. */
  references: Array<{ url: string; name: string; payload: Payload }>;
  motionVideo?: Payload;
  audio?: Payload;
  burstMode?: boolean;
  kling: Pick<NonNullable<VideoJob['kling']>, 'negativePrompt' | 'cfgScale' | 'voiceIds' | 'multiPrompt' | 'shotType' | 'elements' | 'useReferenceVideo'>;
  settings: {
    ltxResolution: string; ltxFps: number; ltxCameraMotion: VideoJob['cameraMotion']; ltxGenerateAudio: boolean; ltxAudioResolution: string;
    pVideoResolution: string; pVideoFps: number; pVideoDraftMode: boolean; pVideoPromptUpsampling: boolean; omniResolution: string;
    seedanceResolution: string; seedanceGenerateAudio: boolean; seedanceOmniGenerateAudio: boolean; pixverseGenerateAudio: boolean; klingGenerateAudio: boolean;
  };
  onStatus?: (message: string) => void;
};

/** The settings of the page that go with a model. */
const settingsFor = (modelId: string, { settings, burstMode }: VideoPageRequest): Pick<VideoJob, 'resolution' | 'fps' | 'generateAudio' | 'cameraMotion' | 'draft' | 'promptUpsampling'> => {
  if (modelId === 'gemini-omni-flash') return { resolution: settings.omniResolution };
  if (modelId === 'seedance-25-ref-fal' || modelId === 'seedance-2-omni-fal') return { resolution: settings.seedanceResolution, generateAudio: settings.seedanceOmniGenerateAudio };
  if (modelId.startsWith('seedance-')) return { resolution: settings.seedanceResolution, generateAudio: settings.seedanceGenerateAudio };
  if (modelId === 'pixverse-c1-ref-fal') return { generateAudio: settings.pixverseGenerateAudio };
  if (modelId === 'kling-o3-pro-fal' || modelId.startsWith('kling-v3-')) return { generateAudio: settings.klingGenerateAudio };
  if (modelId.startsWith('ltx-23-')) return { resolution: settings.ltxResolution, fps: settings.ltxFps, cameraMotion: settings.ltxCameraMotion, generateAudio: settings.ltxGenerateAudio };
  if (modelId === 'ltx-audio') return { resolution: settings.ltxAudioResolution };
  if (modelId === 'p-video') return { resolution: settings.pVideoResolution, fps: settings.pVideoFps, draft: settings.pVideoDraftMode, promptUpsampling: settings.pVideoPromptUpsampling };
  if (modelId === 'magi-2') return { generateAudio: !burstMode };
  return {};
};

export const videoPageJob = (request: VideoPageRequest): VideoJob => {
  const { modelId, startImage, references } = request;
  const endImage = END_FRAME_IF_OFFERED.test(modelId) && !request.supportsEndFrame ? undefined : request.endImage;
  const job: VideoJob = {
    model: DISPATCHED[modelId] ?? modelId,
    prompt: request.prompt,
    duration: request.duration,
    // Auto may pick a model that does not make the format chosen.
    aspectRatio: request.availableAspectRatios.includes(request.aspectRatio) ? request.aspectRatio : modelId.startsWith('seedance-') ? 'auto' : '16:9',
    startImage,
    startImageUrl: request.startImageUrl && /^https?:\/\//.test(request.startImageUrl) ? request.startImageUrl : undefined,
    endImage,
    references: references.slice(0, REFERENCES[modelId] ?? 0).map(({ payload }) => payload),
    videos: request.motionVideo && [request.motionVideo],
    audios: request.audio && [request.audio],
    exactPrompt: request.burstMode,
    kling: request.kling,
    onStatus: request.onStatus,
    ...settingsFor(modelId, request),
  };
  if (modelId !== 'gemini-omni-flash') return job;
  // Gemini Omni Flash: references beside the frames (#71); the added text says which image is which.
  const beside = references.filter(({ url }) => url !== request.startImageSource);
  const endBeside = Boolean(startImage && endImage);
  const imagesText = geminiOmniImagesText([
    ...(startImage ? [{ label: 'start frame', purpose: '', isStartFrame: true }] : []),
    ...beside.map(({ name }) => ({ label: name, purpose: 'reference for its look' })),
  ], endBeside);
  return {
    ...job,
    prompt: [request.prompt, imagesText].filter(Boolean).join('\n\n'),
    aspectRatio: geminiOmniAspectOrDefault(request.aspectRatio),
    duration: geminiOmniDuration(request.duration, endBeside),
    references: beside.map(({ payload }) => payload),
  };
};
