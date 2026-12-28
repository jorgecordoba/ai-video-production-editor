/**
 * Live storage for Settings → Models (utils/modelToggles.ts parses it): which providers and models
 * the user turned off. Read on every picker render through liveModelEnv, like the API keys.
 */
import { backend } from '../backend/client.ts';
import { MODEL_HOST_LABELS, type ModelHost, type ModelToggles } from '../utils/modelHosts.ts';
import { stillOffered } from '../utils/removedModels.ts';
import { NO_MODEL_TOGGLES, parseModelToggles, type CatalogEntryInput } from '../utils/modelToggles.ts';

export const MODEL_TOGGLES_STORAGE_KEY = 'model_toggles_v1';
/** Fired on window after a change, so open pickers can re-render. */
export const MODEL_TOGGLES_EVENT = 'model-toggles-changed';

/** Larger stored values are ignored unread (a tampered entry must not freeze every picker render). */
const MAX_STORED_LENGTH = 256_000;

/** When storage refuses a write, the switches still apply for this session from here. */
let unsavedToggles: ModelToggles | null = null;

export const loadModelToggles = (): ModelToggles => {
    if (unsavedToggles) return unsavedToggles;
    try {
        const raw = localStorage.getItem(MODEL_TOGGLES_STORAGE_KEY);
        if (!raw || raw.length > MAX_STORED_LENGTH) return NO_MODEL_TOGGLES;
        return parseModelToggles(JSON.parse(raw));
    } catch {
        return NO_MODEL_TOGGLES; // blocked storage or a corrupt value: nothing is turned off
    }
};

/** Stores the switches. `persisted` is false when storage refused: they then last for this session only. */
export const saveModelToggles = (toggles: ModelToggles): { toggles: ModelToggles; persisted: boolean } => {
    const clean = parseModelToggles(toggles);
    let persisted = true;
    try {
        if (clean.offHosts.length === 0 && clean.offModels.length === 0) localStorage.removeItem(MODEL_TOGGLES_STORAGE_KEY);
        else localStorage.setItem(MODEL_TOGGLES_STORAGE_KEY, JSON.stringify(clean));
        unsavedToggles = null;
    } catch {
        persisted = false;
        unsavedToggles = clean;
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(MODEL_TOGGLES_EVENT));
    return { toggles: clean, persisted };
};

type RegisteredList = { source: string; kind: 'video' | 'image'; options: readonly CatalogEntryInput[] };

const registered = new Map<string, RegisteredList>();

/**
 * Each model picker's option list, registered where the list is defined (module scope), so
 * Settings → Models can list every model without importing the workspaces. Same source and kind
 * again replaces the earlier list.
 */
export const registerModelList = (source: string, kind: 'video' | 'image', options: readonly CatalogEntryInput[]) => {
    registered.set(`${kind}:${source}`, { source, kind, options: stillOffered(options) });
};

export const registeredModelLists = (): RegisteredList[] => [...registered.values()];

/**
 * Called by each provider service right before it submits new paid work: a provider turned off in
 * Settings → Models gets no request at all, whichever screen, agent or MCP tool asked. Polling or
 * collecting work that was already submitted (and paid) is never blocked.
 */
export const assertProviderOn = (host: ModelHost): void => {
    // The page may only talk to its server, and the server does not send this work yet (#119).
    if (backend().consent) throw new Error(`${MODEL_HOST_LABELS[host]} does not work in the browser version yet: use the desktop app for this. Nothing was sent.`);
    if (loadModelToggles().offHosts.includes(host)) {
        throw new Error(`${MODEL_HOST_LABELS[host]} is turned off in Settings → Models. Nothing was sent.`);
    }
};
