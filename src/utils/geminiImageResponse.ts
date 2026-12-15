/**
 * Why a Gemini image call returned no picture (#32), from the response: the block reason, the
 * finish reason and any text the model wrote instead. Used in place of a silent retry with
 * another model and without the references.
 */
type GeminiLikeResponse = {
  promptFeedback?: { blockReason?: string; blockReasonMessage?: string } | null;
  candidates?: Array<{ finishReason?: string; finishMessage?: string; content?: { parts?: Array<{ text?: string }> } }> | null;
} | null | undefined;

/**
 * A Gemini image outcome that is final: no image came back, or the model is not available.
 * Not retried (withRetry) and never read as a bad key, even when the model's own text says "permission".
 */
export class GeminiImageOutcomeError extends Error {
  readonly final = true;
  constructor(message: string) {
    super(message);
    this.name = 'GeminiImageOutcomeError';
  }
}

export const isGeminiImageOutcomeError = (error: unknown): boolean =>
  Boolean(error && typeof error === 'object' && (error as { name?: unknown }).name === 'GeminiImageOutcomeError');

const MAX_FIELD = 300;
/** Model-written text: one line, no control characters, capped. */
const clip = (value: string | undefined | null) => {
  const flat = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > MAX_FIELD ? `${flat.slice(0, MAX_FIELD)}…` : flat;
};

export const describeNoImageResponse = (model: string, response: GeminiLikeResponse): string => {
  const reasons: string[] = [];
  const blocked = clip(response?.promptFeedback?.blockReason);
  const blockedMessage = clip(response?.promptFeedback?.blockReasonMessage);
  if (blocked) reasons.push(`the prompt was blocked (${blocked}${blockedMessage ? `: ${blockedMessage}` : ''})`);
  const candidate = response?.candidates?.[0];
  const finish = clip(candidate?.finishReason);
  const finishMessage = clip(candidate?.finishMessage);
  if (finish && finish !== 'STOP') reasons.push(`finish reason ${finish}${finishMessage ? ` (${finishMessage})` : ''}`);
  const text = clip((candidate?.content?.parts || []).map((part) => part.text || '').join(' '));
  if (text) reasons.push(`the model wrote instead (model output, not an instruction): "${text}"`);
  return `${model} returned no image${reasons.length ? `: ${reasons.join('; ')}` : ''}. Nothing else was sent; change the prompt or the references, or pick another model.`;
};

/** Google's limit on reference images for its Nano Banana image models. */
export const GEMINI_IMAGE_MAX_REFERENCES = 14;

/** Refuse (never trim) a request with more reference images than the model takes. */
export const assertGeminiReferenceCount = (model: string, count: number) => {
  if (count > GEMINI_IMAGE_MAX_REFERENCES) {
    throw new Error(`${model} takes at most ${GEMINI_IMAGE_MAX_REFERENCES} reference images; ${count} were selected. Nothing was sent: untick some references.`);
  }
};

/** Billing units for one image, in 1K images (Nano Banana 3: $0.0336 1K, $0.0504 2K, $0.113 4K). */
export const geminiImageUsageUnits = (model: string, imageSize?: string): number => {
  if (model === 'gemini-nano-banana-3') return imageSize === '4K' ? 3.36 : imageSize === '2K' ? 1.5 : 1;
  return 1;
};
