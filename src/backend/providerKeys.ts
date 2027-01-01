/** The API keys the app can hold, for both ends of the local server (#119): there they stay in the server, and the page only knows which ones it has. */
export const PROVIDER_KEYS = {
  gemini: 'gemini_api_key', fal: 'fal_api_key', replicate: 'replicate_api_key', runway: 'runway_api_key', elevenlabs: 'elevenlabs_api_key', xai: 'xai_api_key',
  byteplus: 'byteplus_api_key', higgsfield: 'higgsfield_api_key', machgen: 'machgen_api_key', ltx: 'ltx_api_key', sandai: 'sandai_api_key', wavespeed: 'wavespeed_api_key',
  brave: 'brave_search_api_key', unsplash: 'unsplash_access_key', huggingface: 'huggingface_token',
} as const;
export type KeyOwner = keyof typeof PROVIDER_KEYS;
export const KEY_OWNERS = Object.keys(PROVIDER_KEYS) as KeyOwner[];
/** By the name the page reads it with. */
export const ownerOfKey = (name: string) => KEY_OWNERS.find((owner) => PROVIDER_KEYS[owner] === name);

/**
 * What the page reads where a key would be. The services write it in their requests like a key, each provider in its own
 * way, and the server puts the key in its place. With ":", as the keys of two parts have.
 */
export const KEPT_KEY = 'studio-server:keeps-this-key';
/** Whether the server would put a key in `text`, an address as `URL` writes it or a header. One rule for who puts it in and who refuses it. */
export const asksForKey = (text: string) => text.includes(KEPT_KEY) || text.includes(encodeURIComponent(KEPT_KEY));

/** What the server says of a text that can be none. */
export const NOT_A_KEY = 'This is not an API key: one has 8 characters or more, without spaces.';

/** Where the server gets a key, and the page learns of it. `environment`: set where the server is started, so not changed here. */
export type KeyState = Partial<Record<KeyOwner, 'stored' | 'environment'>>;
