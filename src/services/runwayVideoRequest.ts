/**
 * Request bodies for Runway's video endpoints (POST /v1/image_to_video and /v1/text_to_video),
 * one shape per model. Pure: no fetch, no storage, so it can be unit tested.
 *
 * Field names, limits and enums follow https://docs.dev.runwayml.com/openapi.json as read on
 * 2026-12-08 (the 2026-12-13 additions: the vendored spec of 2026-12-09; Kling 4.5: the spec of
 * 2026-12-18). Re-check the spec when
 * Runway changes a model.
 */
import { imageSizeOf } from '../utils/imageHeader.ts';
import { isPublicHttpsUrl } from '../utils/publicUrl.ts';

export type RunwayVideoModel =
  | 'gen4.5' | 'seedance2_5' | 'kling_4' | 'kling_4_5' | 'hailuo3' | 'wan3' | 'wan3_prime'
  | 'gemini_omni_flash_1.2'
  | 'kling_4_flash' | 'kling3.0_standard' | 'kling3.0_pro' | 'kling3.0_4k'
  | 'klingO3_standard' | 'klingO3_pro' | 'klingO3_4k' | 'kling2.5_turbo_pro'
  | 'seedance2' | 'seedance2_fast' | 'seedance2_mini' | 'seedance2_5_flash' | 'seedance2_6'
  | 'h3_max' | 'happywan' | 'happywan_prime' | 'grok_imagine_1_5' | 'grok_imagine_1_5_lite';
export type RunwayAspect = '16:9' | '9:16';
export type RunwayResolution = '360p' | '480p' | '720p' | '768p' | '1080p' | '2k' | '4k';
/** An https URL, a data:image URI, or raw base64 with its MIME type. */
export type RunwayImageInput = string | { base64: string; mimeType: string };

type Pixels = Record<RunwayAspect, string>;

/**
 * Audio clips a model takes as `referenceAudio` (voice, dialogue or sound to follow), from the spec's
 * text (#58). Only without keyframes: Runway refuses them with `first`/`last` frames (HappyWan says so
 * in the schema), so the editor sends them in references mode only, on text_to_video.
 */
export type RunwayAudioSpec = {
  maxItems: number;
  /** Combined length of all clips, in seconds. */
  maxTotalSeconds: number;
  /** "must be less than 30 seconds" (Seedance 2.5): exactly the maximum is refused. */
  totalExclusive?: boolean;
  /** Length of each clip (HappyWan 2–45 s, Grok Imagine 1.5 3–15 s). */
  clipSeconds?: { min: number; max: number };
  /** Grok Imagine 1.5: "Audio references require at least one image reference". */
  needsImageReference?: boolean;
};

export type RunwayVideoSpec = {
  label: string;
  promptMax: number;
  /** The same limit when nothing in it is English; a mixed prompt shares the two (Kling 4.0, 4.0 Flash and 4.5). */
  promptMaxOther?: number;
  /** Shortest prompt Runway accepts when one is sent (Kling 3.0, O3 and 2.5 Turbo: 2). */
  promptMin?: number;
  /** Image-to-video accepts an empty prompt. Text-to-video always needs one. */
  promptOptionalWithImage: boolean;
  duration: { min: number; max: number };
  /** Only these whole seconds (Kling 2.5 Turbo: 5 or 10). */
  durationValues?: number[];
  resolutions: RunwayResolution[];
  defaultResolution: RunwayResolution;
  endFrame: boolean;
  /**
   * An end frame without a start frame (`promptImage: [{ position: "last" }]`). Set only after a
   * successful live call: the schema and the spec's text allow it for Seedance 2.x/2.5, MiniMax H3,
   * WAN 3.0 and HappyWan, but Runway refused Seedance 2.5 live ("You must specify a frame in
   * position `first`", 2026-12-14, #28), so no model has it.
   */
  endOnly?: boolean;
  /** A last frame needs a prompt even though a start frame alone does not (Kling 4.5). */
  endFrameNeedsPrompt?: boolean;
  /** A start frame with reference images needs a prompt, and one alone does not (Kling 4.0 and 4.0 Flash). */
  referencesNeedPrompt?: boolean;
  /** Width ÷ height that a start or end frame may have. Only for models that refuse less than the shapes the app makes (2.39:1). */
  frameShape?: { min: number; max: number };
  /** Reference images (cast, location, props). 0 = not supported. */
  maxReferences: number;
  /** Kling 4.0 and O3 count frames and references together against maxReferences. */
  referencesIncludeFrames?: boolean;
  /** A start frame and reference images in the same request. */
  framesWithReferences: boolean;
  /** Reference images only with a start frame (Kling O3: text_to_video has no `references`). */
  referencesNeedStart?: boolean;
  /** Highest resolution when reference images are sent (Grok Imagine 1.5: 720p). */
  referencesMaxResolution?: RunwayResolution;
  /** 'toggle': `audio` field; 'always': audio is generated with no switch; 'none': no audio. */
  audio: 'toggle' | 'always' | 'none';
  draft?: boolean;
  /** Resolutions that allow `hdr: true`. */
  hdrResolutions?: RunwayResolution[];
  /** Reference audio clips (`referenceAudio`); absent = not supported. */
  referenceAudio?: RunwayAudioSpec;
};

