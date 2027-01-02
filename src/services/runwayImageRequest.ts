/**
 * Runway image models on POST /v1/text_to_image (#34): one spec per model the app offers, the
 * request builder and the price in credits. Pure, so the contract test can check every option
 * against the vendored OpenAPI spec (src/services/__fixtures__/runway-openapi.json).
 *
 * Prices from https://docs.dev.runwayml.com/guides/pricing/ ("Image Generation Pricing"), read
 * on 2026-12-15. One credit is $0.01.
 * - seedream5.5: 2 credits per 1K or 1.5K image, 4 per 2K, plus 0.8 per reference image, rounded up
 *   to a whole credit per request. 4K is not listed there, so not offered.
 * - nano_banana_2.1: 4 / 6 / 12 credits at 1K / 2K / 4K.
 * - gemini_image3_pro: 20 credits at 1K or 2K, 40 at 4K.
 * - gemini_image3.1_flash: 7 / 11 / 16 credits at 1K / 2K / 4K (512 px not offered).
 * - gen4_image: 5 credits at 720p, 8 at 1080p. gen4_image_turbo: 2 credits, any resolution; it needs
 *   at least one reference image (spec: minItems 1).
 * - gpt_image_2_6_sunburst / _flare (one price table): quality high (Runway's default), by
 *   size and ratio (2027-01-01), from 4 credits (21:9 at 1K) to 19 (square at 4K); plus 1 credit per reference image.
 */
import { livePrice } from '../utils/providerPrices.ts';
import { toRunwayImageUri, type RunwayImageInput } from './runwayVideoRequest.ts';

/** The day the prices above were read. */
export const RUNWAY_IMAGE_PRICES_DATE = '2026-12-15';

/** Credits at 1K, 2K and 4K (Gen-4: 720p, 1080p; Seedream 5.5: 1K, 2K, each reference). Read again on each start (#73). */
export const RUNWAY_IMAGE_CREDITS = {
  'seedream5.5': [2, 4, 0.8],
  'nano_banana_2.1': [4, 6, 12],
  gemini_image3_pro: [20, 20, 40],
  'gemini_image3.1_flash': [7, 11, 16],
  gen4_image: [5, 8],
  gen4_image_turbo: [2],
} as const satisfies Record<string, readonly number[]>;
const creditRow = (model: keyof typeof RUNWAY_IMAGE_CREDITS): readonly number[] => livePrice(`runway:${model}`)?.values ?? RUNWAY_IMAGE_CREDITS[model];
const SIZE_INDEX = { '1K': 0, '2K': 1, '4K': 2 } as const;

export const RUNWAY_IMAGE_MODEL_IDS = [
  'seedream-v55-runway',
  'nano-banana-21-runway',
  'gemini-3-pro-runway',
  'gemini-31-flash-runway',
  'gen4-image-runway',
  'gen4-image-turbo-runway',
  'gpt-image-26-sunburst-runway',
  'gpt-image-26-flare-runway',
] as const;
export type RunwayImageModelId = typeof RUNWAY_IMAGE_MODEL_IDS[number];

/** The app's size setting. Each model offers the sizes it has prices for. */
export type RunwayImageSize = '1K' | '2K' | '4K';

export type RunwayImageSpec = {
  /** The `model` value on /v1/text_to_image. */
  apiModel: string;
  label: string;
  /** Text shown in the pickers. */
  goodFor: string;
  promptMax: number;
  promptMin?: number;
  minReferences: number;
  maxReferences: number;
  /** Ratios (from the spec's enum) per size the app offers; the one closest to the aspect is sent. */
  ratios: Partial<Record<RunwayImageSize, string[]>>;
  /** What the size is called on Runway's price list ("720p" for Gen-4 Image's 1K). */
  sizeLabel?: Partial<Record<RunwayImageSize, string>>;
  /** Credits for one image. */
  credits: (size: RunwayImageSize, references: number, ratio: string) => { credits: number };
  /** Fixed extra fields (GPT Image 2.6 quality). */
  extra?: Record<string, unknown>;
};

