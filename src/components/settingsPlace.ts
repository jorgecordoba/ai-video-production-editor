import type { PriceOption } from '../utils/cheaperModels.ts';
import type { ModelHost } from '../utils/modelHosts.ts';

/** A place of Settings: the key of a provider, by its row there. */
export type SettingsPlace = { provider: string; /** The choice of who runs its models, and not the key. */ isRoute?: boolean };
/** The row with the key of a provider, which also has the choice of who runs the models of two providers. */
export const settingsPlaceOf = (host: ModelHost): SettingsPlace => ({ provider: host === 'gemini' ? 'google' : host });
/** Where an option is made ready: the key of its provider, or the row with the choice between the two that sell it. */
export const settingsPlaceOfOption = ({ id, host, access }: PriceOption): SettingsPlace => {
  if (access !== 'route') return settingsPlaceOf(host);
  const choiceOf = (row: ModelHost): SettingsPlace => ({ ...settingsPlaceOf(row), isRoute: true });
  if (host === 'gemini' || host === 'replicate') return choiceOf('gemini');
  // fal is the other side of two choices.
  return choiceOf(host === 'fal' ? (/^seed(ream|ance)/.test(id) ? 'byteplus' : 'higgsfield') : host);
};