export const RUNWAY_VIDEO_SPECS: Record<RunwayVideoModel, RunwayVideoSpec> = {
  'gen4.5': {
    label: 'Runway Gen-4.5', promptMax: 1000, promptOptionalWithImage: false,
    duration: { min: 2, max: 10 }, resolutions: ['720p'], defaultResolution: '720p',
    endFrame: false, maxReferences: 0, framesWithReferences: false, audio: 'none', frameShape: { min: 0.5, max: 2 },
  },
  seedance2_5: {
    label: 'Runway Seedance 2.5', promptMax: 15000, promptOptionalWithImage: true,
    duration: { min: 4, max: 30 }, resolutions: ['480p', '720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 30, framesWithReferences: false, audio: 'toggle', draft: true,
    referenceAudio: { maxItems: 10, maxTotalSeconds: 30, totalExclusive: true },
  },
  kling_4: {
    label: 'Runway Kling 4.0', promptMax: 26000, promptMaxOther: 11000, referencesNeedPrompt: true, promptOptionalWithImage: true,
    duration: { min: 3, max: 30 }, resolutions: ['720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, referencesIncludeFrames: true, framesWithReferences: true, audio: 'always',
    hdrResolutions: ['1080p', '4k'],
  },
  // Spec of 2026-12-18: start and/or end frame (no reference images), 3–45 s, 1080p, native audio
  // always on. Its 480p draft and enhancement are not offered yet (the draft flow is Seedance's).
  kling_4_5: {
    label: 'Runway Kling 4.5', promptMax: 52000, promptMaxOther: 22000, promptOptionalWithImage: true,
    duration: { min: 3, max: 45 }, resolutions: ['1080p'], defaultResolution: '1080p',
    endFrame: true, endFrameNeedsPrompt: true, maxReferences: 0, framesWithReferences: false, audio: 'always',
  },
  hailuo3: {
    label: 'Runway MiniMax H3', promptMax: 6000, promptOptionalWithImage: false,
    duration: { min: 5, max: 15 }, resolutions: ['768p', '2k'], defaultResolution: '768p',
    endFrame: true, maxReferences: 9, framesWithReferences: false, audio: 'always',
    referenceAudio: { maxItems: 3, maxTotalSeconds: 15 },
  },
  wan3: {
    label: 'Runway WAN 3.0', promptMax: 20000, promptOptionalWithImage: false,
    duration: { min: 2, max: 30 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 5, maxTotalSeconds: 15 },
  },
  wan3_prime: {
    label: 'Runway WAN 3.0 Prime', promptMax: 20000, promptOptionalWithImage: false,
    duration: { min: 2, max: 30 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 5, maxTotalSeconds: 15 },
  },
  'gemini_omni_flash_1.2': {
    label: 'Runway Gemini Omni Flash 1.2', promptMax: 4000, promptOptionalWithImage: false,
    duration: { min: 3, max: 15 }, resolutions: ['360p', '720p', '1080p', '4k'], defaultResolution: '720p',
    // References exist only on text_to_video, so they are the "references" mode.
    endFrame: true, maxReferences: 5, framesWithReferences: false, audio: 'none', frameShape: { min: 0.5, max: 2 },
  },
  kling_4_flash: {
    label: 'Runway Kling 4.0 Flash', promptMax: 26000, promptMaxOther: 11000, referencesNeedPrompt: true, promptOptionalWithImage: true,
    duration: { min: 3, max: 20 }, resolutions: ['720p'], defaultResolution: '720p',
    // Same cap as Kling 4.0, counted with the start frame to be safe (the spec gives only maxItems 10).
    endFrame: false, maxReferences: 10, referencesIncludeFrames: true, framesWithReferences: true, audio: 'always',
  },
  'kling3.0_standard': {
    label: 'Runway Kling 3.0 Standard', promptMax: 2500, promptMin: 2, promptOptionalWithImage: true,
    duration: { min: 3, max: 15 }, resolutions: ['720p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 0, framesWithReferences: false, audio: 'toggle',
  },
  'kling3.0_pro': {
    label: 'Runway Kling 3.0 Pro', promptMax: 2500, promptMin: 2, promptOptionalWithImage: true,
    duration: { min: 3, max: 15 }, resolutions: ['1080p'], defaultResolution: '1080p',
    endFrame: true, maxReferences: 0, framesWithReferences: false, audio: 'toggle',
  },
  'kling3.0_4k': {
    label: 'Runway Kling 3.0 4K', promptMax: 2500, promptMin: 2, promptOptionalWithImage: true,
    duration: { min: 3, max: 15 }, resolutions: ['4k'], defaultResolution: '4k',
    endFrame: true, maxReferences: 0, framesWithReferences: false, audio: 'toggle',
  },
  klingO3_standard: {
    label: 'Runway Kling O3 Standard', promptMax: 2500, promptMin: 2, promptOptionalWithImage: true,
    duration: { min: 3, max: 15 }, resolutions: ['720p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 7, referencesIncludeFrames: true, framesWithReferences: true, referencesNeedStart: true, audio: 'toggle',
  },
  klingO3_pro: {
    label: 'Runway Kling O3 Pro', promptMax: 2500, promptMin: 2, promptOptionalWithImage: true,
    duration: { min: 3, max: 15 }, resolutions: ['1080p'], defaultResolution: '1080p',
    endFrame: true, maxReferences: 7, referencesIncludeFrames: true, framesWithReferences: true, referencesNeedStart: true, audio: 'toggle',
  },
  klingO3_4k: {
    label: 'Runway Kling O3 4K', promptMax: 2500, promptMin: 2, promptOptionalWithImage: true,
    duration: { min: 3, max: 15 }, resolutions: ['4k'], defaultResolution: '4k',
    endFrame: true, maxReferences: 7, referencesIncludeFrames: true, framesWithReferences: true, referencesNeedStart: true, audio: 'toggle',
  },
  'kling2.5_turbo_pro': {
    label: 'Runway Kling 2.5 Turbo Pro', promptMax: 2500, promptMin: 2, promptOptionalWithImage: false,
    duration: { min: 5, max: 10 }, durationValues: [5, 10], resolutions: ['1080p'], defaultResolution: '1080p',
    endFrame: true, maxReferences: 0, framesWithReferences: false, audio: 'none',
  },
  seedance2: {
    label: 'Runway Seedance 2.0', promptMax: 10000, promptOptionalWithImage: true,
    duration: { min: 4, max: 15 }, resolutions: ['480p', '720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 9, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 3, maxTotalSeconds: 15 },
  },
  seedance2_fast: {
    label: 'Runway Seedance 2.0 Fast', promptMax: 10000, promptOptionalWithImage: true,
    duration: { min: 4, max: 15 }, resolutions: ['480p', '720p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 9, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 3, maxTotalSeconds: 15 },
  },
  seedance2_mini: {
    label: 'Runway Seedance 2.0 Mini', promptMax: 10000, promptOptionalWithImage: true,
    duration: { min: 4, max: 15 }, resolutions: ['480p', '720p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 9, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 3, maxTotalSeconds: 15 },
  },
  seedance2_5_flash: {
    label: 'Runway Seedance 2.5 Flash', promptMax: 15000, promptOptionalWithImage: true,
    duration: { min: 4, max: 30 }, resolutions: ['480p', '720p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 5, maxTotalSeconds: 30, totalExclusive: true },
  },
  // Spec of 2026-12-18: Seedance 2.5's request shape at 720p/1080p/4K, with no draft mode.
  seedance2_6: {
    label: 'Runway Seedance 2.6', promptMax: 15000, promptOptionalWithImage: true,
    duration: { min: 4, max: 30 }, resolutions: ['720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 30, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 10, maxTotalSeconds: 30, totalExclusive: true },
  },
  h3_max: {
    label: 'Runway MiniMax H3 Max', promptMax: 6000, promptOptionalWithImage: false,
    duration: { min: 5, max: 15 }, resolutions: ['480p', '768p'], defaultResolution: '768p',
    endFrame: true, maxReferences: 0, framesWithReferences: false, audio: 'always',
  },
  happywan: {
    label: 'Runway HappyWan', promptMax: 25000, promptOptionalWithImage: false,
    duration: { min: 2, max: 45 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 50, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 10, maxTotalSeconds: 45, clipSeconds: { min: 2, max: 45 } },
  },
  happywan_prime: {
    label: 'Runway HappyWan Prime', promptMax: 25000, promptOptionalWithImage: false,
    duration: { min: 2, max: 45 }, resolutions: ['480p', '720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 50, framesWithReferences: false, audio: 'toggle',
    referenceAudio: { maxItems: 10, maxTotalSeconds: 45, clipSeconds: { min: 2, max: 45 } },
  },
  grok_imagine_1_5: {
    label: 'Runway Grok Imagine 1.5', promptMax: 2500, promptOptionalWithImage: true,
    duration: { min: 1, max: 15 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    // References exist only on text_to_video, so they are the "references" mode, capped at 720p.
    endFrame: false, maxReferences: 7, framesWithReferences: false, referencesMaxResolution: '720p', audio: 'always',
    referenceAudio: { maxItems: 3, maxTotalSeconds: 45, clipSeconds: { min: 3, max: 15 }, needsImageReference: true },
  },
  grok_imagine_1_5_lite: {
    label: 'Runway Grok Imagine 1.5 Lite', promptMax: 2500, promptOptionalWithImage: true,
    duration: { min: 1, max: 15 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    endFrame: false, maxReferences: 0, framesWithReferences: false, audio: 'none',
  },
};

export const isRunwayApiVideoModel = (value: unknown): value is RunwayVideoModel =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(RUNWAY_VIDEO_SPECS, value);

const SEEDANCE_PIXELS: Partial<Record<RunwayResolution, Pixels>> = {
  '480p': { '16:9': '854:480', '9:16': '480:854' },
  '720p': { '16:9': '1280:720', '9:16': '720:1280' },
  '1080p': { '16:9': '1920:1080', '9:16': '1080:1920' },
  '4k': { '16:9': '3840:2160', '9:16': '2160:3840' },
};
const KLING_PIXELS: Partial<Record<RunwayResolution, Pixels>> = {
  '720p': { '16:9': '1280:720', '9:16': '720:1280' },
  '1080p': { '16:9': '1920:1080', '9:16': '1080:1920' },
  '4k': { '16:9': '3840:2160', '9:16': '2160:3840' },
};
/** Seedance 2.0 (all variants) uses 864:496 at 480p; 2.5 uses 854:480. */
const SEEDANCE2_PIXELS: Partial<Record<RunwayResolution, Pixels>> = {
  '480p': { '16:9': '864:496', '9:16': '496:864' },
  '720p': { '16:9': '1280:720', '9:16': '720:1280' },
  '1080p': { '16:9': '1920:1080', '9:16': '1080:1920' },
  '4k': { '16:9': '3840:2160', '9:16': '2160:3840' },
};
const GEMINI_OMNI_PIXELS: Partial<Record<RunwayResolution, Pixels>> = {
  '360p': { '16:9': '640:360', '9:16': '360:640' },
  '720p': { '16:9': '1280:720', '9:16': '720:1280' },
  '1080p': { '16:9': '1920:1080', '9:16': '1080:1920' },
  '4k': { '16:9': '3840:2160', '9:16': '2160:3840' },
};
const GROK_LITE_PIXELS: Partial<Record<RunwayResolution, Pixels>> = {
  '480p': { '16:9': '848:480', '9:16': '480:848' },
  '720p': { '16:9': '1280:720', '9:16': '720:1280' },
  '1080p': { '16:9': '1904:1072', '9:16': '1072:1904' },
};
const WAN_PIXELS: Partial<Record<RunwayResolution, Pixels>> = {
  '480p': { '16:9': '832:480', '9:16': '480:832' },
  '720p': { '16:9': '1280:720', '9:16': '720:1280' },
  '1080p': { '16:9': '1920:1080', '9:16': '1080:1920' },
};

/** Runway accepts data URIs up to 5,242,880 characters. */
export const RUNWAY_DATA_URI_MAX = 5_242_880;

export const toRunwayImageUri = (image: RunwayImageInput, what = 'image'): string => {
  let uri: string;
  if (typeof image === 'string') {
    uri = image.trim();
  } else {
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(image.mimeType)) throw new Error(`Runway ${what} must be PNG, JPEG, or WebP.`);
    uri = image.base64.startsWith('data:') ? image.base64 : `data:${image.mimeType};base64,${image.base64}`;
  }
  if (/^https:\/\//i.test(uri)) {
    if (uri.length > 2048) throw new Error(`Runway ${what} URL is longer than 2048 characters.`);
    // Runway downloads it: a private address, or a link whose query lets anyone open the file, is not handed over (#20).
    if (!isPublicHttpsUrl(uri) || /[?#]/.test(uri)) throw new Error(`Runway ${what} has a private address or one with access data (anything after "?" or "#"). Add the image itself instead. Nothing was sent.`);
    return uri;
  }
  if (!/^data:image\//i.test(uri)) throw new Error(`Runway ${what} must be an HTTPS URL or an image data URI.`);
  if (uri.length > RUNWAY_DATA_URI_MAX) throw new Error(`Runway ${what} must be under about 3.9 MB (5 MB as base64).`);
  return uri;
};

/** The audio Runway takes (its "inputs" guide), by the type a file is read with. Ogg and WebM are not in it. */
const AUDIO_TYPES: Readonly<Record<string, string>> = {
  'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mpeg', 'audio/wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/x-wav': 'audio/wav', 'audio/vnd.wave': 'audio/wav',
  'audio/flac': 'audio/flac', 'audio/x-flac': 'audio/flac', 'audio/mp4': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/x-m4a': 'audio/mp4', 'audio/aac': 'audio/aac', 'audio/x-aac': 'audio/aac',
};
const wrongAudio = (what: string) => `Runway ${what} must be MP3, WAV, FLAC, M4A or AAC. Convert it first. Nothing was sent.`;

/** An audio clip to send: an https URL, a data:audio URI, or raw base64 with its MIME type, and its length. */
export type RunwayAudioInput = {
  audio: string | { base64: string; mimeType: string };
  /** Measured length in seconds; the limits are on length, so an unknown one is refused. */
  durationSecs: number;
  label?: string;
};

export const toRunwayAudioUri = (input: RunwayAudioInput['audio'], what = 'audio clip'): string => {
  let uri: string;
  if (typeof input === 'string') {
    uri = input.trim();
  } else {
    if (!/^audio\//i.test(input.mimeType)) throw new Error(`Runway ${what} must be an audio file.`);
    const type = input.mimeType.split(';')[0].trim();
    uri = input.base64.startsWith('data:') ? input.base64 : `data:${type};base64,${input.base64}`;
  }
  // "data:audio/webm;codecs=opus;base64," → "data:audio/webm;base64,": Runway's pattern takes no parameters.
  uri = uri.replace(/^(data:audio\/[\w.+-]+)(?:;\s*[\w.+-]+=[\w.+-]+)+;base64,/i, '$1;base64,');
  if (/^https:\/\//i.test(uri)) {
    if (uri.length > 2048) throw new Error(`Runway ${what} URL is longer than 2048 characters.`);
    // A voice sample's own address can carry a query, so only private ones are refused (#20).
    if (!isPublicHttpsUrl(uri)) throw new Error(`Runway ${what} has a private address. Add the clip itself instead. Nothing was sent.`);
    if (/\.(ogg|oga|opus|webm)$/i.test(new URL(uri).pathname)) throw new Error(wrongAudio(what));
    return uri;
  }
  if (!/^data:audio\/[\w.+-]+;base64,/i.test(uri)) throw new Error(`Runway ${what} must be an HTTPS URL or an audio data URI.`);
  const [, read] = /^data:([^;]+)/.exec(uri)!;
  const type = Object.hasOwn(AUDIO_TYPES, read.toLowerCase()) ? AUDIO_TYPES[read.toLowerCase()] : null;
  if (!type) throw new Error(wrongAudio(what));
  uri = `data:${type}${uri.slice(5 + read.length)}`;
  if (uri.length > RUNWAY_DATA_URI_MAX) throw new Error(`Runway ${what} must be under about 3.9 MB (5 MB as base64).`);
  return uri;
};

const seconds = (value: number) => `${Math.round(value * 10) / 10} s`;

/**
 * Why these clips can't go with this request, or null. `keyframes`: a start or end frame is sent as
 * a keyframe; `imageReferences`: how many reference images go with it.
 */
export const runwayAudioProblem = (
  model: RunwayVideoModel,
  clips: Array<{ durationSecs: number; label?: string }>,
  request: { keyframes: boolean; imageReferences: number },
): string | null => {
  if (clips.length === 0) return null;
  const spec = RUNWAY_VIDEO_SPECS[model];
  const rules = spec?.referenceAudio;
  if (!rules) return `${spec?.label || model} does not take reference audio.`;
  if (request.keyframes) return `${spec.label} takes reference audio only in References mode, not with keyframes.`;
  if (clips.length > rules.maxItems) return `${spec.label} takes at most ${rules.maxItems} audio clips.`;
  if (rules.needsImageReference && request.imageReferences === 0) return `${spec.label} needs at least one reference image to use reference audio.`;
  let total = 0;
  for (const [index, clip] of clips.entries()) {
    const name = clip.label || `Audio ${index + 1}`;
    if (!Number.isFinite(clip.durationSecs) || clip.durationSecs <= 0) return `The length of ${name} is unknown, so its limits can't be checked.`;
    if (rules.clipSeconds && (clip.durationSecs < rules.clipSeconds.min || clip.durationSecs > rules.clipSeconds.max)) {
      return `${spec.label} takes audio clips between ${rules.clipSeconds.min} and ${rules.clipSeconds.max} seconds long; ${name} is ${seconds(clip.durationSecs)}.`;
    }
    total += clip.durationSecs;
  }
  if (rules.totalExclusive ? total >= rules.maxTotalSeconds : total > rules.maxTotalSeconds) {
    return `${spec.label} takes ${rules.totalExclusive ? 'under' : 'up to'} ${rules.maxTotalSeconds} s of audio in total; these clips last ${seconds(total)}.`;
  }
  return null;
};

/** Why a prompt is too long, or null. Letters outside English count for more where the model says so. */
export const runwayPromptProblem = (model: RunwayVideoModel, prompt: string): string | null => {
  const { label, promptMax, promptMaxOther } = RUNWAY_VIDEO_SPECS[model];
  const text = prompt.trim();
  if (text.length > promptMax) return `${label} prompts are limited to ${promptMax} characters.`;
  if (!promptMaxOther) return null;
  const other = text.match(/[^\x00-\x7f]/g)?.length ?? 0;
  return (text.length - other) / promptMax + other / promptMaxOther > 1
    ? `${label} prompts are limited to ${promptMax} characters in English and ${promptMaxOther} in other alphabets, and this one goes over the two together.`
    : null;
};

export type RunwayVideoRequestInput = {
  model: RunwayVideoModel;
  prompt: string;
  duration: number;
  aspect: RunwayAspect;
  /** Defaults to the model's defaultResolution. */
  resolution?: RunwayResolution;
  startImage?: RunwayImageInput;
  endImage?: RunwayImageInput;
  referenceImages?: RunwayImageInput[];
  /** Only for models with audio 'toggle'. Defaults to true. */
  audio?: boolean;
  /** Seedance 2.5 only: a cheap 480p preview that can be enhanced later. */
  draft?: boolean;
  /** Kling 4.0 only, at 1080p or 4K. */
  hdr?: boolean;
  /** Reference audio clips, without keyframes only (#58). */
  referenceAudio?: RunwayAudioInput[];
};

export type RunwayVideoRequest = {
  endpoint: '/image_to_video' | '/text_to_video';
  body: Record<string, unknown>;
  resolution: RunwayResolution;
};

const pixelRatio = (table: Partial<Record<RunwayResolution, Pixels>>, resolution: RunwayResolution, aspect: RunwayAspect) => {
  const pixels = table[resolution];
  if (!pixels) throw new Error(`No ${aspect} size for ${resolution}.`);
  return pixels[aspect];
};

/**
 * Build one Runway video request. Throws a readable error when the model can't take the
 * inputs, instead of letting Runway reject it after upload.
 *
 * Routing: a start frame goes to image_to_video. Reference images without a start frame go
 * to text_to_video as `references`, which every reference-capable model accepts there.
 */
export const buildRunwayVideoRequest = (input: RunwayVideoRequestInput): RunwayVideoRequest => {
  const spec = RUNWAY_VIDEO_SPECS[input.model];
  if (!spec) throw new Error(`Unknown Runway video model: ${input.model}`);
  const label = spec.label;

  const prompt = input.prompt.trim();
  const hasStart = Boolean(input.startImage);
  // An end frame alone is a keyframe request too (image_to_video) on models that allow it.
  const endOnly = Boolean(input.endImage) && !hasStart;
  const tooLong = runwayPromptProblem(input.model, prompt);
  if (tooLong) throw new Error(tooLong);
  if (!prompt && !((hasStart || (endOnly && spec.endOnly)) && spec.promptOptionalWithImage)) throw new Error(`${label} needs a prompt.`);
  if (!prompt && input.referenceImages?.length && spec.referencesNeedPrompt) throw new Error(`${label} needs a prompt to use reference images.`);
  if (!prompt && input.endImage && spec.endFrameNeedsPrompt) throw new Error(`${label} needs a prompt to use an end frame.`);
  if (prompt && spec.promptMin && prompt.length < spec.promptMin) throw new Error(`${label} prompts need at least ${spec.promptMin} characters.`);

  if (!Number.isInteger(input.duration) || input.duration < spec.duration.min || input.duration > spec.duration.max) {
    throw new Error(`${label} duration must be ${spec.duration.min}–${spec.duration.max} seconds.`);
  }
  if (spec.durationValues && !spec.durationValues.includes(input.duration)) {
    throw new Error(`${label} duration must be ${spec.durationValues.join(' or ')} seconds.`);
  }

  const requested = input.resolution || spec.defaultResolution;
  if (!spec.resolutions.includes(requested)) throw new Error(`${label} supports ${spec.resolutions.join(', ')}, not ${requested}.`);
  // Seedance drafts render at 480p whatever size was asked for; the ratio keeps the requested size.
  const resolution: RunwayResolution = input.draft && spec.draft ? '480p' : requested;

  if (input.endImage && !spec.endFrame) throw new Error(`${label} does not take an end frame.`);
  if (endOnly && !spec.endOnly) throw new Error(`${label} needs a start frame to use an end frame.`);

  const references = (input.referenceImages || []).map((image, index) => ({ uri: toRunwayImageUri(image, `reference image ${index + 1}`) }));
  if (references.length > 0 && spec.maxReferences === 0) throw new Error(`${label} does not take reference images.`);
  if (references.length > 0 && !hasStart && spec.referencesNeedStart) {
    throw new Error(`${label} needs a start frame to use reference images.`);
  }
  const maxWithReferences = spec.referencesMaxResolution;
  if (references.length > 0 && maxWithReferences && spec.resolutions.indexOf(resolution) > spec.resolutions.indexOf(maxWithReferences)) {
    throw new Error(`${label} takes reference images up to ${maxWithReferences}. Pick 720p or lower, or switch to keyframes.`);
  }
  if (references.length > 0 && endOnly) throw new Error(`${label} can't combine an end frame with reference images. Send one or the other.`);
  if (references.length > 0 && hasStart && !spec.framesWithReferences) {
    throw new Error(`${label} can't combine a start frame with reference images. Send one or the other.`);
  }
  const frameCount = (hasStart ? 1 : 0) + (input.endImage ? 1 : 0);
  const counted = references.length + (spec.referencesIncludeFrames ? frameCount : 0);
  if (counted > spec.maxReferences && references.length > 0) {
    throw new Error(`${label} takes at most ${spec.maxReferences} reference images${spec.referencesIncludeFrames ? ', frames included' : ''}.`);
  }

  if (input.draft && !spec.draft) throw new Error(`${label} has no draft mode.`);
  if (input.hdr && !spec.hdrResolutions) throw new Error(`${label} has no HDR output.`);
  if (input.hdr && !spec.hdrResolutions!.includes(resolution)) throw new Error(`${label} HDR needs ${spec.hdrResolutions!.join(' or ')}.`);

  const audioClips = input.referenceAudio || [];
  const audioProblem = runwayAudioProblem(input.model, audioClips, { keyframes: hasStart || Boolean(input.endImage), imageReferences: references.length });
  if (audioProblem) throw new Error(audioProblem);
  const referenceAudio = audioClips.map((clip, index) => ({ type: 'audio', uri: toRunwayAudioUri(clip.audio, clip.label || `audio clip ${index + 1}`) }));

  const start = hasStart ? toRunwayImageUri(input.startImage!, 'start frame') : undefined;
  const end = input.endImage ? toRunwayImageUri(input.endImage, 'end frame') : undefined;
  for (const [name, uri] of [['start', start], ['end', end]]) {
    const size = spec.frameShape && uri ? imageSizeOf(uri) : null;
    if (size && (size.width / size.height < spec.frameShape!.min || size.width / size.height > spec.frameShape!.max)) {
      throw new Error(`${label} takes frames up to twice as wide as high, or twice as high as wide; the ${name} frame is ${size.width}×${size.height}. Crop it or pick another model. Nothing was sent.`);
    }
  }
  // A single start frame goes as a plain string; with an end frame, as positioned keyframes; an
  // end frame alone as one "last" keyframe.
  const promptImage = start
    ? (end ? [{ uri: start, position: 'first' }, { uri: end, position: 'last' }] : start)
    : end ? [{ uri: end, position: 'last' }] : undefined;
  const endpoint: RunwayVideoRequest['endpoint'] = promptImage ? '/image_to_video' : '/text_to_video';

  const body: Record<string, unknown> = { model: input.model };
  if (prompt) body.promptText = prompt;
  if (promptImage) body.promptImage = promptImage;
  body.duration = input.duration;

  switch (input.model) {
    case 'gen4.5':
      body.ratio = input.aspect === '9:16' ? '720:1280' : '1280:720';
      break;
    case 'seedance2_5':
      body.ratio = pixelRatio(SEEDANCE_PIXELS, requested, input.aspect);
      if (input.draft) body.draft = true;
      break;
    case 'kling_4':
      // image_to_video only takes quality tiers; the video keeps the first frame's framing.
      body.ratio = start ? `auto_${resolution}` : pixelRatio(KLING_PIXELS, resolution, input.aspect);
      if (input.hdr) body.hdr = true;
      break;
    case 'kling_4_5':
      // image_to_video only takes quality tiers: the video keeps the frames' aspect ratio.
      body.ratio = promptImage ? `auto_${resolution}` : pixelRatio(KLING_PIXELS, resolution, input.aspect);
      break;
    case 'hailuo3':
      body.resolution = resolution;
      // 'adaptive' follows the frames. Reference images have no framing to follow: the ratio of the project is sent.
      body.ratio = promptImage ? 'adaptive' : input.aspect;
      break;
    case 'wan3':
    case 'wan3_prime':
      // Keyframe requests must use auto_*; the aspect ratio follows the first frame.
      body.ratio = promptImage ? `auto_${resolution}` : pixelRatio(WAN_PIXELS, resolution, input.aspect);
      break;
    case 'happywan':
    case 'happywan_prime':
      // auto_* follows the framing of the keyframes, like WAN 3.0 (also an end frame alone).
      body.ratio = promptImage ? `auto_${resolution}` : pixelRatio(SEEDANCE_PIXELS, resolution, input.aspect);
      break;
    case 'gemini_omni_flash_1.2':
      body.ratio = pixelRatio(GEMINI_OMNI_PIXELS, resolution, input.aspect);
      break;
    case 'kling_4_flash':
      body.ratio = start ? 'auto_720p' : pixelRatio(KLING_PIXELS, '720p', input.aspect);
      break;
    case 'kling3.0_standard':
    case 'kling3.0_pro':
    case 'kling3.0_4k':
    case 'klingO3_standard':
    case 'klingO3_pro':
    case 'klingO3_4k':
    case 'kling2.5_turbo_pro':
      // Each tier has one size; image_to_video follows the first frame's framing.
      if (!start) body.ratio = pixelRatio(KLING_PIXELS, resolution, input.aspect);
      break;
    case 'seedance2':
    case 'seedance2_fast':
    case 'seedance2_mini':
      body.ratio = pixelRatio(SEEDANCE2_PIXELS, resolution, input.aspect);
      break;
    case 'seedance2_5_flash':
    case 'seedance2_6':
      body.ratio = pixelRatio(SEEDANCE_PIXELS, resolution, input.aspect);
      break;
    case 'h3_max':
      // No ratio field: the framing follows the first frame (16:9 for text only).
      body.resolution = resolution;
      break;
    case 'grok_imagine_1_5':
      body.resolution = resolution;
      if (!start) body.ratio = input.aspect;
      break;
    case 'grok_imagine_1_5_lite':
      body.ratio = start ? `auto_${resolution}` : pixelRatio(GROK_LITE_PIXELS, resolution, input.aspect);
      break;
  }

  if (spec.audio === 'toggle') body.audio = input.audio ?? true;
  if (references.length > 0) body.references = references;
  if (referenceAudio.length > 0) body.referenceAudio = referenceAudio;

  return { endpoint, body, resolution };
};

/** Models whose rate depends on the audio switch (Kling 3.0 Standard and Pro). */
export const RUNWAY_AUDIO_PRICED_MODELS: ReadonlySet<RunwayVideoModel> = new Set(['kling3.0_standard', 'kling3.0_pro']);

/**
 * Key for usage records and pricing: the model, plus the resolution where it changes the rate,
 * plus `:audio` for the models whose audio switch changes the rate.
 */
export const runwayUsageModelKey = (model: RunwayVideoModel, resolution: RunwayResolution, audio?: boolean) =>
  model === 'gen4.5' ? model : `${model}:${resolution}${audio && RUNWAY_AUDIO_PRICED_MODELS.has(model) ? ':audio' : ''}`;

/**
 * How a model uses images:
 * - 'start-only': a start frame (and an end frame where the model takes one), no references.
 * - 'choose': keyframes (start and optional end frame) OR reference images, never both in one
 *   request (Seedance 2.5, MiniMax H3, WAN 3.0): Runway's docs say "the two modes cannot be mixed".
 * - 'both': keyframes and reference images together (Kling 4.0).
 */
export type RunwayImageModes = 'start-only' | 'choose' | 'both';
export type RunwayImageMode = 'keyframes' | 'references';

export const runwayImageModes = (model: RunwayVideoModel): RunwayImageModes => {
  const spec = RUNWAY_VIDEO_SPECS[model];
  if (spec.maxReferences === 0) return 'start-only';
  return spec.framesWithReferences ? 'both' : 'choose';
};

/** Is an end frame used for this model in this mode? */
export const runwayUsesEndFrame = (model: RunwayVideoModel, mode: RunwayImageMode) => {
  const modes = runwayImageModes(model);
  return RUNWAY_VIDEO_SPECS[model].endFrame && (modes !== 'choose' || mode === 'keyframes');
};

/** Are reference images used for this model in this mode? */
export const runwayUsesReferences = (model: RunwayVideoModel, mode: RunwayImageMode) => {
  const modes = runwayImageModes(model);
  return modes === 'both' || (modes === 'choose' && mode === 'references');
};

/** Is reference audio sent for this model in this mode? Only in References mode (or a model without keyframes). */
export const runwayUsesReferenceAudio = (model: RunwayVideoModel, mode: RunwayImageMode) =>
  Boolean(RUNWAY_VIDEO_SPECS[model]?.referenceAudio) && runwayUsesReferences(model, mode) && runwayImageModes(model) === 'choose';

const sameImage = (a: RunwayImageInput, b: RunwayImageInput) =>
  (typeof a === 'string' ? a : a.base64) === (typeof b === 'string' ? b : b.base64);

/**
 * The images to send for the chosen mode. In reference mode the start frame, if any, becomes the
 * first reference instead of a keyframe. The start frame is never sent twice.
 */
export const pickRunwayImages = (
  model: RunwayVideoModel,
  mode: RunwayImageMode,
  images: { startImage?: RunwayImageInput; endImage?: RunwayImageInput; referenceImages?: RunwayImageInput[] },
): Pick<RunwayVideoRequestInput, 'startImage' | 'endImage' | 'referenceImages'> => {
  const start = images.startImage;
  const references = (images.referenceImages || []).filter((image) => !start || !sameImage(image, start));
  const endImage = runwayUsesEndFrame(model, mode) ? images.endImage : undefined;
  const modes = runwayImageModes(model);
  if (modes === 'start-only') return start && endImage ? { startImage: start, endImage } : { startImage: start };
  // An end frame without a start frame only where the model allows it (RunwayVideoSpec.endOnly).
  const endAlone = RUNWAY_VIDEO_SPECS[model].endOnly;
  if (modes === 'both') return { startImage: start, endImage: start || endAlone ? endImage : undefined, referenceImages: references };
  if (mode === 'keyframes') return { startImage: start, endImage: start || endAlone ? endImage : undefined };
  return { referenceImages: start ? [start, ...references] : references };
};

/**
 * How many images a request will send (some models, e.g. MiniMax H3, bill per input image), from
 * what the user has picked, before the images are loaded. Same rules as pickRunwayImages.
 */
export const runwayInputImageCount = (
  model: RunwayVideoModel,
  mode: RunwayImageMode,
  picked: { hasStart?: boolean; hasEnd?: boolean; referenceCount?: number },
) => {
  const placeholder = (id: string): RunwayImageInput => ({ base64: id, mimeType: 'image/png' });
  const images = pickRunwayImages(model, mode, {
    startImage: picked.hasStart ? placeholder('start') : undefined,
    endImage: picked.hasEnd ? placeholder('end') : undefined,
    referenceImages: Array.from({ length: Math.max(0, picked.referenceCount || 0) }, (_, index) => placeholder(`ref-${index}`)),
  });
  return (images.startImage ? 1 : 0) + (images.endImage ? 1 : 0) + (images.referenceImages?.length || 0);
};

/**
 * An end frame given without a start frame that this model and mode would leave out (models that
 * need a first frame, models without end frames such as Gen-4.5, references mode). The Video
 * workspace refuses such a request before paying instead of filming from text while the end frame
 * shows as attached.
 */
export const runwayDropsLoneEndFrame = (model: RunwayVideoModel, mode: RunwayImageMode, picked: { hasStart?: boolean; hasEnd?: boolean }) =>
  Boolean(picked.hasEnd) && !picked.hasStart
  && !pickRunwayImages(model, mode, { endImage: { base64: 'end', mimeType: 'image/png' } }).endImage;

/** Inputs billed one by one: the images, and for Grok Imagine 1.5 each reference audio too. */
export const runwayBilledInputs = (model: RunwayVideoModel, images: number, audioClips: number) => images + (model === 'grok_imagine_1_5' ? audioClips : 0);
