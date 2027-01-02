/** What the user said about the lines that propose a cheaper model (#285). */
const STORAGE_KEY = 'price_suggestions_off_v1';
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version += 1; listeners.forEach((listener) => listener()); };
/** When storage refuses a write, for this session. */
let unsaved: boolean | null = null;

export const showsPriceSuggestions = (): boolean => {
  if (unsaved !== null) return unsaved;
  try { return localStorage.getItem(STORAGE_KEY) !== '1'; } catch { return true; }
};
export const setShowsPriceSuggestions = (shows: boolean): void => {
  try {
    if (shows) localStorage.removeItem(STORAGE_KEY); else localStorage.setItem(STORAGE_KEY, '1');
    unsaved = null;
  } catch { unsaved = shows; }
  changed();
};

/** Dismissed until the app is closed: the page, the model in use and the one proposed. */
const dismissed = new Set<string>();
const nameOf = (page: string, current: string, proposed: string) => [page, current, proposed].join('\n');
export const dismissSuggestion = (page: string, current: string, proposed: string): void => { dismissed.add(nameOf(page, current, proposed)); changed(); };
export const isSuggestionDismissed = (page: string, current: string, proposed: string): boolean => dismissed.has(nameOf(page, current, proposed));

/** Models that the user took in place of a cheaper one, or from the list of prices: no other look is proposed in their place. */
const dearer = new Set<string>();
export const noteDearerChoice = (page: string, model: string): void => { dearer.add(`${page}\n${model}`); };
export const wasDearerChoice = (page: string, model: string): boolean => dearer.has(`${page}\n${model}`);

export const subscribeSuggestions = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const suggestionsVersion = () => version;
