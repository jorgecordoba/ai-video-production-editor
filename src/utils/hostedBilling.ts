/**
 * Providers the app only ever calls with the user's own key, also in the hosted web build (the
 * Runway proxy forwards the user's key; MachGen is called from the browser with the user's MGA_ key;
 * the platform pays nothing). Their usage stays in the
 * project's ledger but is never charged to the hosted balance (review 4, #13).
 * Keep in sync with OWN_KEY_ONLY_PROVIDERS in api/usage/record.js.
 */
export const OWN_KEY_ONLY_PROVIDERS: readonly string[] = ['runway', 'machgen'];

export const usesOwnKeyOnly = (provider: string | undefined | null) => Boolean(provider && OWN_KEY_ONLY_PROVIDERS.includes(provider));
