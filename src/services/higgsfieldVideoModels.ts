/** Higgsfield hosts many of the fal models, with its own names for some inputs (`request.higgsfield`), and its own prices. */
import { shouldUseBytePlus } from './bytePlusChoice.ts';
import { VIDEO_MODELS, buildSchemaVideoInput, higgsfieldRate, videoModelRate, videoModelRates, videoModelSpec, type SchemaVideoOptions, type Take, type VideoModelSpec } from './videoModels.ts';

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

/** The price row of a take on one of the providers of a model. Undefined: its price there is not known, and the one of another is not its price. */
export const videoRateOn = (spec: VideoModelSpec, host: string, take: Take = {}) => {
  if (host === 'higgsfield') return higgsfieldRate(spec, take);
  if (host === 'byteplus') return VIDEO_MODELS.flatMap(videoModelRates).find(({ id }) => id === 'byteplus-seedance-25');
  return videoModelRate(spec, take);
};
/** Seedance 2.5 with a clip or sound to follow: fal films it, also when BytePlus is chosen. */
export const staysOnFal = ({ withClip, withAudio }: Take): boolean => Boolean(withClip || withAudio);
/** The same where it will really go. */
export const videoTakeRate = (spec: VideoModelSpec, take: Take = {}) => videoRateOn(spec,
  spec.request?.higgsfield && resolveCatalogProvider(spec.id) === 'higgsfield' ? 'higgsfield' : spec.host === 'fal or byteplus' && shouldUseBytePlus() && !staysOnFal(take) ? 'byteplus' : 'own', take);

export const buildHiggsfieldVideoInput = (modelId: string, prompt: string, options: SchemaVideoOptions) => {
  const spec = videoModelSpec(modelId);
  if (!spec?.request?.higgsfield) throw new Error(`Higgsfield does not host ${modelId}.`);
  return buildSchemaVideoInput(spec, prompt, options, spec.request.higgsfield.fields);
};
