/** The API keys as the page sees them. In the desktop app they are in localStorage; with the local server they never are (#119). */
import { backend, type ProvidersBackend } from './client.ts';
import { KEPT_KEY, KEY_OWNERS, NOT_A_KEY, ownerOfKey, PROVIDER_KEYS, type KeyState } from './providerKeys.ts';

let kept: KeyState = {};

/** Before the app reads any: a key that the server has reads as `KEPT_KEY`, and none can be written in the browser. */
export const installKeptKeys = (prototype: Pick<Storage, 'getItem' | 'setItem'>, state: KeyState, onChange?: ProvidersBackend['onKeys']): void => {
  kept = state;
  onChange?.((changed) => { kept = changed; });
  const { getItem, setItem } = prototype;
  prototype.getItem = function read(this: Storage, name: string) {
    const owner = ownerOfKey(name);
    return owner ? (kept[owner] ? KEPT_KEY : null) : getItem.call(this, name);
  };
  prototype.setItem = function write(this: Storage, name: string, value: string) {
    if (ownerOfKey(name)) throw new Error('API keys are kept by the server, not in the browser.');
    setItem.call(this, name, value);
  };
};

const LOCAL_MODELS = 'local_models_settings_v1';
/** The Hugging Face token was inside the settings of the local models. */
export const separateHuggingFaceToken = (storage: Pick<Storage, 'getItem' | 'setItem'>): void => {
  let settings: any;
  try { settings = JSON.parse(storage.getItem(LOCAL_MODELS) ?? 'null'); } catch { return; }
  if (!settings || typeof settings !== 'object' || !('hfToken' in settings)) return;
  const { hfToken, ...others } = settings;
  if (hfToken && !storage.getItem(PROVIDER_KEYS.huggingface)) storage.setItem(PROVIDER_KEYS.huggingface, String(hfToken));
  storage.setItem(LOCAL_MODELS, JSON.stringify(others));
};

/** Keys that an earlier version left in this browser go to the server, and then out of here. One it has already wins. */
export const moveKeysToServer = async (storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, providers: Pick<ProvidersBackend, 'setKey'>, state: KeyState): Promise<KeyState> => {
  separateHuggingFaceToken(storage);
  let now = state;
  for (const owner of KEY_OWNERS) {
    const key = storage.getItem(PROVIDER_KEYS[owner])?.trim();
    if (key && !now[owner]) try { now = await providers.setKey({ provider: owner, key }); } catch (error) {
      console.warn(`[keys] the ${owner} key did not go to the server:`, (error as Error).message);
      if ((error as Error).message !== NOT_A_KEY) continue; // it may be the only copy: tried again at the next start
    }
    storage.removeItem(PROVIDER_KEYS[owner]);
  }
  return now;
};

/** Saves what changed; an empty one is removed. Throws with the reason when the server refuses one. */
export const saveKey = async (name: string, value: string, { providers }: { providers?: Pick<ProvidersBackend, 'setKey' | 'deleteKey'> } = backend()): Promise<void> => {
  const key = value.trim();
  const owner = ownerOfKey(name);
  if (!providers || !owner) { if (key) localStorage.setItem(name, key); else localStorage.removeItem(name); return; }
  if (key === KEPT_KEY || (!key && !kept[owner])) return;
  kept = key ? await providers.setKey({ provider: owner, key }) : await providers.deleteKey({ provider: owner });
  localStorage.removeItem(name); // one that could not be moved must not come back
};
