/**
 * One entry per video model that does not run on Runway (#126; Runway's are `RUNWAY_VIDEO_SPECS`). Filming, the Video
 * page, Auto, the review, the prices, Burst Frame and the request all read it, so a new model is one entry here:
 *
 * - With a `request`, nothing else is needed: the body is built from its field names (fal, Higgsfield or Replicate).
 *   Use the names of the provider's published schema; they refuse unknown ones.
 * - MachGen, Veo and the local models are sent by their service from the entry too.
 * - A model with a body of its own also needs its function in `videoGenerationDispatch.ts` (tsc asks for it).
 *
 * Its price is read again at each start only with a row in `utils/providerPrices.ts` and `utils/livePrices.ts`; without
 * one, the price of the entry is shown as an estimate. No browser imports.
 */
import { GEMINI_OMNI_DEFAULT_DURATION, GEMINI_OMNI_MAX_IMAGES, geminiOmniDurationOptions } from './geminiOmniVideo.ts';

/** t2v: from the text alone. i2v: from a start frame. reference: from images (or clips) to follow, with no start frame. */
export type VideoMode = 't2v' | 'i2v' | 'reference';

/**
 * Who runs it, and so whose key pays: `veo` only through Replicate since Google closed it; `fal or byteplus`, `sandai or
 * wavespeed`, and fal with a `request.higgsfield`, as chosen in Settings.
 */
export type VideoModelHost = 'fal' | 'fal or byteplus' | 'higgsfield' | 'replicate' | 'veo' | 'gemini' | 'xai' | 'machgen' | 'sandai or wavespeed' | 'local';

/** A family of options in the forms (`filmingSettingControls`, the Video page) and in the request. */
export type VideoSettingsGroup = 'veo' | 'gemini-omni' | 'seedance' | 'seedance-omni' | 'pixverse' | 'kling-o3' | 'kling-v3' | 'ltx-2.3-fast' | 'ltx-2.3-pro' | 'p-video' | 'magi';

/**
 * When some takes cost another price per second. `silent`: without sound. `longer`: of that length or more.
 * `withClip`: with a clip to follow, whose own seconds are billed too.
 */
type OtherTakes = { silent?: number; longer?: { seconds: number; usdPerSecond: number }; withClip?: number };
/** Dollars per second at the resolution the app asks for, with sound. */
export type TakePrices = { usdPerSecond: number } & OtherTakes;

/** A body described by its field names. */
export type VideoRequestSchema = {
  /** Endpoints: `image` with a start frame, `text` without. A Replicate model gives its name in the ones it has. */
  paths?: { text?: string; image?: string };
  /** The same model on Higgsfield, with what its published schema does in another way, and its own price there. */
  higgsfield?: { text?: string; image?: string; fields?: Partial<Omit<VideoRequestSchema, 'paths' | 'higgsfield'>>; price?: TakePrices };
  imageField: string;
  endField?: string;
  /** `aspect_ratio` only without a start frame (with one, the model takes the frame's). */
  aspectOnlyForText?: boolean;
  /** It has no `aspect_ratio` at all. */
  noAspect?: true;
  resolutions?: readonly string[];
  defaultResolution?: string;
  /** "6" instead of 6. */
  durationAsString?: boolean;
  audioField?: { name: string; kind: 'boolean' | 'onoff' };
  negativePrompt?: boolean;
  /** Always sent. */
  extra?: Readonly<Record<string, unknown>>;
};

/** A row of Usage & Cost: dollars per second, as the provider bills them. */
type PriceRow = { rateId: string; model: string; label: string; provider?: 'replicate' | 'byteplus' | 'wavespeed' } & TakePrices;

export type VideoModelSpec = {
  /** Saved with a shot; what `generateVideo` takes. */
  id: string;
  /** The name the Video page saves and gives to agents, when it is another one. */
  pageId?: string;
  label: string;
  goodFor: string;
  /** What the Video page advises under the picker; unset: a general text. */
  guidance?: string;
  badge?: string;
  logo?: 'google' | 'bytedance' | 'xai';
  /** Unset: in Filming and in the Video page. */
  only?: 'filming' | 'video';
  /** Not in the Video page's list: saved settings and agents still reach it. */
  unlisted?: true;
  /** Auto never picks it. */
  onlyWhenChosen?: true;

  host: VideoModelHost;
  modes: readonly VideoMode[];
  /** Takes an end frame, next to a start frame. */
  end?: true;
  /** The most images it follows. */
  references?: number;
  /** A clip to follow. 'when chosen': there is a switch for it. */
  video?: 'optional' | 'required' | 'when chosen';
  /** A voice or track the model follows. */
  audio?: 'optional' | 'required';
  /** It takes several clips to follow, with the limits of this Runway model. */
  audioLimitsOf?: 'seedance2' | 'seedance2_5';
  /** Makes its own sound. */
  nativeAudio?: true;
  /** Filming asks for a start frame (or a storyboard image) unless it is 'optional', or 'none': filmed as text. */
  filmingStart?: 'optional' | 'none';
  /** Several storyboard panels go to it as one picture. */
  storyboardCollage?: true;
  settings?: VideoSettingsGroup;

  /** Seconds on offer. */
  durations: readonly number[];
  defaultDuration: number;
  /** It makes one length, which is not asked for nor sent. */
  fixedLength?: true;
  /** With this file the take lasts as long as it, whatever length was chosen, and is paid by the second. */
  lastsAs?: 'audio' | 'video';
  /** The resolution its price is for, when a higher one can be chosen. */
  pricedAt?: '720p' | '1080p';
  aspectRatios: readonly string[];

  request?: VideoRequestSchema;
  /** A rough time to render, for the progress bar. */
  estimatedMs?: number;
  /** Its name in MachGen, short-edge heights (best first) and frames per second. */
  machgen?: { model: string; heights: readonly number[]; fps: number };
  /** `byResolution`: calculated from what Google bills (geminiOmniVideo.ts). With a `request`, one row per endpoint. */
  price?: (PriceRow & { others?: readonly PriceRow[] }) | TakePrices | { byResolution: true };
  /** References that its price covers, and what each of the others adds. */
  imagesIncluded?: number;
  usdPerExtraImage?: number;
  /** Added once to each take. */
  usdPerTake?: number;
  /** A part of a second is billed as a whole one. */
  wholeSeconds?: true;
  /** The longest text it takes, in characters (`promptBytes`: in UTF-8 bytes, where an accented letter counts as two or more). */
  promptLimit?: number;
  promptBytes?: number;
  /** Can make a Burst Frame from one start frame (burstModels.ts). `rateId`: the price shown for it. */
  burst?: { aliases?: readonly string[]; family: 'seedance' | 'kling' | 'wan' | 'minimax'; promptLimit?: number; numbering?: 'hash'; leadIn?: string; rateId?: string; note?: string };
};

