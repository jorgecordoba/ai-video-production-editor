import { MediaItem } from '../types';
import { generateVideoWithFalCatalog } from './falAiService';
import { generateVideoWithReplicateSchema } from './replicateService';
import { videoModelSpec } from './videoModels';
import { generateVideoWithHiggsfield, getVideoProviderPreference, hasHiggsfieldApiKey, higgsfieldHostsVideoModel } from './higgsfieldService';

const hasFalKey = () => { try { return Boolean(localStorage.getItem('fal_api_key')); } catch { return false; } };

export type CatalogVideoOptions = {
  image?: { base64: string; mimeType: string };
  endImage?: { base64: string; mimeType: string };
  duration?: number;
  aspectRatio?: string;
  resolution?: string;
  audio?: boolean;
  negativePrompt?: string;
};

/**
 * Same model, two hosts. Preference (Settings → Higgsfield) decides; "auto" uses fal
 * when a fal key exists, otherwise Higgsfield; a Higgsfield-only model always goes
 * to Higgsfield.
 */
export const resolveCatalogProvider = (modelId: string): 'fal' | 'higgsfield' => {
  const onFal = videoModelSpec(modelId)?.host === 'fal';
  const onHf = higgsfieldHostsVideoModel(modelId) && hasHiggsfieldApiKey();
  if (!onFal) return 'higgsfield';
  if (!onHf) return 'fal';
  const preference = getVideoProviderPreference();
  if (preference === 'higgsfield') return 'higgsfield';
  if (preference === 'fal') return 'fal';
  return hasFalKey() ? 'fal' : 'higgsfield';
};

/** A take of a model whose request is described in its entry. */
export const generateCatalogVideo = (modelId: string, prompt: string, opts?: CatalogVideoOptions): Promise<MediaItem> =>
  videoModelSpec(modelId)?.host === 'replicate' ? generateVideoWithReplicateSchema(modelId, prompt, opts)
    : resolveCatalogProvider(modelId) === 'higgsfield'
    ? generateVideoWithHiggsfield(modelId, prompt, opts)
    : generateVideoWithFalCatalog(modelId, prompt, opts);
