/**
 * Which images a Concept render sends, per image model (#54): the previous version of the
 * reference (the "base") and the moodboard. The review
 * shows this list and the render sends it (hub/referenceRender.ts), so the two cannot differ.
 */

export type ConceptInputModel = string;

/** Models that read only the text. */
const TEXT_ONLY = new Set([
  'imagen', 'grok-image', 'grok-image-fal', 'z-image', 'z-turbo', 'flux', 'qwen-max-fal', 'gpt-image-1.5',
  'seedream-v5-lite-fal', 'gpt-image-2-fal-t2i', 'seedream-v5-pro-fal', 'seedream-v55-fal', 'ideogram-v4-fal',
  'krea-3-fal', 'flux-3-fal', 'krea-2-turbo-fal', 'machgen-hidream-o1',
]);
/** Base plus every moodboard image. */
const ALL = new Set([
  'gemini-pro', 'nano', 'nano-21', 'nano-3', 'nano-banana-2-fal', 'firered', 'seedream',
]);
/** Base plus moodboard, the first N. */
const FIRST_N: Record<string, number> = {
  'wan-2.7-pro-fal': 4, 'gpt-image-2-fal': 4, 'seedream-v5-pro-edit-fal': 10, 'seedream-v55-edit-fal': 10,
  'krea-2-large-fal': 3, 'krea-3-edit-fal': 8, 'flux-3-edit-fal': 10, 'qwen-image-21-fal': 10, 'machgen-flux2-dev': 4, 'muse-image-2-hf': 10,
  'wan-2.7-image-pro': 9, 'nano-banana-21-fal': 14,
};
/** Models that refuse to run without at least one image. */
const NEEDS_AN_IMAGE = new Set(['firered', 'gpt-image-2-fal']);
/** Gemini image models refuse more than 14 images (they do not drop the rest). */
const GEMINI_MAX = 14;
const GEMINI_MODELS = new Set(['gemini-pro', 'nano', 'nano-21', 'nano-3']);
/** One image: the base, else the first moodboard image. */
const ONE = new Set(['qwen-2512', 'flux-klein', 'flux-2-turbo']);
/** Edit models: the base is required and is the only image. */
export const BASE_REQUIRED = new Set(['qwen', 'qwen-multiangle', 'qwen-multiangle-fal']);

/** It draws nothing from words alone. */
export const needsAnImage = (model: ConceptInputModel) => NEEDS_AN_IMAGE.has(model) || BASE_REQUIRED.has(model);

export type ConceptInputOptions = {
  /** Runway image models: their reference limit. */
  runwayMax?: number | null;
  /** Models that read only the text (Higgsfield, a local model without an edit workflow). */
  textOnly?: boolean;
  /** A local model with an edit workflow: the base only. */
  isLocal?: boolean;
};

export const conceptSentInputs = (
  model: ConceptInputModel,
  base: string | undefined,
  moodboard: readonly string[],
  options: ConceptInputOptions = {},
): string[] => {
  const all = [base, ...moodboard].filter((url): url is string => Boolean(url));
  if (options.runwayMax != null) return all.slice(0, Math.max(0, options.runwayMax));
  if (options.textOnly || TEXT_ONLY.has(model)) return [];
  if (options.isLocal || BASE_REQUIRED.has(model)) return base ? [base] : [];
  if (ONE.has(model)) return all.slice(0, 1);
  if (ALL.has(model)) return all;
  if (FIRST_N[model]) return all.slice(0, FIRST_N[model]);
  // Unknown ids send nothing.
  return [];
};

/** Why the model would refuse these images, or null (shown in the review; Generate is disabled). */
export const conceptInputProblem = (model: ConceptInputModel, sent: readonly string[]): string | null => {
  if (NEEDS_AN_IMAGE.has(model) && sent.length === 0) return 'This model needs at least one image: tick one, or pick another model.';
  if (GEMINI_MODELS.has(model) && sent.length > GEMINI_MAX) return `This model takes up to ${GEMINI_MAX} images: untick ${sent.length - GEMINI_MAX}.`;
  return null;
};
