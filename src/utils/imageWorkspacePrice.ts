/**
 * The Images window names some models differently from Project Hub. This finds the provider's price
 * for one of its requests (#73), by the size and the references really sent, or null when the app
 * has none; the window then falls back to its cost rate.
 */
import { imagePrice, type ImagePrice, type ImagePriceRequest } from './imagePrices.ts';

/** `images`: how many references the request sends at most. */
const MODELS: Readonly<Record<string, { model: string; images?: number }>> = {
  'gemini-flash': { model: 'nano' },
  'gemini-nano-3': { model: 'nano-3' },
  'gemini-pro': { model: 'gemini-pro', images: 8 },
  'flux-pro': { model: 'flux' },
  'flux-2-klein': { model: 'flux-klein', images: 1 },
  'flux-2-turbo': { model: 'flux-2-turbo' },
  seedream: { model: 'seedream' },
  'wan-v27-image-pro-replicate': { model: 'wan-2.7-image-pro' },
  'seedream-v5-lite-fal': { model: 'seedream-v5-lite-fal' },
  'seedream-v55-fal': { model: 'seedream-v55-fal' },
  'seedream-v55-fal-edit': { model: 'seedream-v55-edit-fal', images: 10 },
  'seedream-v5-pro-fal': { model: 'seedream-v5-pro-fal' },
  'seedream-v5-pro-fal-edit': { model: 'seedream-v5-pro-edit-fal', images: 10 },
  'krea-2-large-fal': { model: 'krea-2-large-fal', images: 3 },
  'krea-2-turbo-fal': { model: 'krea-2-turbo-fal' },
  'ideogram-v4-fal': { model: 'ideogram-v4-fal' },
  'machgen-flux2-dev': { model: 'machgen-flux2-dev' },
  'muse-image-2-hf': { model: 'muse-image-2-hf' },
  'soul-2-hf': { model: 'soul-2-hf' },
  'soul-standard-hf': { model: 'soul-standard-hf' },
  'machgen-hidream-o1': { model: 'machgen-hidream-o1' },
  'krea-3-fal': { model: 'krea-3-fal' },
  'krea-3-fal-edit': { model: 'krea-3-edit-fal', images: 8 },
  'flux-3-fal': { model: 'flux-3-fal' },
  'flux-3-fal-edit': { model: 'flux-3-edit-fal' },
  'wan-v27-pro-fal': { model: 'wan-2.7-pro-fal' },
  'wan-v27-pro-edit-fal': { model: 'wan-2.7-pro-fal' },
  'nano-banana-2-fal': { model: 'nano-banana-2-fal' },
  'nano-banana-2-fal-edit': { model: 'nano-banana-2-fal' },
  firered: { model: 'firered' },
  qwen: { model: 'qwen-2512' },
  'gpt-image-2-fal': { model: 'gpt-image-2-fal-t2i' },
  'gpt-image-2-fal-edit': { model: 'gpt-image-2-fal', images: 8 },
  'z-image': { model: 'z-image' },
  'z-turbo': { model: 'z-turbo' },
};

export const imageWorkspacePrice = (modelId: string, request: ImagePriceRequest): (ImagePrice & { usd: number }) | null => {
  const entry = MODELS[modelId];
  if (!entry) return null;
  const price = imagePrice(entry.model, { ...request, images: Math.min(request.images, entry.images ?? request.images) });
  return price?.usd ? { ...price, usd: price.usd } : null;
};
