import { backend } from '../backend/client.ts';

/**
 * The mode the app was started in (#124). Main decides what may leave the computer; the page only shows it, uses made-up
 * keys so that a run needs no real ones, and counts nothing that was not paid.
 */
export type ProviderMode = 'mock' | 'mixed' | 'live';
export type ProviderModeState = { mode: ProviderMode; ceiling: ProviderMode; chosen: ProviderMode };
/** `live`: the open routes of the mixed mode, "provider:model", as in LIVE_ROUTE_ALLOWLIST. */
type Bridge = { mode: ProviderMode; live: string[] };

/** Both as in server/services/mock/provider-mode.js. */
export const MOCK_KEY = 'mock-key';
export const MOCK_HOST = 'mock.invalid';
/** The providers that main answers itself, by the name of their key. */
const KEYS = new Map(['fal', 'runway', 'gemini', 'replicate', 'byteplus', 'xai', 'elevenlabs'].map((provider) => [`${provider}_api_key`, provider]));
const NAMES: Record<string, string> = { google: 'gemini', bytedance: 'byteplus' };

const bridge = (): Bridge => backend().providerMode || { mode: 'live', live: [] };
export const providerMode = (): ProviderMode => bridge().mode;

const modelsOf = (provider: string, live: string[]) => live.filter((route) => route.startsWith(`${provider}:`)).map((route) => route.slice(provider.length + 1));

/** Whether work for this provider is really sent, and so paid. */
export const isPaidFor = (provider: string, model: string, { mode, live }: Bridge = bridge()): boolean => {
  if (mode === 'live') return true;
  const name = NAMES[provider.toLowerCase()] ?? provider.toLowerCase();
  const models = modelsOf(name, live);
  // A name that is not the one of the address cannot be compared: it counts, as leaving out real spending is worse.
  return models.length > 0 && ((name !== 'gemini' && !model.includes('/')) || models.some((pattern) => (pattern.endsWith('*') ? model.startsWith(pattern.slice(0, -1)) : model === pattern)));
};

/** A job the app answered itself, as named in server/services/mock/mock-media.js. */
export const isMockJob = (jobId: string): boolean => /^mock-[via]-\d/.test(jobId);

/** A missing key reads as a made-up one. It is never stored, so it cannot replace a real one or stay behind. */
export const installMockKeys = (storage: Pick<Storage, 'getItem' | 'setItem'>, { mode, live }: Bridge = bridge()): void => {
  if (mode === 'live') return;
  const { getItem, setItem } = storage;
  storage.getItem = function read(this: Storage, name: string) {
    const value = getItem.call(this, name);
    const provider = KEYS.get(name);
    return provider && !value?.trim() && !modelsOf(provider, live).length ? MOCK_KEY : value;
  };
  storage.setItem = function write(this: Storage, name: string, value: string) {
    if (KEYS.has(name) && value === MOCK_KEY) return;
    setItem.call(this, name, value);
  };
};

/** The user's own key, for Settings: not the made-up one. */
export const storedKey = (name: string): string | null => {
  const value = localStorage.getItem(name);
  return value === MOCK_KEY ? null : value;
};

/** What the page says of the mode while it is on. */
export const modeLabel = (mode: ProviderMode, live: string[] = bridge().live): { text: string; title: string } | null => {
  if (mode === 'live') return null;
  if (mode === 'mock') return { text: 'Mock mode', title: 'Every provider is answered by the app itself: nothing is sent and nothing is paid. The media says MOCK.' };
  return { text: live.length ? `Mixed mode: ${[...new Set(live.map((route) => route.split(':')[0]))].join(', ')} live` : 'Mixed mode: nothing live', title: 'Only new work for the routes in LIVE_ROUTE_ALLOWLIST is sent and paid. The app itself answers the rest, with media that says MOCK.' };
};

/** Ends the error of a request that did not leave this computer. Libraries that wrap an error keep its words, not its status. */
export const NOTHING_SENT = 'Nothing was sent.';
/** Ends the error of one that may have arrived. */
export const NO_ANSWER = 'No answer came.';
