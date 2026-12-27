export type KeyedProvider = 'gemini' | 'replicate' | 'xai' | 'fal' | 'ltx';

const KEY_STORAGE: Record<KeyedProvider, string> = {
  gemini: 'gemini_api_key',
  replicate: 'replicate_api_key',
  xai: 'xai_api_key',
  fal: 'fal_api_key',
  ltx: 'ltx_api_key',
};

/** The user has a key for this provider. Presence only: the value never leaves this check. */
export const hasLocalProviderKey = (provider: KeyedProvider) =>
  typeof window !== 'undefined' && Boolean(window.localStorage.getItem(KEY_STORAGE[provider]));
