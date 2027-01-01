/** Higgsfield hosts many of the fal models, with its own names for some inputs (`request.higgsfield`), and its own prices. */
import { buildSchemaVideoInput, higgsfieldRate, videoModelRate, videoModelSpec, type SchemaVideoOptions, type VideoModelSpec } from './videoModels.ts';

export const HIGGSFIELD_API_KEY_STORAGE_KEY = 'higgsfield_api_key';
const VIDEO_PROVIDER_PREFERENCE_KEY = 'video_provider_preference_v1';
export type VideoProviderPreference = 'auto' | 'fal' | 'higgsfield';

const stored = (name: string): string | null => { try { return localStorage.getItem(name); } catch { return null; } };
export const getHiggsfieldApiKey = (): string | null => stored(HIGGSFIELD_API_KEY_STORAGE_KEY);
export const hasHiggsfieldApiKey = () => Boolean((getHiggsfieldApiKey() || '').includes(':'));
export const getVideoProviderPreference = (): VideoProviderPreference => {
  const raw = stored(VIDEO_PROVIDER_PREFERENCE_KEY);
  return raw === 'fal' || raw === 'higgsfield' ? raw : 'auto';
};
export const setVideoProviderPreference = (value: VideoProviderPreference) => {
  try { localStorage.setItem(VIDEO_PROVIDER_PREFERENCE_KEY, value); } catch { /* ignore */ }
};

export const higgsfieldHostsVideoModel = (id: string | null | undefined) => Boolean(videoModelSpec(id)?.request?.higgsfield);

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
  if (preference !== 'auto') return preference;
  return stored('fal_api_key') ? 'fal' : 'higgsfield';
};

/** The price row of a take where it will really go. Undefined: that provider's price is not known. */
export const videoTakeRate = (spec: VideoModelSpec, take: { seconds?: number; silent?: boolean } = {}) =>
  (spec.request?.higgsfield && resolveCatalogProvider(spec.id) === 'higgsfield' ? higgsfieldRate(spec, take) : videoModelRate(spec));

export const buildHiggsfieldVideoInput = (modelId: string, prompt: string, options: SchemaVideoOptions) => {
  const spec = videoModelSpec(modelId);
  if (!spec?.request?.higgsfield) throw new Error(`Higgsfield does not host ${modelId}.`);
  return buildSchemaVideoInput(spec, prompt, options, spec.request.higgsfield.fields);
};