const ONE_K_GEMINI = ['1024:1024', '848:1264', '1264:848', '896:1200', '1200:896', '928:1152', '1152:928', '768:1376', '1376:768', '1584:672'];
const TWO_K_GEMINI = ['2048:2048', '1696:2528', '2528:1696', '1792:2400', '2400:1792', '1856:2304', '2304:1856', '1536:2752', '2752:1536', '3168:1344'];
const FOUR_K_GEMINI = ['4096:4096', '3392:5056', '5056:3392', '3584:4800', '4800:3584', '3712:4608', '4608:3712', '3072:5504', '5504:3072', '6336:2688'];
const ONE_K_GEMINI_PRO = ['1024:1024', '1344:768', '768:1344', '1184:864', '864:1184', '1536:672', '832:1248', '1248:832', '896:1152', '1152:896'];
const GEN4_720P = ['1280:720', '720:1280', '720:720', '960:720', '720:960', '1680:720'];
const GEN4_1080P = ['1920:1080', '1080:1920', '1024:1024', '1080:1080', '1360:768', '1168:880', '1440:1080', '1080:1440', '1808:768', '2112:912'];
const GPT_1K = ['1920:1920', '2048:880', '1920:1088', '1920:1280', '1920:1440', '1920:1536', '1536:1920', '1440:1920', '1280:1920', '1088:1920'];
const GPT_2K = ['2560:2560', '2912:1248', '2560:1440', '2560:1712', '2560:1920', '2560:2048', '2048:2560', '1920:2560', '1712:2560', '1440:2560'];
const GPT_4K = ['2880:2880', '3840:1648', '3840:2160', '3504:2336', '3264:2448', '3200:2560', '2560:3200', '2448:3264', '2336:3504', '2160:3840'];

const gptImage26 = (apiModel: string, label: string, goodFor: string): RunwayImageSpec => ({
  apiModel,
  label,
  goodFor,
  promptMax: 32000,
  minReferences: 0,
  maxReferences: 16,
  ratios: { '1K': GPT_1K, '2K': GPT_2K, '4K': GPT_4K },
  credits: (size, references, ratio) => {
    const [width, height] = ratio.split(':').map(Number);
    const long = Math.max(width, height) / Math.min(width, height);
    // Its table has 1:1, 5:4, 4:3, 3:2, 16:9 and 21:9; the pixel sizes are close to one of them.
    const column = [1, 5 / 4, 4 / 3, 3 / 2, 16 / 9, 21 / 9].reduce((best, shape, index, all) => (Math.abs(shape - long) < Math.abs(all[best] - long) ? index : best), 0);
    return { credits: { '1K': [11, 8, 7, 6, 5, 4], '2K': [16, 11, 10, 8, 6, 5], '4K': [19, 15, 14, 13, 11, 7] }[size][column] + references };
  },
  extra: { quality: 'high' },
});

