/**
 * "What will be sent" before a paid storyboard image (#33), built from the same pieces the render
 * uses. Each prompt sentence that exists because of a reference image (the previous shot, the
 * establishing wide, a context reference) names that image's URL, so unticking the image in the
 * review also drops its sentence.
 */
import { imagesTotal, imagePriceTitles, type ImagePrice } from './imagePrices.ts';
import { isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageOutputLabel, type RunwayImageModelId } from '../services/runwayImageRequest.ts';

/** A sentence of the prompt; `url` ties it to the reference image it describes. */
export type StoryboardPromptBit =
  | { text: string; url?: string }
  | { label: string; entries: Array<{ text: string; url?: string }> };

/**
 * The storyboard prompt: the lead parts (style, frame prompt, presets, camera hints) and the
 * context sentences, joined as before (". "). Sentences tied to an excluded image are left out;
 * a tag line keeps its other entries and disappears when it has none.
 */
export const composeStoryboardPrompt = (lead: Array<string | undefined | null>, bits: StoryboardPromptBit[], excludedUrls: readonly string[] = []): string => {
  const excluded = new Set(excludedUrls);
  const kept = bits.flatMap((bit): string[] => {
    if ('label' in bit) {
      const entries = bit.entries.filter((entry) => !entry.url || !excluded.has(entry.url)).map((entry) => entry.text);
      return entries.length ? [`${bit.label}: ${entries.join('; ')}.`] : [];
    }
    return bit.url && excluded.has(bit.url) ? [] : [bit.text];
  });
  return [...lead, ...kept].filter(Boolean).join('. ');
};

/** Reference images in send order, without the excluded ones and without repeats. */
export const keptReferenceUrls = (urls: readonly string[], excludedUrls: readonly string[]) => {
  const excluded = new Set(excludedUrls);
  return urls.filter((url, index) => !excluded.has(url) && urls.indexOf(url) === index);
};

/**
 * Whether to save the previous-shot choice after a generation: only when the previous shot was
 * offered in this request. Unticked in the review = false; left ticked = true.
 */
export const previousShotChoice = (previousShotUrl: string | undefined, offered: boolean, excludedUrls: readonly string[]) =>
  (offered && previousShotUrl ? !excludedUrls.includes(previousShotUrl) : undefined);

/** `price`: what one image costs without references, when the app knows it (#34, #39). */
export type StoryboardBatchLine = { shotLabel: string; modelLabel: string; price?: ImagePrice | null };

/** "Generate all": one confirmation listing every shot and the paid images it may cost. */
export const storyboardBatchSummary = (lines: StoryboardBatchLine[], extraPasses: number, geminiHelpers: boolean) => {
  const count = lines.length;
  const headline = `${count} shot${count === 1 ? '' : 's'} will get a new image, one paid image each${extraPasses > 0 ? `, plus up to ${extraPasses} extra paid image${extraPasses === 1 ? '' : 's'} per shot if one drifts` : ''}.`;
  const billed = lines.filter((line) => line.price?.source).length;
  const unknown = lines.filter((line) => !line.price).length;
  const total = imagesTotal(lines.map((line) => line.price));
  const cost = [
    total ? `From ${total} in all.` : '',
    billed > 0 ? 'Prices are the provider\'s list price per image without references; references can add to it.' : '',
    unknown > 0 ? 'The app has no price for this model here; the provider bills each image.' : '',
    geminiHelpers ? 'Gemini also checks each shot first (previous-shot continuity, Smart reference matching): small text and embedding calls on your Gemini key.' : '',
  ].filter(Boolean).join(' ');
  return {
    headline,
    cost,
    costTitle: imagePriceTitles(lines.map((line) => line.price)),
    lines: lines.map((line) => `${line.shotLabel} · ${line.modelLabel}${line.price ? ` · ${line.price.source ? 'from ' : ''}${line.price.label}` : ''}`),
  };
};

/** A shot's image generation outcome: generated, cancelled in the review, or failed with a reason. */
export type StoryboardImageOutcome = { status: 'generated' } | { status: 'cancelled' } | { status: 'failed'; error: string };

