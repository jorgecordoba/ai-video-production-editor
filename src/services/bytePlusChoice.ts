/** Who runs Seedream and Seedance, which fal and BytePlus both have: as chosen in Settings. Apart from the service, for the prices. */
export const BYTEPLUS_API_KEY_STORAGE_KEY = 'byteplus_api_key';
export const BYTEDANCE_PROVIDER_PREFERENCE_KEY = 'bytedance_provider_preference_v1';

export type ByteDanceProviderPreference = 'auto' | 'fal' | 'byteplus';

export const getBytePlusApiKey = (): string | null => {
  try { return localStorage.getItem(BYTEPLUS_API_KEY_STORAGE_KEY); } catch { return null; }
};
export const hasBytePlusApiKey = () => Boolean((getBytePlusApiKey() || '').trim());

export const getByteDanceProviderPreference = (): ByteDanceProviderPreference => {
  try {
    const raw = localStorage.getItem(BYTEDANCE_PROVIDER_PREFERENCE_KEY);
    return raw === 'fal' || raw === 'byteplus' ? raw : 'auto';
  } catch { return 'auto'; }
};
export const setByteDanceProviderPreference = (value: ByteDanceProviderPreference) => {
  try { localStorage.setItem(BYTEDANCE_PROVIDER_PREFERENCE_KEY, value); } catch { /* ignore */ }
};

const hasFalKey = () => { try { return Boolean(localStorage.getItem('fal_api_key')); } catch { return false; } };

/**
 * Seedream and Seedance exist on fal and on BytePlus. "auto" keeps fal when a fal key
 * is set and falls back to BytePlus otherwise.
 */
export const shouldUseBytePlus = (): boolean => {
  if (!hasBytePlusApiKey()) return false;
  const preference = getByteDanceProviderPreference();
  if (preference === 'byteplus') return true;
  if (preference === 'fal') return false;
  return !hasFalKey();
};