export const RUNWAY_IMAGE_SPECS: Record<RunwayImageModelId, RunwayImageSpec> = {
  'seedream-v55-runway': {
    apiModel: 'seedream5.5',
    label: 'Seedream 5.5 (Runway)',
    goodFor: 'Seedream 5.5 on your Runway key: up to 10 references, 1K or 2K',
    promptMax: 4000,
    minReferences: 0,
    maxReferences: 10,
    ratios: {
      '1K': ['1024:1024', '1152:864', '864:1152', '1424:800', '800:1424', '1248:832', '832:1248', '1568:672'],
      '2K': ['2048:2048', '2368:1776', '1776:2368', '2816:1584', '1584:2816', '2496:1664', '1664:2496', '3136:1344'],
    },
    credits: (size, references) => {
      const row = creditRow('seedream5.5');
      return { credits: Math.ceil((size === '1K' ? row[0] : row[1]) + references * row[2] - 1e-9) };
    },
  },
  'nano-banana-21-runway': {
    apiModel: 'nano_banana_2.1',
    label: 'Nano Banana 2.1 (Runway)',
    goodFor: 'Nano Banana 2.1 on your Runway key: up to 14 references, up to 4K',
    promptMax: 45000,
    minReferences: 0,
    maxReferences: 14,
    ratios: { '1K': ONE_K_GEMINI, '2K': TWO_K_GEMINI, '4K': FOUR_K_GEMINI },
    credits: (size) => ({ credits: creditRow('nano_banana_2.1')[SIZE_INDEX[size]] }),
  },
  'gemini-3-pro-runway': {
    apiModel: 'gemini_image3_pro',
    label: 'Nano Banana Pro (Runway)',
    promptMin: 3,
    goodFor: 'Gemini 3 Pro Image on your Runway key: up to 9 references, up to 4K',
    promptMax: 45000,
    minReferences: 0,
    // 14 in the schema, but "up to nine … `subject: \"object\"`" (the default; no subject is sent).
    maxReferences: 9,
    ratios: { '1K': ONE_K_GEMINI_PRO, '2K': TWO_K_GEMINI, '4K': FOUR_K_GEMINI },
    credits: (size) => ({ credits: creditRow('gemini_image3_pro')[SIZE_INDEX[size]] }),
  },
  'gemini-31-flash-runway': {
    apiModel: 'gemini_image3.1_flash',
    label: 'Gemini 3.1 Flash Image (Runway)',
    goodFor: 'Nano Banana 2 (Gemini 3.1 Flash Image) on your Runway key: up to 9 references, up to 4K',
    promptMax: 45000,
    minReferences: 0,
    // 14 in the schema, but "up to nine … `subject: \"object\"`" (the default; no subject is sent).
    maxReferences: 9,
    ratios: {
      '1K': ['1024:1024', '832:1248', '1248:832', '864:1184', '1184:864', '896:1152', '1152:896', '768:1344', '1344:768', '1536:672'],
      '2K': TWO_K_GEMINI,
      '4K': FOUR_K_GEMINI,
    },
    credits: (size) => ({ credits: creditRow('gemini_image3.1_flash')[SIZE_INDEX[size]] }),
  },
  'gen4-image-runway': {
    apiModel: 'gen4_image',
    label: 'Gen-4 Image (Runway)',
    goodFor: "Runway's own image model: up to 3 references, 720p or 1080p; text up to 1000 characters",
    promptMax: 1000,
    minReferences: 0,
    maxReferences: 3,
    ratios: { '1K': GEN4_720P, '2K': GEN4_1080P },
    sizeLabel: { '1K': '720p', '2K': '1080p' },
    credits: (size) => ({ credits: creditRow('gen4_image')[size === '1K' ? 0 : 1] }),
  },
  'gen4-image-turbo-runway': {
    apiModel: 'gen4_image_turbo',
    label: 'Gen-4 Image Turbo (Runway)',
    goodFor: 'Fast Gen-4 Image: needs 1 to 3 references; text up to 1000 characters',
    promptMax: 1000,
    minReferences: 1,
    maxReferences: 3,
    ratios: { '1K': GEN4_720P, '2K': GEN4_1080P },
    sizeLabel: { '1K': '720p', '2K': '1080p' },
    credits: () => ({ credits: creditRow('gen4_image_turbo')[0] }),
  },
  'gpt-image-26-sunburst-runway': gptImage26('gpt_image_2_6_sunburst', 'GPT Image 2.6 Sunburst (Runway)', 'GPT Image 2.6 on your Runway key, quality high: up to 16 references, up to 4K'),
  'gpt-image-26-flare-runway': gptImage26('gpt_image_2_6_flare', 'GPT Image 2.6 Flare (Runway)', 'GPT Image 2.6 on your Runway key, quality high: up to 16 references, up to 4K'),
};

/** The day this model's price was read. */
export const runwayImagePriceDate = (model: RunwayImageModelId) => livePrice(`runway:${RUNWAY_IMAGE_SPECS[model].apiModel}`)?.date ?? RUNWAY_IMAGE_PRICES_DATE;

export const isRunwayImageModel = (model: string | null | undefined): model is RunwayImageModelId =>
  Boolean(model) && (RUNWAY_IMAGE_MODEL_IDS as readonly string[]).includes(model!);

/** The sizes a model has prices for, in order. */
export const runwayImageSizes = (model: RunwayImageModelId): RunwayImageSize[] =>
  (['1K', '2K', '4K'] as const).filter((size) => Boolean(RUNWAY_IMAGE_SPECS[model].ratios[size]));

/** The size sent for the app's setting: the setting, or the largest the model has below it. */
export const runwayImageSizeFor = (model: RunwayImageModelId, requested: string): RunwayImageSize => {
  const sizes = runwayImageSizes(model);
  const wanted = (['1K', '2K', '4K'] as const).indexOf((requested === '2K' || requested === '4K' ? requested : '1K') as RunwayImageSize);
  return [...sizes].reverse().find((size) => ['1K', '2K', '4K'].indexOf(size) <= wanted) || sizes[0];
};

const parseAspect = (aspect: string): number => {
  const match = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/i.exec(aspect || '');
  if (!match) return 16 / 9;
  const value = Number(match[1]) / Number(match[2]);
  return Number.isFinite(value) && value > 0 ? value : 16 / 9;
};

