/**
 * Request bodies for Runway's video endpoints (POST /v1/image_to_video and /v1/text_to_video),
 * one shape per model. Pure: no fetch, no storage, so it can be unit tested.
 *
 * Field names, limits and enums follow https://docs.dev.runwayml.com/openapi.json as read on
 * 2026-12-08. Re-check the spec when Runway changes a model.
 */

export type RunwayVideoModel = 'gen4.5' | 'seedance2_5' | 'kling_4' | 'hailuo3' | 'wan3' | 'wan3_prime';
export type RunwayAspect = '16:9' | '9:16';
export type RunwayResolution = '480p' | '720p' | '768p' | '1080p' | '2k' | '4k';
/** An https URL, a data:image URI, or raw base64 with its MIME type. */
export type RunwayImageInput = string | { base64: string; mimeType: string };

type Pixels = Record<RunwayAspect, string>;

export type RunwayVideoSpec = {
  label: string;
  promptMax: number;
  /** Image-to-video accepts an empty prompt. Text-to-video always needs one. */
  promptOptionalWithImage: boolean;
  duration: { min: number; max: number };
  resolutions: RunwayResolution[];
  defaultResolution: RunwayResolution;
  endFrame: boolean;
  /** Reference images (cast, location, props). 0 = not supported. */
  maxReferences: number;
  /** Kling 4.0 counts frames and references together against maxReferences. */
  referencesIncludeFrames?: boolean;
  /** A start frame and reference images in the same request. */
  framesWithReferences: boolean;
  /** 'toggle': `audio` field; 'always': audio is generated with no switch; 'none': no audio. */
  audio: 'toggle' | 'always' | 'none';
  draft?: boolean;
  /** Resolutions that allow `hdr: true`. */
  hdrResolutions?: RunwayResolution[];
};

export const RUNWAY_VIDEO_SPECS: Record<RunwayVideoModel, RunwayVideoSpec> = {
  'gen4.5': {
    label: 'Runway Gen-4.5', promptMax: 1000, promptOptionalWithImage: false,
    duration: { min: 2, max: 10 }, resolutions: ['720p'], defaultResolution: '720p',
    endFrame: false, maxReferences: 0, framesWithReferences: false, audio: 'none',
  },
  seedance2_5: {
    label: 'Runway Seedance 2.5', promptMax: 15000, promptOptionalWithImage: true,
    duration: { min: 4, max: 30 }, resolutions: ['480p', '720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 30, framesWithReferences: false, audio: 'toggle', draft: true,
  },
  kling_4: {
    label: 'Runway Kling 4.0', promptMax: 26000, promptOptionalWithImage: true,
    duration: { min: 3, max: 30 }, resolutions: ['720p', '1080p', '4k'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, referencesIncludeFrames: true, framesWithReferences: true, audio: 'always',
    hdrResolutions: ['1080p', '4k'],
  },
  hailuo3: {
    label: 'Runway MiniMax H3', promptMax: 6000, promptOptionalWithImage: false,
    duration: { min: 5, max: 15 }, resolutions: ['768p', '2k'], defaultResolution: '768p',
    endFrame: true, maxReferences: 9, framesWithReferences: false, audio: 'always',
  },
  wan3: {
    label: 'Runway WAN 3.0', promptMax: 20000, promptOptionalWithImage: false,
    duration: { min: 2, max: 30 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, framesWithReferences: false, audio: 'toggle',
  },
  wan3_prime: {
    label: 'Runway WAN 3.0 Prime', promptMax: 20000, promptOptionalWithImage: false,
    duration: { min: 2, max: 30 }, resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    endFrame: true, maxReferences: 10, framesWithReferences: false, audio: 'toggle',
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
    return uri;
  }
  if (!/^data:image\//i.test(uri)) throw new Error(`Runway ${what} must be an HTTPS URL or an image data URI.`);
  if (uri.length > RUNWAY_DATA_URI_MAX) throw new Error(`Runway ${what} must be under about 3.9 MB (5 MB as base64).`);
  return uri;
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
  if (prompt.length > spec.promptMax) throw new Error(`${label} prompts are limited to ${spec.promptMax} characters.`);
  if (!prompt && !(hasStart && spec.promptOptionalWithImage)) throw new Error(`${label} needs a prompt.`);

  if (!Number.isInteger(input.duration) || input.duration < spec.duration.min || input.duration > spec.duration.max) {
    throw new Error(`${label} duration must be ${spec.duration.min}–${spec.duration.max} seconds.`);
  }

  const requested = input.resolution || spec.defaultResolution;
  if (!spec.resolutions.includes(requested)) throw new Error(`${label} supports ${spec.resolutions.join(', ')}, not ${requested}.`);
  // Seedance drafts render at 480p whatever size was asked for; the ratio keeps the requested size.
  const resolution: RunwayResolution = input.draft && spec.draft ? '480p' : requested;

  if (input.endImage && !hasStart) throw new Error(`${label} needs a start frame to use an end frame.`);
  if (input.endImage && !spec.endFrame) throw new Error(`${label} does not take an end frame.`);

  const references = (input.referenceImages || []).map((image, index) => ({ uri: toRunwayImageUri(image, `reference image ${index + 1}`) }));
  if (references.length > 0 && spec.maxReferences === 0) throw new Error(`${label} does not take reference images.`);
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

  const start = hasStart ? toRunwayImageUri(input.startImage!, 'start frame') : undefined;
  const end = input.endImage ? toRunwayImageUri(input.endImage, 'end frame') : undefined;
  // A single start frame goes as a plain string; with an end frame, as positioned keyframes.
  const promptImage = start ? (end ? [{ uri: start, position: 'first' }, { uri: end, position: 'last' }] : start) : undefined;
  const endpoint: RunwayVideoRequest['endpoint'] = start ? '/image_to_video' : '/text_to_video';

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
    case 'hailuo3':
      body.resolution = resolution;
      // 'adaptive' is only valid when image or video inputs are given.
      body.ratio = start || references.length > 0 ? 'adaptive' : input.aspect;
      break;
    case 'wan3':
    case 'wan3_prime':
      // Keyframe requests must use auto_*; the aspect ratio follows the first frame.
      body.ratio = start ? `auto_${resolution}` : pixelRatio(WAN_PIXELS, resolution, input.aspect);
      break;
  }

  if (spec.audio === 'toggle') body.audio = input.audio ?? true;
  if (references.length > 0) body.references = references;

  return { endpoint, body, resolution };
};

/** Key for usage records and pricing: the model, plus the resolution where it changes the rate. */
export const runwayUsageModelKey = (model: RunwayVideoModel, resolution: RunwayResolution) =>
  model === 'gen4.5' ? model : `${model}:${resolution}`;

/**
 * How a model uses images:
 * - 'start-only': a start frame only (Gen-4.5).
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
  return RUNWAY_VIDEO_SPECS[model].endFrame && (modes === 'both' || (modes === 'choose' && mode === 'keyframes'));
};

/** Are reference images used for this model in this mode? */
export const runwayUsesReferences = (model: RunwayVideoModel, mode: RunwayImageMode) => {
  const modes = runwayImageModes(model);
  return modes === 'both' || (modes === 'choose' && mode === 'references');
};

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
  if (modes === 'start-only') return { startImage: start };
  if (modes === 'both') return { startImage: start, endImage: start ? endImage : undefined, referenceImages: references };
  if (mode === 'keyframes') return { startImage: start, endImage: start ? endImage : undefined };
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