/** "Generate all" counts only images that were made. */
export const countGenerated = (outcomes: StoryboardImageOutcome[]) => ({
  generated: outcomes.filter((outcome) => outcome.status === 'generated').length,
  failed: outcomes.filter((outcome) => outcome.status === 'failed').length,
});

/** The closing instruction some edit models get after the prompt (how to use the input images). */
export type StoryboardSuffixKind = 'none' | 'seedream' | 'wan' | 'qwen' | 'fireRed' | 'qwen2512' | 'gpt';

/**
 * The text appended for a model, as the storyboard render has always built it. `inputCount` is
 * every input image (composition first, then references), `hasComposition` a sketch or pose map.
 */
export const storyboardPromptSuffix = (kind: StoryboardSuffixKind, opts: { inputCount: number; hasComposition: boolean; poseMap: boolean }): string => {
  const pose = opts.poseMap ? ' (OpenPose pose map)' : '';
  const hint = opts.hasComposition ? `Use the first input image as a strict composition reference${pose}. ` : '';
  const any = opts.inputCount > 0;
  switch (kind) {
    case 'seedream':
      return opts.hasComposition
        ? `\n\nUse the first input image as a strict composition reference${pose}. Use remaining images as style/character/environment references.`
        : any ? '\n\nUse the input images as style/character/environment references.' : '';
    case 'wan': return any ? `\n\n${hint}Use the input images as references for composition, identity, wardrobe, and environment continuity.` : '';
    case 'qwen': return any ? `\n\n${hint}Use the input images as context references.` : '';
    case 'fireRed': return any ? `\n\n${hint}Use the input images as references and preserve character identity, wardrobe, environment, and scene continuity.` : '';
    case 'qwen2512': return any ? `\n\n${hint}Use the input image as a reference.` : '';
    case 'gpt': return any ? `\n\n${hint}Use the input images as references for composition, identity, wardrobe, environment, and scene continuity.` : '';
    default: return '';
  }
};

/** Models that take the text only (their storyboard branch sends no image). */
const TEXT_ONLY = new Set([
  'qwen-max-fal', 'seedream-v5-lite-fal', 'seedream-v5-pro-fal', 'seedream-v55-fal', 'ideogram-v4-fal', 'krea-3-fal', 'flux-3-fal',
  'gpt-image-2-fal-t2i', 'grok-image', 'grok-image-fal', 'z-image', 'imagen', 'z-turbo', 'flux', 'machgen-hidream-o1', 'krea-2-turbo-fal',
  'soul-standard-hf', 'soul-2-hf', 'soul-cinema-hf',
]);

/**
 * What one storyboard render sends to a model (#33), mirroring its branch in Project Hub: which of
 * the input images (composition first, then references, in send order) and which text suffix.
 * `inputs` = [pose map?, sketch?, ...references]; `compositionCount` = how many of them lead.
 */