/** The ratio of `size` whose shape is closest to the aspect ("16:9", "2.39:1"). */
export const runwayImageRatio = (model: RunwayImageModelId, size: RunwayImageSize, aspect: string): string => {
  const ratios = RUNWAY_IMAGE_SPECS[model].ratios[size];
  if (!ratios?.length) throw new Error(`${RUNWAY_IMAGE_SPECS[model].label} has no ${size} size.`);
  const target = Math.log(parseAspect(aspect));
  let best = ratios[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const ratio of ratios) {
    const distance = Math.abs(Math.log(parseAspect(ratio)) - target);
    if (distance < bestDistance - 1e-9) {
      best = ratio;
      bestDistance = distance;
    }
  }
  return best;
};

export type RunwayImageRequestInput = {
  model: RunwayImageModelId;
  prompt: string;
  aspectRatio: string;
  /** The app's size setting ("1K" / "2K" / "4K"); see runwayImageSizeFor. */
  size: string;
  references?: RunwayImageInput[];
};

/** Problems that stop the request before anything is sent (shown in the review too). */
export const runwayImageRequestProblem = (input: Pick<RunwayImageRequestInput, 'model' | 'prompt'> & { referenceCount: number }): string | null => {
  const spec = RUNWAY_IMAGE_SPECS[input.model];
  const text = input.prompt.trim();
  if (!text) return `${spec.label} needs a prompt.`;
  if (spec.promptMin && text.length < spec.promptMin) return `${spec.label} needs at least ${spec.promptMin} characters of text.`;
  if (text.length > spec.promptMax) return `${spec.label} takes up to ${spec.promptMax} characters; this text has ${text.length}. Shorten it.`;
  if (input.referenceCount < spec.minReferences) return `${spec.label} needs at least ${spec.minReferences} reference image${spec.minReferences === 1 ? '' : 's'}.`;
  return null;
};

/** The body for POST /v1/text_to_image. Extra references (over the model's limit) are not sent. */
export const buildRunwayImageRequest = (input: RunwayImageRequestInput) => {
  const spec = RUNWAY_IMAGE_SPECS[input.model];
  const references = (input.references || []).slice(0, spec.maxReferences);
  const problem = runwayImageRequestProblem({ model: input.model, prompt: input.prompt, referenceCount: references.length });
  if (problem) throw new Error(`${problem} Nothing was sent.`);
  const size = runwayImageSizeFor(input.model, input.size);
  const ratio = runwayImageRatio(input.model, size, input.aspectRatio);
  const body: Record<string, unknown> = {
    model: spec.apiModel,
    promptText: input.prompt.trim(),
    ratio,
    ...(spec.extra || {}),
  };
  if (references.length > 0) {
    body.referenceImages = references.map((image, index) => ({ uri: toRunwayImageUri(image, `reference image ${index + 1}`) }));
  }
  return { endpoint: '/text_to_image' as const, body, size, ratio, referenceCount: references.length };
};

/** One image's price in credits and dollars, e.g. "8 Runway credits (≈ $0.08)". */
export const estimateRunwayImageCost = (model: RunwayImageModelId, requestedSize: string, aspectRatio: string, references: number) => {
  const spec = RUNWAY_IMAGE_SPECS[model];
  const size = runwayImageSizeFor(model, requestedSize);
  const ratio = runwayImageRatio(model, size, aspectRatio);
  const sent = Math.min(Math.max(0, references), spec.maxReferences);
  const { credits } = spec.credits(size, sent, ratio);
  const usd = credits * 0.01;
  return {
    credits,
    usd,
    size,
    ratio,
    label: `${credits} Runway credit${credits === 1 ? '' : 's'} (≈ $${usd.toFixed(2)})`,
  };
};

/** "2K, ratio 2816:1584" (Gen-4: "1080p, ratio 1920:1080"), for the review's output line. */
export const runwayImageOutputLabel = (model: RunwayImageModelId, requestedSize: string, aspectRatio: string) => {
  const size = runwayImageSizeFor(model, requestedSize);
  const ratio = runwayImageRatio(model, size, aspectRatio);
  const name = RUNWAY_IMAGE_SPECS[model].sizeLabel?.[size] || size;
  return `${name}${size !== requestedSize ? ` (${requestedSize} is not offered by this model)` : ''}, ratio ${ratio}`;
};
