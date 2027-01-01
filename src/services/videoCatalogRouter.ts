import { MediaItem } from '../types';
import { generateVideoWithFalCatalog } from './falAiService';
import { generateVideoWithReplicateSchema } from './replicateService';
import { videoModelSpec } from './videoModels';
import { generateVideoWithHiggsfield } from './higgsfieldService';
import { resolveCatalogProvider } from './higgsfieldVideoModels';

export { resolveCatalogProvider };

export type CatalogVideoOptions = {
  image?: { base64: string; mimeType: string };
  endImage?: { base64: string; mimeType: string };
  duration?: number;
  aspectRatio?: string;
  resolution?: string;
  audio?: boolean;
  negativePrompt?: string;
};

/** A take of a model whose request is described in its entry. */
export const generateCatalogVideo = (modelId: string, prompt: string, opts?: CatalogVideoOptions): Promise<MediaItem> =>
  videoModelSpec(modelId)?.host === 'replicate' ? generateVideoWithReplicateSchema(modelId, prompt, opts)
    : resolveCatalogProvider(modelId) === 'higgsfield'
    ? generateVideoWithHiggsfield(modelId, prompt, opts)
    : generateVideoWithFalCatalog(modelId, prompt, opts);