export const storyboardSentInputs = <T>(
  model: string,
  inputs: readonly T[],
  compositionCount: number,
  /** Draw Things: the loaded model is an edit model (it then takes the first reference). */
  options: { drawThingsEdit?: boolean } = {},
): { sent: T[]; suffix: StoryboardSuffixKind; limitNote?: string } => {
  const n = inputs.length;
  const first = (count: number) => inputs.slice(0, count);
  if (TEXT_ONLY.has(model)) return { sent: [], suffix: 'none', limitNote: 'This model takes the text only: no image is sent.' };
  switch (model) {
    case 'qwen-2512': return { sent: first(1), suffix: 'qwen2512', limitNote: n > 1 ? 'This model takes one image: the first one is sent.' : undefined };
    case 'seedream-v5-pro-edit-fal':
    case 'seedream-v55-edit-fal':
    case 'flux-3-edit-fal':
    case 'qwen-image-21-fal':
    case 'muse-image-2-hf':
      return { sent: first(10), suffix: n ? 'gpt' : 'none', limitNote: n > 10 ? 'This model takes up to 10 images: the first 10 are sent.' : undefined };
    case 'krea-3-edit-fal': return { sent: first(8), suffix: n ? 'gpt' : 'none', limitNote: n > 8 ? 'This model takes up to 8 images: the first 8 are sent.' : undefined };
    case 'krea-2-large-fal': return { sent: first(3), suffix: 'none', limitNote: n > 3 ? 'Krea 2 takes up to 3 style images: the first 3 are sent.' : undefined };
    case 'qwen-multiangle-fal': return { sent: first(4), suffix: 'qwen', limitNote: n > 4 ? 'This model takes up to 4 images: the first 4 are sent.' : undefined };
    case 'qwen-multiangle': return { sent: first(1), suffix: 'qwen', limitNote: n > 1 ? 'This model takes one image: the first one is sent.' : undefined };
    case 'qwen': return { sent: [...inputs], suffix: 'qwen' };
    case 'seedream-v55-runway':
    case 'nano-banana-21-runway':
    case 'gemini-3-pro-runway':
    case 'gemini-31-flash-runway':
    case 'gen4-image-runway':
    case 'gen4-image-turbo-runway':
    case 'gpt-image-26-sunburst-runway':
    case 'gpt-image-26-flare-runway': {
      // Runway text_to_image: composition first, then references, up to the model's limit (#34).
      const runway = RUNWAY_IMAGE_SPECS[model as RunwayImageModelId];
      const max = runway.maxReferences;
      const notes = [
        n > max ? `This model takes up to ${max} images: the first ${max} are sent.` : '',
      ].filter(Boolean);
      return { sent: first(max), suffix: n ? 'gpt' : 'none', limitNote: notes.join(' ') || undefined };
    }
    case 'nano-banana-21-fal': return { sent: first(14), suffix: 'none', limitNote: n > 14 ? 'This model takes up to 14 images: the first 14 are sent.' : undefined };
    case 'gpt-image-2-fal':
    case 'machgen-flux2-dev':
      return { sent: first(4), suffix: 'gpt', limitNote: n > 4 ? 'This model takes up to 4 images: the first 4 are sent.' : undefined };
    case 'wan-2.7-image-pro': return { sent: first(9), suffix: 'none', limitNote: n > 9 ? 'This model takes up to 9 images: the first 9 are sent.' : undefined };
    case 'wan-2.7-pro-fal': return { sent: first(4), suffix: 'wan', limitNote: n > 4 ? 'This model takes up to 4 images: the first 4 are sent.' : undefined };
    case 'firered': return { sent: [...inputs], suffix: 'fireRed' };
    case 'seedream': return { sent: [...inputs], suffix: 'seedream' };
    case 'draw-things':
      // One start image: the sketch or pose map; else the first reference, only with an edit model loaded.
      if (compositionCount > 0) return { sent: first(1), suffix: 'none', limitNote: n > 1 ? 'Draw Things takes one start image: the sketch or pose map is sent.' : undefined };
      if (options.drawThingsEdit && n > 0) return { sent: first(1), suffix: 'gpt', limitNote: n > 1 ? 'Draw Things takes one start image: the first reference is sent.' : undefined };
      return { sent: [], suffix: 'none', limitNote: n > 0 ? 'The model loaded in Draw Things is not an edit model (or Draw Things is not running): no reference is sent.' : undefined };
    case 'flux-klein':
    case 'flux-2-turbo': {
      // These read their one base image from the references list, after the leading composition image.
      const base = inputs.slice(Math.min(compositionCount, 1), Math.min(compositionCount, 1) + 1);
      return { sent: base, suffix: 'none', limitNote: n > 1 ? 'This model takes one base image.' : undefined };
    }
    default:
      // Google's Nano Banana models refuse more than 14 reference images (geminiImageResponse.ts).
      if (isGeminiStoryboardModel(model)) return { sent: first(14), suffix: 'none', limitNote: n > 14 ? 'This model takes up to 14 images: the first 14 are sent.' : undefined };
      return { sent: [...inputs], suffix: 'none' };
  }
};

