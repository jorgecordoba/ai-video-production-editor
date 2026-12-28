/** Keys of services this app no longer uses (Epic 3). They stay until the user removes them in Settings: the app has no other field for them. */
const RETIRED_KEYS: Record<string, string> = {
  worldlabs_api_key: 'World Labs',
  sketchfab_token: 'Sketchfab',
  smithsonian_api_key: 'Smithsonian',
  sonauto_api_key: 'Sonauto',
  sonilo_api_key: 'Sonilo',
  docs_support_gemini_api_key: 'Help page (Gemini)',
};

type KeyStorage = Pick<Storage, 'getItem' | 'removeItem'>;

/** The services whose key is still saved. Names only, never the keys. */
export const savedRetiredKeys = (storage: KeyStorage = window.localStorage): string[] =>
  Object.keys(RETIRED_KEYS).filter((name) => storage.getItem(name)).map((name) => RETIRED_KEYS[name]);

export const removeRetiredKeys = (storage: KeyStorage = window.localStorage): void =>
  Object.keys(RETIRED_KEYS).forEach((name) => storage.removeItem(name));
