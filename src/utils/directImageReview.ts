/**
 * "What will be sent" before the paid images of Project Hub's character and reference tools (#38):
 * outfits, garments, ages, sheets and angles. Pure builders for the same review window as
 * Storyboard (#33) and Concept (#54): one image opens the full review, several open one list
 * with the total.
 */
import { modelTable } from './modelTable.ts';
import type { FilmingBatchSummary, FilmingReviewImage, FilmingReviewRequest } from './filmingReview.ts';
import { imagesTotal, imagePriceTitle, imagePriceTitles, type ImagePrice } from './imagePrices.ts';
import { isGeminiStoryboardModel, storyboardOutputSize } from './storyboardImageReview.ts';

/** Images each edit model takes in Project Hub's renderWithEditModel and editAngleImages; others take all. */
const EDIT_LIMITS: Record<string, number> = modelTable({
  'qwen-multiangle': 1,
  'nano-banana-21-fal': 14,
  'qwen-image-21-fal': 10,
  'machgen-flux2-dev': 4,
  'seedream-v55-edit-fal': 10,
  'seedream-v5-pro-edit-fal': 10,
  'gpt-image-2-fal': 8,
  'gpt-image-26-flare-fal': 16,
  'gpt-image-26-sunburst-fal': 16,
  'gpt-image-25-flare-fal': 16,
  'gpt-image-25-sunburst-fal': 16,
  'flux-3-edit-fal': 10,
  'krea-3-edit-fal': 8,
  'wan-2.7-image-pro': 9,
  'wan-2.7-pro-fal': 4,
  'draw-things': 1,
});

/** The images an edit model really receives, in send order. `localMax`: what a local workflow has inputs for. */
export const editSentInputs = <T = string>(model: string, images: readonly T[], localMax?: number): T[] =>
  images.slice(0, localMax ?? EDIT_LIMITS[model] ?? images.length);

/** A name from the project or the AI as one short line: no control or text-direction characters. */
export const cleanReviewText = (text: string | undefined, max = 80): string => {
  const flat = String(text || '').slice(0, 1000).replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export type DirectImageReview = {
  /** "Character · Marta · Raincoat". */
  subject: string;
  /** The model asked for ("auto" or an id) and the one that runs. */
  requestedModel: string;
  model: string;
  modelLabel: string;
  aspectRatio: string;
  imageSize: string;
  images: FilmingReviewImage[];
  /** The image URLs the model receives with these unticked. */
  sentFor: (excluded: readonly string[]) => string[];
  /** The text the model reads with these unticked. */
  textFor: (excluded: readonly string[]) => string;
  priceFor: (sentCount: number) => ImagePrice | null;
  problemFor?: (excluded: readonly string[], text: string) => string | null;
  notes?: string[];
  /** What an edit in the window does not change ("The outfit's own prompt"). */
  ownText: string;
  /** Why the text cannot be edited; shown read-only. */
  lockedText?: string;
  warning?: string;
  focusCancel?: boolean;
};

/** Models whose request has no size and no aspect ratio. */
const NO_SIZE = new Set(['qwen-multiangle', 'qwen-multiangle-fal']);

export const directImageRequest = (input: DirectImageReview): FilmingReviewRequest => {
  const outputFor = (excluded: readonly string[]) => (NO_SIZE.has(input.model)
    ? "the model's default size (no size is sent) · 1 image"
    : `${input.aspectRatio} · ${storyboardOutputSize(input.model, input.imageSize, input.sentFor(excluded).length > 0, input.aspectRatio)} · 1 image`);
  const priceFor = (excluded: readonly string[]) => input.priceFor(input.sentFor(excluded).length);
  const sentAtFirst = input.sentFor([]);
  return {
    variant: 'image',
    subject: cleanReviewText(input.subject, 140),
    shotLabel: '',
    output: outputFor([]),
    outputFor,
    requestedModel: input.requestedModel,
    model: input.model,
    modelLabel: input.modelLabel,
    durationSeconds: 0,
    prompt: input.textFor([]),
    promptFor: input.textFor,
    sentFor: input.sentFor,
    images: input.images,
    motionReferences: [],
    boundElements: [],
    extraPasses: 0,
    costPerTake: priceFor([])?.label ?? null,
    costFor: (excluded) => priceFor(excluded)?.label ?? null,
    costTitle: imagePriceTitle(priceFor([])),
    problemFor: input.problemFor,
    lockedText: input.lockedText,
    focusCancel: input.focusCancel,
    warningFor: input.warning ? () => input.warning! : undefined,
    editNote: `Edit it to send your text for this image. ${input.ownText} is not changed.`,
    editedNote: `Your edited text is sent as written, for this image only. ${input.ownText} is not changed.`,
    notes: [
      ...(input.notes || []),
      isGeminiStoryboardModel(input.model) && sentAtFirst.length > 0
        ? 'When images are sent, Gemini also reads a fixed label before them: "Use the following images as Style/Character/Environment/Product References:".' : '',
    ].filter(Boolean),
  };
};

export type DirectImageLine = { label: string; price: ImagePrice | null; /** The text this image sends. */ text: string };

/** Several images from one click: one confirmation with every image and the total. */
export const directImageBatchSummary = (input: {
  /** "outfit image", "angle"…, singular. */
  what: string;
  modelLabel: string;
  lines: DirectImageLine[];
  note: string;
  warnings?: string[];
}): FilmingBatchSummary => {
  const { lines } = input;
  const count = lines.length;
  const prices = lines.map((line) => line.price);
  const total = imagesTotal(prices);
  const labels = [...new Set(prices.map((price) => price?.label))];
  const cost = prices.some((price) => !price)
    ? 'The app has no price for this model here; the provider bills each image.'
    : labels.length === 1
      ? `Cost per image: ${labels[0]}${total && count > 1 ? `; ${total} in all` : ''}.`
      : `${total ? `${total} in all. ` : ''}The price depends on the images each one sends.`;
  return {
    headline: `${count} ${input.what}${count === 1 ? '' : 's'} will be generated with ${input.modelLabel}, ${prices.every((price) => price?.usd === 0) ? 'free on your computer' : 'one paid image each'}.`,
    cost,
    costTitle: imagePriceTitles(prices),
    // The price goes first: a name that looks like a price cannot pass for it.
    lines: lines.map((line) => `[${line.price?.label ?? 'no price'}] ${cleanReviewText(line.label, 140)}`),
    texts: lines.map((line) => line.text),
    // Often opens after the AI planned the list.
    focusCancel: true,
    note: input.note,
    warnings: input.warnings,
  };
};
