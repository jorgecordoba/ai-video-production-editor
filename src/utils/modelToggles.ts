/**
 * Settings → Models: providers and single models the user turned off, so they leave every model
 * picker (and Auto) even when their API key is present. Pure: the stored value is parsed here and
 * read live in services/modelToggles.ts; applying it is modelHosts.applyModelToggles.
 */
import { MODEL_HOST_ORDER, type ModelHost, type ModelToggles } from './modelHosts.ts';

export const NO_MODEL_TOGGLES: ModelToggles = { offHosts: [], offModels: [] };

/** Hosts the user can turn off. Studio (Auto, pseudo-options) always stays. */
export const TOGGLEABLE_HOSTS: readonly ModelHost[] = MODEL_HOST_ORDER.filter((host) => host !== 'studio');

const MAX_MODEL_ID_LENGTH = 120;
const MAX_OFF_MODELS = 2000;

/** A stored value (any JSON) as toggles: unknown hosts, non-strings and duplicates are dropped. */
export const parseModelToggles = (raw: unknown): ModelToggles => {
  if (!raw || typeof raw !== 'object') return NO_MODEL_TOGGLES;
  const value = raw as { offHosts?: unknown; offModels?: unknown };
  const offHosts = Array.isArray(value.offHosts)
    ? TOGGLEABLE_HOSTS.filter((host) => (value.offHosts as unknown[]).includes(host))
    : [];
  const offModels = Array.isArray(value.offModels)
    ? [...new Set((value.offModels as unknown[]).filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= MAX_MODEL_ID_LENGTH))].slice(0, MAX_OFF_MODELS)
    : [];
  return { offHosts, offModels };
};

export const setHostEnabled = (toggles: ModelToggles, host: ModelHost, enabled: boolean): ModelToggles => ({
  ...toggles,
  offHosts: enabled ? toggles.offHosts.filter((entry) => entry !== host) : TOGGLEABLE_HOSTS.filter((entry) => entry === host || toggles.offHosts.includes(entry)),
});

/** Turns `ids` on or off together (one model, or every model of a provider). */
export const setModelsEnabled = (toggles: ModelToggles, ids: readonly string[], enabled: boolean): ModelToggles => ({
  ...toggles,
  offModels: enabled ? toggles.offModels.filter((id) => !ids.includes(id)) : [...new Set([...toggles.offModels, ...ids])],
});

/**
 * One row in the Settings list: a model family on one provider. The pickers name the same model
 * differently ("Seedance 2.0 I2V (FAL)" as seedance-2.0-fal in Filming, seedance-2-fal in the Video
 * workspace; T2V/I2V/Edit variants), so the row holds every id of the family and its switch turns
 * them all on or off together.
 */
export type CatalogModel = { key: string; label: string; kind: 'video' | 'image'; host: ModelHost; ids: string[]; sources: string[] };

export type CatalogEntryInput = { id: string; label: string };

/** Picker entries that are not a model: Auto, "Same as the image model", "Project reference model". */
const PSEUDO_MODEL_IDS = new Set(['auto', 'same', 'project']);

/**
 * A label without what only tells variants or hosts apart: parentheses ("(FAL)", "(keeps the base
 * image)"), the host and mode words (fal, replicate, i2v, t2v, edit, image, video, text/image-to-…).
 */
export const modelFamilyKey = (label: string): string => label
  .toLowerCase()
  .replace(/\s·.*$/, ' ')
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\b(text|image|reference)[- ]to[- ]video\b/g, ' ')
  .replace(/\b(fal|replicate|runway|i2v|t2v|t2i|edit|image|video)\b/g, ' ')
  .replace(/[^a-z0-9.]+/g, ' ')
  .trim();

/**
 * Ids of one model whose picker labels differ too much for modelFamilyKey (same API model in
 * different pickers). Each group becomes one Settings row; the first id names the family.
 */
export const MODEL_ID_ALIASES: readonly (readonly string[])[] = [
  ['grok-imagine-video', 'grok-video'], // xAI grok-imagine-video: Filming "Grok Imagine (Text)", Video workspace "Grok Imagine Video"
  ['kling-v2.5-turbo-pro', 'kling-25'], // Replicate kwaivgi/kling-v2.5-turbo-pro
];

const aliasFamily = (id: string): string | null => {
  const group = MODEL_ID_ALIASES.find((ids) => ids.includes(id));
  return group ? `alias:${group[0]}` : null;
};

/**
 * The Settings list: every registered picker's models grouped by the provider that runs them now
 * (`hostOf`, which follows the real routing with the real keys, without the switches), one row per
 * model family and provider. Pseudo-options are left out, and so is anything routed to Studio.
 * Groups follow MODEL_HOST_ORDER; rows keep the first picker's order and the shortest label.
 */
export const buildModelCatalog = (
  lists: readonly { source: string; kind: 'video' | 'image'; options: readonly CatalogEntryInput[] }[],
  hostOf: (kind: 'video' | 'image', id: string, source: string) => ModelHost,
): { host: ModelHost; models: CatalogModel[] }[] => {
  const rows = new Map<string, CatalogModel>();
  for (const list of lists) {
    for (const option of list.options) {
      if (PSEUDO_MODEL_IDS.has(option.id)) continue;
      const host = hostOf(list.kind, option.id, list.source);
      if (host === 'studio') continue;
      const family = aliasFamily(option.id) || modelFamilyKey(option.label) || option.id;
      const key = `${list.kind}|${host}|${family}`;
      const row = rows.get(key);
      if (!row) {
        rows.set(key, { key, label: option.label, kind: list.kind, host, ids: [option.id], sources: [list.source] });
        continue;
      }
      if (!row.ids.includes(option.id)) row.ids.push(option.id);
      if (!row.sources.includes(list.source)) row.sources.push(list.source);
      if (option.label.length < row.label.length) row.label = option.label;
    }
  }
  const models = [...rows.values()];
  return MODEL_HOST_ORDER
    .map((host) => ({ host, models: models.filter((model) => model.host === host) }))
    .filter((group) => group.models.length > 0);
};