type ImageSize = '1K' | '2K' | '4K';
/** Models whose request says no size, or always the same one: they have no size to choose (#283). */
const ONE_SIZE = new Set([
  'midjourney', // only its text is copied
  'imagen', 'grok-image', 'grok-image-fal', 'gpt-image-1.5', 'gpt-image-2-fal', 'gpt-image-2-fal-t2i', 'gpt-image-25-flare-fal', 'gpt-image-25-sunburst-fal', 'gpt-image-26-flare-fal', 'gpt-image-26-sunburst-fal',
  'seedream-v5-lite-fal', 'wan-2.7-pro-fal', 'krea-2-large-fal', 'krea-2-turbo-fal', 'krea-3-fal', 'krea-3-edit-fal', 'flux-3-klein-fal', 'flux-3-klein-edit-fal', 'flux', 'flux-klein', 'flux-2-turbo',
  'qwen', 'qwen-2512', 'qwen-max-fal', 'qwen-multiangle', 'qwen-multiangle-fal', 'z-image', 'z-turbo', 'z-turbo-img2img', 'firered', 'gen4-turbo', 'soul-2-hf', 'soul-standard-hf', 'soul-cinema-hf',
]);
const UP_TO_2K = new Set(['seedream-v5-pro-fal', 'seedream-v5-pro-edit-fal', 'seedream-v55-fal', 'seedream-v55-edit-fal', 'qwen-image-21-fal', 'muse-image-2-hf', 'ideogram-v4-fal']);

/** The sizes Project Hub and the Images page offer for a model (Runway has its own list). None: the model decides it. */
export const imageSizesOf = (model: string): readonly ImageSize[] => (ONE_SIZE.has(model) ? [] : model === 'seedream' ? ['2K', '4K'] : UP_TO_2K.has(model) ? ['1K', '2K'] : ['1K', '2K', '4K']);
/** The chosen size, or 2K (every model with sizes has it) when this model does not make it. */
export const imageSizeFor = (model: string, size: ImageSize): ImageSize => (imageSizesOf(model).length === 0 || imageSizesOf(model).includes(size) ? size : '2K');
/** Ideogram's two are speeds, each with its price: both make the same size. */
export const imageSizeName = (model: string, size: string) => (model === 'ideogram-v4-fal' ? (size === '1K' ? 'Turbo' : 'Quality') : size);

/** What the control of sizes is called. */
export const imageSizeControl = (model: string) => (model === 'ideogram-v4-fal' ? 'Mode' : 'Size');

/** The size the request asks for, as shown in the review (#33). */
export const storyboardOutputSize = (model: string, imageSize: string, aspectRatio = '16:9', sendsImages = false): string => {
  if (isRunwayImageModel(model)) return runwayImageOutputLabel(model, imageSize, aspectRatio);
  // Soul is always asked for 1080p (generateImageWithHiggsfield).
  if (/^soul-.*-hf$/.test(model)) return '1080p';
  if (imageSizesOf(model).length === 0) return "the model's own size";
  if (model === 'wan-2.7-image-pro' && sendsImages && imageSize === '4K') return '2K (this model makes 4K from text alone)';
  const sent = imageSizeFor(model, imageSize as ImageSize);
  if (model === 'ideogram-v4-fal') return `the model's own size, ${imageSizeName(model, sent)}`;
  return sent === imageSize ? sent : `${sent} (this model does not make ${imageSize})`;
};

/** Storyboard models that go through Gemini's generateImageWithReferences (it adds fixed labels). */
export const isGeminiStoryboardModel = (model: string): boolean => ['nano', 'gemini-pro', 'nano-21', 'nano-3'].includes(model);

/** Continuity-review candidates without the images the user unticked (by image or video URL; #33). */
export const withoutExcludedCandidates = <T extends { imageUrl?: string; videoUrl?: string }>(candidates: T[], excludedUrls?: readonly string[]): T[] => {
  if (!excludedUrls?.length) return candidates;
  const excluded = new Set(excludedUrls);
  return candidates.filter((candidate) => !(candidate.imageUrl && excluded.has(candidate.imageUrl)) && !(candidate.videoUrl && excluded.has(candidate.videoUrl)));
};