const seconds = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const WIDE = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
/** MiniMax / Hailuo read square brackets as camera commands: number with "#07" and lead with "[Static shot]". */
const MINIMAX_BURST = { family: 'minimax', promptLimit: 2000, numbering: 'hash', leadIn: '[Static shot]' } as const;

/** In the order of the pickers. */
export const VIDEO_MODEL_SPECS = [
  {
    id: 'veo-3.1-fast-generate-preview', pageId: 'veo-fast', label: 'Veo 3.1 Fast', logo: 'google',
    goodFor: 'Fast cinematic video with audio. Needs Google models set to run through Replicate: Google shut Veo down in the Gemini API',
    host: 'veo', modes: ['t2v', 'i2v'], settings: 'veo',
    durations: [4, 6, 8], defaultDuration: 8, aspectRatios: ['16:9', '9:16'],
    price: { rateId: 'gemini-veo-fast', model: 'veo-3.1-fast-generate-preview', usdPerSecond: 0.15, label: 'Veo 3.1 Fast', others: [{ rateId: 'replicate-veo-fast', model: 'google/veo-3.1-fast', usdPerSecond: 0.15, label: 'Veo 3.1 Fast (Replicate)', provider: 'replicate' }] },
  },
  {
    id: 'veo-3.1-generate-preview', pageId: 'veo', label: 'Veo 3.1 (High Quality)', logo: 'google',
    goodFor: 'Highest quality cinematic video with audio. Needs Google models set to run through Replicate: Google shut Veo down in the Gemini API',
    host: 'veo', modes: ['t2v', 'i2v'], settings: 'veo',
    durations: [4, 6, 8], defaultDuration: 8, aspectRatios: ['16:9', '9:16'],
    price: { rateId: 'gemini-veo-hq', model: 'veo-3.1-generate-preview', usdPerSecond: 0.4, label: 'Veo 3.1 HQ', others: [{ rateId: 'replicate-veo-hq', model: 'google/veo-3.1', usdPerSecond: 0.4, label: 'Veo 3.1 HQ (Replicate)', provider: 'replicate' }] },
  },
  {
    id: 'gemini-omni-1.2-flash', pageId: 'gemini-omni-flash', label: 'Gemini Omni Flash 1.2', logo: 'google',
    goodFor: 'Google\'s replacement for Veo, on your Gemini key: text, start frame (+ end frame) and reference images (6 images in all), 3–15 s (10 s between two frames), native audio, 360p to 4K',
    onlyWhenChosen: true,
    host: 'gemini', modes: ['t2v', 'i2v', 'reference'], end: true, references: GEMINI_OMNI_MAX_IMAGES, filmingStart: 'optional', settings: 'gemini-omni',
    durations: geminiOmniDurationOptions(false), defaultDuration: GEMINI_OMNI_DEFAULT_DURATION, aspectRatios: ['16:9', '9:16'],
    price: { byResolution: true },
  },
  {
    id: 'grok-imagine-video', pageId: 'grok-video', label: 'Grok Imagine (Text)', logo: 'xai',
    goodFor: 'Creative text-to-video generation',
    host: 'xai', modes: ['t2v'],
    durations: [3, 5, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'xai-grok-video', model: 'grok-imagine-video', usdPerSecond: 0.05, label: 'Grok Imagine Video (estimated/sec)' },
  },
  {
    id: 'seedance-1.5-pro', pageId: 'seedance', label: 'Seedance 1.5 Pro', logo: 'bytedance',
    goodFor: 'Fluid motion and dance choreography',
    host: 'replicate', modes: ['t2v', 'i2v'], storyboardCollage: true,
    durations: [5], defaultDuration: 5, fixedLength: true, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'replicate-seedance', model: 'bytedance/seedance-1.5-pro', usdPerSecond: 0.052, label: 'Seedance 1.5 Pro' },
  },
  {
    id: 'seedance-2.0-fal', pageId: 'seedance-2-fal', label: 'Seedance 2.0 I2V (FAL)', logo: 'bytedance', badge: '⭐ Recommended',
    goodFor: 'Image-to-video with optional end frame and synced audio',
    host: 'fal', modes: ['i2v'], end: true, storyboardCollage: true, settings: 'seedance',
    durations: seconds(4, 15), defaultDuration: 10, aspectRatios: WIDE,
    pricedAt: '720p',
    price: { rateId: 'fal-seedance-2-i2v', model: 'bytedance/seedance-2.0/image-to-video', usdPerSecond: 0.3024, label: 'FAL Seedance 2.0 I2V (720p)' },
    burst: { family: 'seedance' },
  },
  {
    id: 'seedance-2.0-omni-fal', pageId: 'seedance-2-omni-fal', label: 'Seedance 2.0 Omni (FAL)', logo: 'bytedance',
    goodFor: 'Native multi-reference video with optional audio/video refs',
    host: 'fal', modes: ['reference'], references: 9, video: 'optional', audio: 'optional', settings: 'seedance-omni',
    audioLimitsOf: 'seedance2', durations: seconds(4, 15), defaultDuration: 10, aspectRatios: WIDE,
    pricedAt: '720p',
    price: { rateId: 'fal-seedance-2-ref', model: 'bytedance/seedance-2.0/reference-to-video', usdPerSecond: 0.3024, withClip: 0.185795, label: 'FAL Seedance 2.0 Reference-to-Video (720p)' },
  },
  {
    id: 'seedance-2.5-i2v-fal', pageId: 'seedance-25-i2v-fal', label: 'Seedance 2.5 I2V (FAL)', logo: 'bytedance', badge: '⭐ Recommended',
    goodFor: 'Newest ByteDance model: 4-30s single shot, synced audio, up to 1080p',
    host: 'fal or byteplus', modes: ['i2v'], end: true, storyboardCollage: true, settings: 'seedance',
    durations: seconds(4, 30), defaultDuration: 10, aspectRatios: WIDE,
    pricedAt: '720p',
    price: { rateId: 'fal-seedance-25-i2v', model: 'bytedance/seedance-2.5/image-to-video', usdPerSecond: 0.473, label: 'FAL Seedance 2.5 I2V (720p)', others: [{ rateId: 'byteplus-seedance-25', model: 'dreamina-seedance-2-5-260628', usdPerSecond: 0.23, label: 'BytePlus Seedance 2.5 (720p; 4K ≈ $0.91/s)', provider: 'byteplus' }] },
    burst: { family: 'seedance', note: 'Reference model for Burst Frame: holds identity and set across hard cuts.' },
  },
  {
    id: 'seedance-2.5-omni-fal', pageId: 'seedance-25-ref-fal', label: 'Seedance 2.5 Omni (FAL)', logo: 'bytedance',
    goodFor: 'Up to 30 image refs plus video and audio cues, 4-30s',
    host: 'fal or byteplus', modes: ['reference'], references: 30, video: 'optional', audio: 'optional', settings: 'seedance-omni',
    audioLimitsOf: 'seedance2_5', durations: seconds(4, 30), defaultDuration: 10, aspectRatios: WIDE,
    pricedAt: '720p',
    price: { rateId: 'fal-seedance-25-ref', model: 'bytedance/seedance-2.5/reference-to-video', usdPerSecond: 0.473, withClip: 0.27648, label: 'FAL Seedance 2.5 Reference-to-Video (720p)' },
  },
  {
    id: 'minimax-h3-reference-fal', label: 'MiniMax H3 Reference (FAL)',
    goodFor: 'Hailuo 3 from up to 9 reference images (cast, location, props), no start frame needed; 768P native, up to 4K',
    only: 'filming',
    host: 'fal', modes: ['reference'], references: 9,
    promptLimit: 50000,
    durations: seconds(5, 15), defaultDuration: 5, aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    // fal's page, 2026-12-28.
    price: { rateId: 'fal-minimax-h3-ref', model: 'minimax/h3/reference-to-video', usdPerSecond: 0.06, label: 'FAL MiniMax H3 Reference-to-Video (768P; from the 6th image, $0.08 each)' },
    imagesIncluded: 5, usdPerExtraImage: 0.08,
  },
  {
    id: 'seedance-2.5-t2v-fal', pageId: 'seedance-25-t2v-fal', label: 'Seedance 2.5 T2V (FAL)', logo: 'bytedance',
    goodFor: 'Text-only shots with native audio, 4-30s',
    host: 'fal or byteplus', modes: ['t2v'], settings: 'seedance',
    durations: seconds(4, 30), defaultDuration: 10, aspectRatios: WIDE,
    pricedAt: '720p',
    price: { rateId: 'fal-seedance-25-t2v', model: 'bytedance/seedance-2.5/text-to-video', usdPerSecond: 0.473, label: 'FAL Seedance 2.5 T2V (720p)' },
  },
  {
    id: 'wan-2.2-i2v-fast', pageId: 'wan-i2v', label: 'Wan 2.2 I2V Fast', logo: 'bytedance', badge: '💰 Cheapest',
    goodFor: 'Fast image-to-video at low cost',
    host: 'replicate', modes: ['i2v'],
    // 81 to 121 frames, at 16 a second.
    durations: [5, 6, 7], defaultDuration: 5, aspectRatios: ['16:9', '9:16'],
    price: { rateId: 'replicate-wan-i2v', model: 'wan-video/wan-2.2-i2v-fast', usdPerSecond: 0.05, label: 'Wan I2V' },
  },
  {
    id: 'wan-2.7-t2v-fal', pageId: 'wan-v27-t2v-fal', label: 'WAN 2.7 T2V (FAL)', logo: 'bytedance',
    goodFor: 'Cinematic text-to-video with optional driving audio',
    host: 'fal', modes: ['t2v'], audio: 'optional',
    durations: seconds(2, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-wan-v27-t2v', model: 'fal-ai/wan/v2.7/text-to-video', usdPerSecond: 0.1, label: 'FAL WAN 2.7 T2V' },
  },
  {
    id: 'wan-2.7-i2v-fal', pageId: 'wan-v27-i2v-fal', label: 'WAN 2.7 I2V (FAL)', logo: 'bytedance', badge: '⭐ Recommended',
    goodFor: 'High-quality image-to-video with optional end frame and audio',
    host: 'fal', modes: ['i2v'], end: true, audio: 'optional',
    durations: seconds(2, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-wan-v27-i2v', model: 'fal-ai/wan/v2.7/image-to-video', usdPerSecond: 0.1, label: 'FAL WAN 2.7 I2V' },
  },
  {
    id: 'wan-3.0-t2v-fal', pageId: 'wan-30-t2v-fal', label: 'Wan 3.0 T2V (FAL)',
    goodFor: '2–30 s from text with native audio, 1080p',
    guidance: 'Wan 3.0 renders 2–30 s in one pass at up to 1080p with native audio; describe the shot beat by beat for long takes.',
    only: 'video', unlisted: true,
    host: 'fal', modes: ['t2v'], nativeAudio: true,
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-wan-30-t2v', model: 'alibaba/wan-3.0/text-to-video', usdPerSecond: 0.2, label: 'FAL Wan 3.0 T2V (1080p)' },
  },
  {
    id: 'wan-3.0-i2v-fal', pageId: 'wan-30-i2v-fal', label: 'Wan 3.0 I2V (FAL)',
    goodFor: '2–30 s from a start frame (+ end frame) with native audio, 1080p',
    guidance: 'Wan 3.0 animates your start frame (optional end frame) for 2–30 s with native audio; keep the frame clean and well composed.',
    only: 'video', unlisted: true,
    host: 'fal', modes: ['i2v'], end: true, nativeAudio: true,
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-wan-30-i2v', model: 'alibaba/wan-3.0/image-to-video', usdPerSecond: 0.2, label: 'FAL Wan 3.0 I2V (1080p)' },
  },
  {
    id: 'flux-3-t2v-fal', label: 'FLUX.3 Video T2V (FAL)',
    goodFor: '5–20 s in one continuous shot from text, with native audio',
    guidance: 'FLUX.3 renders 5–20 s with native audio in one continuous shot; describe the motion and the sound you want to hear.',
    only: 'video', unlisted: true,
    host: 'fal', modes: ['t2v'], nativeAudio: true,
    durations: [5, 6, 8, 10, 12, 15, 20], defaultDuration: 8, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-flux-3-t2v', model: 'blackforestlabs/flux-3/text-to-video', usdPerSecond: 0.29, label: 'FAL FLUX.3 Video T2V (1080p)' },
  },
  {
    id: 'flux-3-i2v-fal', label: 'FLUX.3 Video I2V (FAL)',
    goodFor: '5–20 s from your frame, with native audio',
    guidance: 'FLUX.3 starts the clip on your frame and unfolds the prompt from there, with native audio, for 5–20 s.',
    only: 'video', unlisted: true,
    host: 'fal', modes: ['i2v'], nativeAudio: true,
    durations: [5, 6, 8, 10, 12, 15, 20], defaultDuration: 8, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-flux-3-i2v', model: 'blackforestlabs/flux-3/image-to-video', usdPerSecond: 0.29, label: 'FAL FLUX.3 Video I2V (1080p)' },
  },
  {
    id: 'happy-horse-t2v-fal', label: 'Happy Horse 1.0 T2V (FAL)',
    goodFor: '1080p from text with native audio',
    guidance: 'Generates 1080p video with native audio from text; use clear shot timing when you want a controlled sequence.',
    only: 'video',
    host: 'fal', modes: ['t2v'], nativeAudio: true,
    durations: seconds(3, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-happy-horse-t2v', model: 'alibaba/happy-horse/text-to-video', usdPerSecond: 0.28, label: 'FAL Happy Horse 1.0 T2V (1080p)' },
  },
  {
    id: 'happy-horse-i2v-fal', label: 'Happy Horse 1.0 I2V (FAL)',
    goodFor: '1080p from a start frame with native audio',
    guidance: 'Uses your start frame as the first frame, so choose a clean image that already has the composition you want.',
    only: 'video',
    host: 'fal', modes: ['i2v'], nativeAudio: true,
    durations: seconds(3, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-happy-horse-i2v', model: 'alibaba/happy-horse/image-to-video', usdPerSecond: 0.28, label: 'FAL Happy Horse 1.0 I2V (1080p)' },
  },
  {
    id: 'pixverse-c1-reference-fal', pageId: 'pixverse-c1-ref-fal', label: 'PixVerse C1 Reference (FAL)',
    goodFor: 'Named subject/background reference video generation',
    host: 'fal', modes: ['reference'], references: 7, settings: 'pixverse',
    promptBytes: 2048,
    durations: seconds(1, 15), defaultDuration: 5, aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16', '3:2', '2:3'],
    price: { rateId: 'fal-pixverse-c1-ref', model: 'fal-ai/pixverse/c1/reference-to-video', usdPerSecond: 0.05, silent: 0.05, label: 'FAL PixVerse C1 Reference-to-Video (720p base)' },
  },
  {
    id: 'grok-imagine-i2v-fal', label: 'Grok Imagine I2V (FAL)', logo: 'xai',
    goodFor: 'Creative image-to-video via FAL',
    host: 'fal', modes: ['i2v'],
    promptLimit: 4096,
    usdPerTake: 0.002, // for its image
    durations: [3, 5, 6, 8, 10, 12, 15], defaultDuration: 6, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'fal-grok-i2v', model: 'xai/grok-imagine-video/image-to-video', usdPerSecond: 0.05, label: 'FAL Grok Imagine I2V' },
  },
  {
    id: 'kling-v2.6-motion-control', pageId: 'kling-motion', label: 'Kling 2.6 Motion Control', logo: 'bytedance',
    goodFor: 'Precise motion control with reference video',
    host: 'replicate', modes: ['i2v'], video: 'required',
    durations: [5], defaultDuration: 5, fixedLength: true, aspectRatios: ['16:9', '9:16', '1:1'],
    lastsAs: 'video',
    price: { rateId: 'replicate-kling-motion', model: 'kwaivgi/kling-v2.6-motion-control', usdPerSecond: 0.18, label: 'Kling Motion Control' },
  },
  {
    id: 'kling-v2.6', pageId: 'kling-26', label: 'Kling 2.6',
    goodFor: 'Cinematic clips with audio, 5 or 10 s',
    only: 'video',
    host: 'replicate', modes: ['t2v', 'i2v'],
    durations: [5, 10], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'replicate-kling-26', model: 'kwaivgi/kling-v2.6', usdPerSecond: 0.14, label: 'Kling 2.6 Pro' },
  },
  {
    id: 'kling-v2.5-turbo-pro', pageId: 'kling-25', label: 'Kling 2.5 Turbo Pro', logo: 'bytedance',
    goodFor: 'Fast turbo video generation',
    host: 'replicate', modes: ['i2v'],
    durations: [5], defaultDuration: 5, fixedLength: true, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'replicate-kling-turbo', model: 'kwaivgi/kling-v2.5-turbo-pro', usdPerSecond: 0.07, label: 'Kling 2.5 Turbo Pro' },
  },
  {
    id: 'kling-o3-pro-fal', label: 'Kling O3 Pro (FAL)', logo: 'bytedance',
    goodFor: 'High quality with optional reference video',
    host: 'fal', modes: ['i2v'], end: true, video: 'when chosen', settings: 'kling-o3',
    promptLimit: 2500,
    durations: [3, 5, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'fal-kling-o3', model: 'fal-ai/kling-video/o3/pro/image-to-video', usdPerSecond: 0.28, silent: 0.112, label: 'FAL Kling O3 Pro I2V', others: [{ rateId: 'fal-kling-o3-ref', model: 'fal-ai/kling-video/o3/pro/reference-to-video', usdPerSecond: 0.28, silent: 0.112, label: 'FAL Kling O3 Pro Reference-to-Video' }] },
  },
  {
    id: 'kling-v3-pro-i2v-fal', label: 'Kling v3 Pro I2V (FAL)', logo: 'bytedance', badge: '⭐ Recommended',
    goodFor: 'Top-tier image-to-video quality',
    host: 'fal', modes: ['i2v'], end: true, settings: 'kling-v3',
    promptLimit: 2500,
    durations: [3, 5, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'fal-kling-v3-i2v', model: 'fal-ai/kling-video/v3/pro/image-to-video', usdPerSecond: 0.336, silent: 0.112, label: 'FAL Kling v3 Pro I2V' },
  },
  {
    id: 'kling-v3-pro-t2v-fal', label: 'Kling v3 Pro T2V (FAL)', logo: 'bytedance',
    goodFor: 'Top-tier text-to-video quality',
    host: 'fal', modes: ['t2v'], settings: 'kling-v3',
    promptLimit: 2500,
    durations: [3, 5, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    price: { rateId: 'fal-kling-v3-t2v', model: 'fal-ai/kling-video/v3/pro/text-to-video', usdPerSecond: 0.336, silent: 0.112, label: 'FAL Kling v3 Pro T2V' },
  },
  {
    id: 'aurora-fal', label: 'Creatify Aurora (FAL)',
    goodFor: 'Voice-driven avatar video generation',
    host: 'fal', modes: ['i2v'], audio: 'required',
    wholeSeconds: true,
    durations: [8], defaultDuration: 8, fixedLength: true, aspectRatios: ['16:9', '9:16', '1:1'],
    lastsAs: 'audio',
    price: { rateId: 'fal-aurora', model: 'fal-ai/creatify/aurora', usdPerSecond: 0.14, label: 'FAL Creatify Aurora (720p)' },
  },
  {
    id: 'ltx-2-fast', pageId: 'ltx', label: 'LTX 2 Fast', badge: '⚡ Fast',
    goodFor: 'Ultra-fast experimental video generation',
    host: 'replicate', modes: ['t2v', 'i2v'],
    durations: [6, 8, 10, 12, 14, 16, 18, 20], defaultDuration: 6, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    price: { rateId: 'replicate-ltx', model: 'lightricks/ltx-2-fast', usdPerSecond: 0.04, label: 'LTX 2 Fast' },
  },
  {
    id: 'ltx-2.3-fast', pageId: 'ltx-23-fast', label: 'LTX 2.3 Fast', badge: '⚡ Fast',
    goodFor: 'Fast 2.3 generation with end-frame guidance',
    host: 'replicate', modes: ['t2v', 'i2v'], end: true, settings: 'ltx-2.3-fast',
    durations: [6, 8, 10, 12, 14, 16, 18, 20], defaultDuration: 6, aspectRatios: ['16:9', '9:16'],
    pricedAt: '1080p',
    price: { rateId: 'replicate-ltx-23-fast', model: 'lightricks/ltx-2.3-fast', usdPerSecond: 0.05, label: 'LTX 2.3 Fast (estimated)' },
  },
  {
    id: 'ltx-2.3-pro', pageId: 'ltx-23-pro', label: 'LTX 2.3 Pro', badge: '⭐ Recommended',
    goodFor: 'Higher quality multimodal generation with optional audio',
    host: 'replicate', modes: ['t2v', 'i2v'], end: true, audio: 'optional', settings: 'ltx-2.3-pro',
    durations: [6, 8, 10], defaultDuration: 6, aspectRatios: ['16:9', '9:16'],
    lastsAs: 'audio', pricedAt: '1080p',
    price: { rateId: 'replicate-ltx-23-pro', model: 'lightricks/ltx-2.3-pro', usdPerSecond: 0.08, label: 'LTX 2.3 Pro (estimated)' },
  },
  {
    id: 'ltx-audio-to-video', pageId: 'ltx-audio', label: 'LTX Audio-to-Video',
    goodFor: 'Drive shots from audio and optional key art',
    host: 'replicate', modes: ['t2v', 'i2v'], audio: 'required', filmingStart: 'optional',
    // As long as its audio.
    durations: [8], defaultDuration: 8, fixedLength: true, aspectRatios: ['16:9'],
    lastsAs: 'audio',
    price: { rateId: 'replicate-ltx-audio', model: 'lightricks/audio-to-video', usdPerSecond: 0.08, label: 'LTX Audio-to-Video (estimated)' },
  },
  {
    id: 'p-video', label: 'P-Video',
    goodFor: 'Flexible text/image/audio video generation with draft mode',
    host: 'replicate', modes: ['t2v', 'i2v'], audio: 'optional', filmingStart: 'none', settings: 'p-video',
    durations: [1, 2, 3, 4, 5, 6, 8, 10], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '1:1'],
    lastsAs: 'audio', pricedAt: '720p',
    price: { rateId: 'replicate-p-video', model: 'prunaai/p-video', usdPerSecond: 0.02, label: 'P-Video 720p' },
  },
  {
    id: 'kling-v3-std-fal', label: 'Kling 3.0 Standard (FAL)',
    goodFor: 'Kling 3 with start + end frame and native audio at a lower price than Pro',
    only: 'filming',
    host: 'fal', modes: ['t2v', 'i2v'], end: true,
    promptLimit: 2500,
    durations: seconds(3, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    request: {
      paths: { text: 'fal-ai/kling-video/v3/standard/text-to-video', image: 'fal-ai/kling-video/v3/standard/image-to-video' },
      higgsfield: { text: 'kling-video/v3.0/std/text-to-video', image: 'kling-video/v3.0/std/image-to-video', fields: { imageField: 'image_url', endField: 'last_image_url', durationAsString: false, audioField: { name: 'sound', kind: 'onoff' }, negativePrompt: false }, price: { usdPerSecond: 0.1071, silent: 0.0714 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, durationAsString: true, audioField: { name: 'generate_audio', kind: 'boolean' }, negativePrompt: true, extra: { cfg_scale: 0.5 },
    },
    price: { usdPerSecond: 0.1, silent: 0.084 },
    burst: { family: 'kling', promptLimit: 2500, rateId: 'burst-kling-v3-std-silent' },
  },
  {
    id: 'kling-v3-4k-fal', label: 'Kling 3.0 4K (FAL)', badge: '4K',
    goodFor: 'Kling 3 straight to 4K for hero shots',
    only: 'filming',
    host: 'fal', modes: ['t2v', 'i2v'], end: true,
    promptLimit: 2500,
    durations: seconds(3, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    request: {
      paths: { text: 'fal-ai/kling-video/v3/4k/text-to-video', image: 'fal-ai/kling-video/v3/4k/image-to-video' },
      higgsfield: { text: 'kling-video/v3.0/4k/text-to-video', image: 'kling-video/v3.0/4k/image-to-video', fields: { imageField: 'image_url', endField: 'last_image_url', durationAsString: false, audioField: { name: 'sound', kind: 'onoff' }, negativePrompt: false }, price: { usdPerSecond: 0.3151 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, durationAsString: true, audioField: { name: 'generate_audio', kind: 'boolean' }, negativePrompt: true, extra: { cfg_scale: 0.5 },
    },
    estimatedMs: 6 * 60_000,
    price: { usdPerSecond: 0.2 },
  },
  {
    // fal's id says "preview"; fields from its schema of 2026-12-18. 480p is fal's draft mode (not offered).
    id: 'kling-4.5-fal', label: 'Kling 4.5 Preview (FAL)', badge: '🆕 45 s',
    goodFor: 'Kling 4.5: up to 45 s at 1080p with native audio, start + end frame',
    guidance: 'Kling 4.5 Preview on fal.ai or Higgsfield: 3–45 s at 1080p with native audio. Prompt only for text-to-video; add a start frame (optional end frame) for image-to-video.',
    host: 'fal', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    request: {
      paths: { text: 'kling/v4.5-preview/text-to-video', image: 'kling/v4.5-preview/image-to-video' },
      higgsfield: { text: 'kling-video/v4.5-preview/text-to-video', image: 'kling-video/v4.5-preview/image-to-video', fields: { imageField: 'image_url' }, price: { usdPerSecond: 0.197 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['1080p'], defaultResolution: '1080p',
    },
    estimatedMs: 6 * 60_000,
    price: { usdPerSecond: 0.197 },
  },
  {
    id: 'minimax-h3-fal', label: 'MiniMax H3 (FAL)',
    goodFor: 'Hailuo 3: 2K/4K frontier model with start + end frame; understands [Push in]-style camera commands',
    guidance: 'MiniMax H3 (Hailuo 3) on fal.ai: 5–15 s up to 4K, start + optional end frame. Prompts up to 50,000 characters; camera commands go in square brackets, e.g. [Static shot].',
    host: 'fal', modes: ['t2v', 'i2v'], end: true,
    promptLimit: 50000,
    durations: seconds(5, 15), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1'],
    request: {
      paths: { text: 'minimax/h3/text-to-video', image: 'minimax/h3/image-to-video' },
      imageField: 'image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['768P', '2K', '4K'], defaultResolution: '2K', extra: { prompt_expansion_mode: 'disabled' },
    },
    price: { usdPerSecond: 0.08 },
    burst: { ...MINIMAX_BURST, promptLimit: 50000, rateId: 'fal-catalog-minimax-h3-fal-image-to-video' },
  },
  {
    id: 'hailuo-2.3-fal', label: 'MiniMax Hailuo 2.3 (FAL)', badge: '💸 Cheap',
    goodFor: 'Reliable 768p image-to-video with the Hailuo camera vocabulary',
    guidance: 'MiniMax Hailuo 2.3 on fal.ai: 6 or 10 s at 768p from a start frame. Prompts up to 2000 characters; camera commands go in square brackets, e.g. [Static shot].',
    host: 'fal', modes: ['t2v', 'i2v'],
    promptLimit: 2000,
    durations: [6, 10], defaultDuration: 6, aspectRatios: ['16:9'],
    request: {
      paths: { text: 'fal-ai/minimax/hailuo-2.3/standard/text-to-video', image: 'fal-ai/minimax/hailuo-2.3/standard/image-to-video' },
      higgsfield: { text: 'minimax/hailuo-2.3/standard/text-to-video', image: 'minimax/hailuo-2.3/standard/image-to-video', fields: { durationAsString: false }, price: { usdPerSecond: 0.0467, longer: { seconds: 10, usdPerSecond: 0.056 } } },
      imageField: 'image_url', noAspect: true, durationAsString: true, extra: { prompt_optimizer: false },
    },
    price: { usdPerSecond: 0.045, longer: { seconds: 10, usdPerSecond: 0.056 } },
    burst: { ...MINIMAX_BURST, aliases: ['hailuo-23-fal'], rateId: 'fal-catalog-hailuo-2.3-fal-image-to-video', note: 'Hailuo 2.3 renders 6 or 10 s: the burst runs 6 s (0.3 s per shot).' },
  },
  {
    id: 'pixverse-v6-fal', label: 'PixVerse 6 (FAL)',
    goodFor: 'Stylised and anime motion, negative prompt, optional audio',
    only: 'filming',
    host: 'fal', modes: ['t2v', 'i2v'],
    durations: [3, 4, 5, 6, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    request: {
      paths: { text: 'fal-ai/pixverse/v6/text-to-video', image: 'fal-ai/pixverse/v6/image-to-video' },
      imageField: 'image_url', aspectOnlyForText: true, resolutions: ['540p', '720p', '1080p'], defaultResolution: '1080p', audioField: { name: 'generate_audio_switch', kind: 'boolean' }, negativePrompt: true,
    },
    price: { usdPerSecond: 0.06, silent: 0.09 },
  },
  {
    id: 'ltx-2.5-pro-fal', label: 'LTX 2.5 Pro (FAL)',
    promptLimit: 5000,
    goodFor: 'High-fidelity takes with synchronized audio and an end frame; likes 4–8 detailed sentences',
    only: 'filming',
    host: 'fal', modes: ['t2v', 'i2v'], end: true,
    durations: [6, 8, 10], defaultDuration: 8, aspectRatios: ['16:9', '9:16'],
    request: {
      paths: { text: 'lightricks/ltx-2.5/text-to-video/pro', image: 'lightricks/ltx-2.5/image-to-video/pro' },
      higgsfield: { text: 'lightricks/ltx-2.5/text-to-video/pro', image: 'lightricks/ltx-2.5/image-to-video/pro', price: { usdPerSecond: 0.17 } },
      imageField: 'image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['720p', '1080p'], defaultResolution: '1080p', audioField: { name: 'generate_audio', kind: 'boolean' },
    },
    price: { usdPerSecond: 0.06 },
  },
  {
    id: 'wan-3.0-fal', label: 'Wan 3.0 (FAL)',
    goodFor: 'Up to 30 s in one take, native audio, start + end frame',
    only: 'filming',
    host: 'fal', modes: ['t2v', 'i2v'], end: true,
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    request: {
      paths: { text: 'alibaba/wan-3.0/text-to-video', image: 'alibaba/wan-3.0/image-to-video' },
      higgsfield: { text: 'alibaba/wan-3.0/text-to-video', image: 'alibaba/wan-3.0/image-to-video', fields: { imageField: 'image_url', audioField: { name: 'generate_audio', kind: 'boolean' }, extra: {} }, price: { usdPerSecond: 0.15 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['480p', '720p', '1080p'], defaultResolution: '1080p', audioField: { name: 'audio', kind: 'boolean' }, extra: { enable_prompt_expansion: false },
    },
    price: { usdPerSecond: 0.2 },
    burst: { family: 'wan', rateId: 'fal-catalog-wan-3.0-fal-image-to-video' },
  },
  {
    id: 'wan-3.0-prime-fal', label: 'Wan 3.0 Prime (FAL)', badge: '⭐ Quality',
    goodFor: 'Wan 3.0 top tier for final shots',
    only: 'filming',
    host: 'fal', modes: ['t2v', 'i2v'], end: true,
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    request: {
      paths: { text: 'alibaba/wan-3.0-prime/text-to-video', image: 'alibaba/wan-3.0-prime/image-to-video' },
      higgsfield: { text: 'alibaba/wan-3.0-prime/text-to-video', image: 'alibaba/wan-3.0-prime/image-to-video', fields: { imageField: 'image_url', audioField: { name: 'generate_audio', kind: 'boolean' }, extra: {} }, price: { usdPerSecond: 0.21 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['480p', '720p', '1080p'], defaultResolution: '1080p', audioField: { name: 'audio', kind: 'boolean' }, extra: { enable_prompt_expansion: false },
    },
    estimatedMs: 6 * 60_000,
    price: { usdPerSecond: 0.3 },
  },
  {
    id: 'happy-wan-fal', label: 'HappyWan (FAL)', badge: '🆕 45 s',
    goodFor: 'Alibaba HappyWan: up to 45 s in one take with native audio and dialogue, start and/or end frame',
    guidance: 'HappyWan renders 2–45 s in one take with native audio and dialogue. Prompt only for text-to-video; add a start frame (optional end frame) for image-to-video. Runs on fal.ai or Higgsfield (Settings → Higgsfield decides which).',
    host: 'fal', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45], defaultDuration: 5, aspectRatios: WIDE,
    request: {
      paths: { text: 'alibaba/happy-wan/text-to-video', image: 'alibaba/happy-wan/image-to-video' },
      higgsfield: { text: 'alibaba/happy-wan/text-to-video', image: 'alibaba/happy-wan/image-to-video', fields: { imageField: 'image_url', endField: 'end_image_url', audioField: { name: 'generate_audio', kind: 'boolean' } }, price: { usdPerSecond: 0.2 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['480p', '720p', '1080p'], defaultResolution: '1080p', audioField: { name: 'audio', kind: 'boolean' },
    },
    estimatedMs: 6 * 60_000,
    price: { usdPerSecond: 0.2 },
  },
  {
    id: 'happy-wan-prime-fal', label: 'HappyWan Prime (FAL)', badge: '⭐ Quality',
    goodFor: 'HappyWan top tier for final shots, up to 45 s with native audio',
    guidance: 'HappyWan renders 2–45 s in one take with native audio and dialogue. Prompt only for text-to-video; add a start frame (optional end frame) for image-to-video. Runs on fal.ai or Higgsfield (Settings → Higgsfield decides which).',
    host: 'fal', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45], defaultDuration: 5, aspectRatios: WIDE,
    request: {
      paths: { text: 'alibaba/happy-wan/prime/text-to-video', image: 'alibaba/happy-wan/prime/image-to-video' },
      higgsfield: { text: 'alibaba/happy-wan-prime/text-to-video', image: 'alibaba/happy-wan-prime/image-to-video', fields: { imageField: 'image_url', endField: 'end_image_url', audioField: { name: 'generate_audio', kind: 'boolean' } }, price: { usdPerSecond: 0.28 } },
      imageField: 'start_image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['480p', '720p', '1080p'], defaultResolution: '1080p', audioField: { name: 'audio', kind: 'boolean' },
    },
    estimatedMs: 8 * 60_000,
    price: { usdPerSecond: 0.3 },
  },
  // On Higgsfield only, with the limits of the schemas its site publishes (2027-01-01). One resolution each, the one of the price.
  {
    id: 'seedance-2.6-hf', label: 'Seedance 2.6 · 720p (Higgsfield)', badge: 'New',
    goodFor: 'Seedance 2.6: up to 30 s with sound, start + end frame',
    guidance: 'Seedance 2.6 on Higgsfield: 4–30 s at 720p with sound. Prompt only for text-to-video; add a start frame (optional end frame) for image-to-video.',
    host: 'higgsfield', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: WIDE,
    request: {
      higgsfield: { text: 'bytedance/seedance-2.6/text-to-video', image: 'bytedance/seedance-2.6/image-to-video', price: { usdPerSecond: 0.2647 } },
      imageField: 'image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['720p'], defaultResolution: '720p', audioField: { name: 'generate_audio', kind: 'boolean' },
    },
    estimatedMs: 6 * 60_000,
  },
  {
    id: 'seedance-2.6-flash-hf', label: 'Seedance 2.6 Flash · 1080p (Higgsfield)', badge: 'New',
    goodFor: 'The fast Seedance 2.6: up to 30 s at 1080p with sound, start + end frame',
    guidance: 'Seedance 2.6 Flash on Higgsfield: 4–30 s at 1080p with sound. Prompt only for text-to-video; add a start frame (optional end frame) for image-to-video.',
    host: 'higgsfield', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: WIDE,
    request: {
      higgsfield: { text: 'bytedance/seedance-2.6/flash/text-to-video', image: 'bytedance/seedance-2.6/flash/image-to-video', price: { usdPerSecond: 0.24 } },
      imageField: 'image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['1080p'], defaultResolution: '1080p', audioField: { name: 'generate_audio', kind: 'boolean' },
    },
    estimatedMs: 4 * 60_000,
  },
  {
    id: 'kling-4.0-hf', label: 'Kling 4.0 · 1080p (Higgsfield)', badge: 'New',
    goodFor: 'Kling 4.0: up to 30 s at 1080p, start + end frame',
    guidance: 'Kling 4.0 on Higgsfield: 3–30 s at 1080p. Prompt only for text-to-video; add a start frame (optional end frame) for image-to-video.',
    host: 'higgsfield', modes: ['t2v', 'i2v'], end: true,
    durations: [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '21:9'],
    request: {
      higgsfield: { text: 'kling-video/v4.0/text-to-video', image: 'kling-video/v4.0/image-to-video', price: { usdPerSecond: 0.1879 } },
      imageField: 'image_url', endField: 'end_image_url', aspectOnlyForText: true, resolutions: ['1080p'], defaultResolution: '1080p',
    },
    estimatedMs: 6 * 60_000,
  },
  {
    id: 'kling-4.0-flash-hf', label: 'Kling 4.0 Flash · 720p (Higgsfield)', badge: 'New',
    goodFor: 'The cheaper Kling 4.0: up to 20 s at 720p from text or a start frame',
    guidance: 'Kling 4.0 Flash on Higgsfield: 3–20 s at 720p. Prompt only for text-to-video, or add a start frame.',
    host: 'higgsfield', modes: ['t2v', 'i2v'],
    durations: [3, 4, 5, 6, 8, 10, 12, 15, 20], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '21:9'],
    request: {
      higgsfield: { text: 'kling-video/v4.0-flash/text-to-video', image: 'kling-video/v4.0-flash/image-to-video', price: { usdPerSecond: 0.094 } },
      imageField: 'image_url', aspectOnlyForText: true, resolutions: ['720p'], defaultResolution: '720p',
    },
    estimatedMs: 4 * 60_000,
  },
  {
    // Removed by Higgsfield (removedModels.ts): out of every picker, but a project saved with it is told so.
    id: 'higgsfield-dop-lite', label: 'Higgsfield DoP Lite',
    goodFor: 'Cinematic camera moves from a single frame (Higgsfield\'s own model)',
    only: 'filming',
    host: 'higgsfield', modes: ['i2v'],
    durations: [5], defaultDuration: 5, fixedLength: true, aspectRatios: ['16:9', '9:16', '1:1'],
    request: {
      higgsfield: { image: 'higgsfield-ai/dop/lite' },
      imageField: 'image_url', aspectOnlyForText: true,
    },
    price: { usdPerSecond: 0.1 },
  },
  {
    id: 'magi-2', label: 'MAGI-2 1080p · $0.08/s (Sand AI / WaveSpeed)',
    goodFor: 'Start frame (+ end frame) or the shot\'s motion reference (e.g. a clay or previs render); 4–30 s with audio; $0.08 per second',
    host: 'sandai or wavespeed', modes: ['t2v', 'i2v'], end: true, video: 'optional', settings: 'magi',
    durations: seconds(4, 30), defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    price: { rateId: 'magi-2-sandai', model: 'magi-2', usdPerSecond: 0.08, label: 'MAGI-2 via Sand AI (1080p, 4-30 s)', others: [{ rateId: 'magi-2-wavespeed', model: 'magi-2', usdPerSecond: 0.08, label: 'MAGI-2 Preview via WaveSpeedAI (1080p, 4-30 s)', provider: 'wavespeed' }] },
  },
  {
    id: 'machgen-minimax-h3-turbo', label: 'MiniMax H3 Turbo (MachGen)',
    goodFor: 'Fast and cheap MiniMax H3 with audio, start + end frame',
    guidance: 'MiniMax H3 Turbo on MachGen: fast and cheap (about $0.02/s), 5–15 s with native stereo audio. Prompt only for text-to-video, add a start frame (and optional end frame) for image-to-video.',
    only: 'video',
    host: 'machgen', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [5, 6, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    machgen: { model: 'MiniMax-H3-Turbo', heights: [768, 480], fps: 24 },
    price: { rateId: 'machgen-minimax-h3-turbo', model: 'MiniMax-H3-Turbo', usdPerSecond: 0.02, label: 'MachGen MiniMax H3 Turbo (480/768p; $0.01/s promo until Nov 1)' },
    burst: MINIMAX_BURST,
  },
  {
    id: 'machgen-minimax-h3', label: 'MiniMax H3 (MachGen)',
    goodFor: 'MiniMax H3 with audio, start + end frame',
    only: 'video',
    host: 'machgen', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [5, 6, 8, 10, 12, 15], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    machgen: { model: 'MiniMax-H3', heights: [768, 480, 1080, 1440], fps: 24 },
    price: { rateId: 'machgen-minimax-h3', model: 'MiniMax-H3', usdPerSecond: 0.04, label: 'MachGen MiniMax H3 (768p, 1-15 s)' },
    burst: MINIMAX_BURST,
  },
  {
    id: 'machgen-ltx-23-pro', label: 'LTX 2.3 Pro 1080p (MachGen)',
    goodFor: 'LTX 2.3 Pro at 1080p with audio, start + end frame',
    only: 'video', unlisted: true,
    host: 'machgen', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [6, 8, 10], defaultDuration: 6, aspectRatios: ['16:9'],
    machgen: { model: 'LTX-2.3-Pro', heights: [1080], fps: 24 },
    price: { rateId: 'machgen-ltx-23-pro', model: 'LTX-2.3-Pro', usdPerSecond: 0.03, label: 'MachGen LTX-2.3 Pro (1080p)' },
  },
  {
    id: 'machgen-vidu-q3-turbo', label: 'Vidu Q3 Turbo (MachGen)',
    goodFor: 'Vidu Q3 Turbo with audio, start + end frame',
    only: 'video', unlisted: true,
    host: 'machgen', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [4, 5, 6, 8, 10, 12, 16], defaultDuration: 4, aspectRatios: ['16:9', '9:16', '1:1', '4:3'],
    machgen: { model: 'Vidu-Q3-Turbo', heights: [720, 540], fps: 24 },
    price: { rateId: 'machgen-vidu-q3-turbo', model: 'Vidu-Q3-Turbo', usdPerSecond: 0.04, label: 'MachGen Vidu Q3 Turbo (720p, 6-10 s)' },
  },
  {
    id: 'machgen-wan22-a14b', label: 'Wan 2.2 A14B (MachGen)',
    goodFor: 'Wan 2.2, 5 s without sound',
    only: 'video', unlisted: true,
    host: 'machgen', modes: ['t2v', 'i2v'],
    durations: [5], defaultDuration: 5, fixedLength: true, aspectRatios: ['16:9'],
    machgen: { model: 'Wan2.2-A14B', heights: [720, 480], fps: 16 },
    price: { rateId: 'machgen-wan22-a14b', model: 'Wan2.2-A14B', usdPerSecond: 0.036, label: 'MachGen Wan 2.2 A14B (720p)' },
  },
  {
    id: 'wan-22-5b-local', label: 'Wan 2.2 5B (Local)',
    goodFor: 'Runs on your computer, at no cost',
    only: 'video', unlisted: true,
    host: 'local', modes: ['t2v', 'i2v'],
    durations: [2, 3, 4, 5], defaultDuration: 5, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  {
    id: 'ltx-23-local', label: 'LTX-2.3 with audio (Local)',
    goodFor: 'Runs on your computer with audio, at no cost',
    only: 'video', unlisted: true,
    host: 'local', modes: ['t2v', 'i2v'],
    durations: [4, 5, 6, 8, 10, 12, 15, 20], defaultDuration: 6, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  {
    id: 'ltx-25-local', label: 'LTX-2.5 with audio (Local)',
    goodFor: 'Runs on your computer with audio, at no cost',
    only: 'video', unlisted: true,
    host: 'local', modes: ['t2v', 'i2v'],
    durations: [4, 5, 6, 8, 10, 12, 15, 20], defaultDuration: 6, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
] as const satisfies readonly VideoModelSpec[];
