/** What the same image costs on each model that can make it (#285). Each page says what its models take and cost: they name some of them differently. */
import { sameModelKey, type PriceAccess, type PriceOption, type PriceOptions } from './cheaperModels.ts';
import { resolveImageModelHost, switchableImageHost, type ImageHostEnv } from './imageModelHosts.ts';
import type { ModelHost } from './modelHosts.ts';
import { isRunwayImageModel, estimateRunwayImageCost } from '../services/runwayImageRequest.ts';
import { imageSizeFor, imageSizesOf } from './storyboardImageReview.ts';

/** fal's size by name (landscape_16_9…): 1024 pixels on its long side. */
const NAMED_SIZE = new Set(['wan-2.7-pro-fal', 'seedream-v5-lite-fal', 'qwen-max-fal']);
/** The size a model would give, by its name in the dispatch. */
export const imageSizeOfModel = (model: string, size: '1K' | '2K' | '4K', aspectRatio: string): string | null => {
  if (isRunwayImageModel(model)) return estimateRunwayImageCost(model, size, aspectRatio, 0).size.toLowerCase();
  if (NAMED_SIZE.has(model)) return 'about 1k';
  if (model.startsWith('soul-')) return '1080p';
  // Ideogram's two are speeds.
  return model === 'ideogram-v4-fal' || imageSizesOf(model).length === 0 ? null : imageSizeFor(model, size).toLowerCase();
};

export type ImagePlace = {
  env: ImageHostEnv;
  /** How many of the images of this one a model would send. Null: it cannot make it. */
  sends: (id: string) => number | null;
  /** Its name in the dispatch, when the page has another one. */
  modelOf?: (id: string) => string;
  /** '1k', '2k', '4k'; null: the model decides it. */
  sizeOf: (id: string) => string | null;
  /** List price only, never a rate of the project. */
  priceOf: (id: string, host: ModelHost, images: number) => { usd: number | null; priceDate?: string; credits?: number } | null;
};

/** `entries`: the models of the page, by the names that it gives them. No current one with Auto. */
export const imagePriceOptions = (currentId: string, entries: ReadonlyArray<{ id: string; label: string }>, { env, sends, sizeOf, priceOf, modelOf = (id) => id }: ImagePlace): PriceOptions => {
  const optionOf = ({ id, label }: { id: string; label: string }, host: ModelHost, access: PriceAccess, images: number): PriceOption => {
    const price = priceOf(id, host, images);
    const modelId = modelOf(id);
    const size = sizeOf(id);
    return { id, ...(modelId === id ? {} : { modelId }), label, host, access, resolution: size, ...(size === null ? { isOwnSize: true } : {}), seconds: null, sound: null, usd: price?.usd ?? null, priceDate: price?.priceDate, credits: price?.credits };
  };
  const chosen = currentId === 'auto' ? undefined : entries.find(({ id }) => id === currentId);
  const here = resolveImageModelHost(currentId, env);
  const sent = (chosen && sends(currentId)) ?? 0;
  const current = chosen ? optionOf(chosen, here.host, here.available ? 'ready' : 'key', sent) : null;
  const others: PriceOption[] = [];
  for (const entry of entries) {
    if (entry.id === 'auto') continue;
    const images = sends(entry.id);
    if (images === null || images < sent) continue;
    const { host, available, blockedBy } = resolveImageModelHost(entry.id, env);
    if (blockedBy === 'off' || blockedBy === 'removed') continue;
    if (entry.id !== currentId) others.push(optionOf(entry, host, available ? 'ready' : blockedBy === 'route' && host !== 'studio' && host !== 'local' && env.hasKey(host) ? 'route' : 'key', images));
    // The same model at its other provider. Only for this one: the setting moves every model of the two.
    const other = sameModelKey(modelOf(entry.id)) === sameModelKey(modelOf(currentId)) ? switchableImageHost(entry.id, host) : null;
    if (other && !env.toggles?.offHosts.includes(other) && (entry.id === currentId || other !== here.host)) others.push(optionOf(entry, other, env.hasKey(other) ? 'route' : 'key', images));
  }
  return { current, others };
};
