/** The models of the Video page as jobs for `generateVideo` (#113). Runway's go through `useRunwayVideo`. */
import { videoModelSpec, type VideoModelSpec } from '../../services/videoModels.ts';
import type { VideoJob } from '../../services/videoGenerationDispatch.ts';
import { klingElementsText } from '../../services/klingRequest.ts';
import { geminiOmniAspectOrDefault, geminiOmniDuration, geminiOmniImagesText } from '../../services/geminiOmniVideo.ts';

type Payload = { base64: string; mimeType: string };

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
  kling: Pick<NonNullable<VideoJob['kling']>, 'negativePrompt' | 'cfgScale' | 'multiPrompt' | 'shotType' | 'useReferenceVideo'>;
  settings: {
    ltxResolution: string; ltxFps: number; ltxCameraMotion: VideoJob['cameraMotion']; ltxGenerateAudio: boolean;
    pVideoResolution: string; pVideoFps: number; pVideoDraftMode: boolean; pVideoPromptUpsampling: boolean; omniResolution: string;
    seedanceResolution: string; seedanceGenerateAudio: boolean; seedanceOmniGenerateAudio: boolean; pixverseGenerateAudio: boolean; klingGenerateAudio: boolean;
  };
  onStatus?: (message: string) => void;
};

/** The settings of the page that go with a model. */
const settingsFor = (group: VideoModelSpec['settings'], { settings, burstMode }: VideoPageRequest): Pick<VideoJob, 'resolution' | 'fps' | 'generateAudio' | 'cameraMotion' | 'draft' | 'promptUpsampling'> => {
  switch (group) {
    case 'gemini-omni': return { resolution: settings.omniResolution };
    case 'seedance-omni': return { resolution: settings.seedanceResolution, generateAudio: settings.seedanceOmniGenerateAudio };
    case 'seedance': return { resolution: settings.seedanceResolution, generateAudio: settings.seedanceGenerateAudio };
    case 'pixverse': return { generateAudio: settings.pixverseGenerateAudio };
    case 'kling-o3':
    case 'kling-v3': return { generateAudio: settings.klingGenerateAudio };
    case 'ltx-2.3-fast':
    case 'ltx-2.3-pro': return { resolution: settings.ltxResolution, fps: settings.ltxFps, cameraMotion: settings.ltxCameraMotion, generateAudio: settings.ltxGenerateAudio };
    case 'p-video': return { resolution: settings.pVideoResolution, fps: settings.pVideoFps, draft: settings.pVideoDraftMode, promptUpsampling: settings.pVideoPromptUpsampling };
    case 'magi': return { generateAudio: !burstMode };
    default: return {};
  }
};

export const videoPageJob = (request: VideoPageRequest): VideoJob => {
  const { modelId, startImage, references } = request;
  const spec = videoModelSpec(modelId);
  // One left from another model is not sent (Auto may have picked this one).
  const endImage = spec?.end && request.supportsEndFrame ? request.endImage : undefined;
  const job: VideoJob = {
    model: spec?.id ?? modelId,
    prompt: request.prompt,
    duration: request.duration,
    // Auto may pick a model that does not make the format chosen.
    aspectRatio: request.availableAspectRatios.includes(request.aspectRatio) ? request.aspectRatio : spec?.settings?.startsWith('seedance') ? 'auto' : '16:9',
    startImage,
    startImageUrl: request.startImageUrl && /^https?:\/\//.test(request.startImageUrl) ? request.startImageUrl : undefined,
    endImage,
    references: references.slice(0, spec?.references ?? 0).map(({ payload }) => payload),
    videos: request.motionVideo && [request.motionVideo],
    audios: request.audio && [request.audio],
    exactPrompt: request.burstMode,
    kling: request.kling,
    onStatus: request.onStatus,
    ...settingsFor(spec?.settings, request),
  };
  // Kling O3 finds the clip to follow by its name in the text.
  if (spec?.settings === 'kling-o3' && request.kling.useReferenceVideo && request.motionVideo && !request.burstMode) return { ...job, prompt: `${request.prompt}\n\n${klingElementsText([], true)}` };
  if (spec?.settings !== 'gemini-omni') return job;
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
