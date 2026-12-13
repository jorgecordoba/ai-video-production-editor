/**
 * Model pickers grouped by the provider that really runs each model, with providers that cannot
 * run (no API key, or a setting that routes the model somewhere it cannot run) left out.
 *
 * Shared by every model picker; each list has its own resolver (videoModelHosts.ts,
 * imageModelHosts.ts) that follows that list's real request routing. Pure: live key and
 * preference lookups are injected (services/modelAvailability.ts), so tests drive every case.
 */

export type ModelHost =
    | 'studio'
    | 'local'
    | 'midjourney'
    | 'runway'
    | 'gemini'
    | 'fal'
    | 'replicate'
    | 'byteplus'
    | 'higgsfield'
    | 'xai'
    | 'machgen'
    | 'ltx'
    | 'sandai'
    | 'wavespeed';

/** Hosts that need an API key. Local models and Midjourney need something running instead. */
export type KeyedHost = Exclude<ModelHost, 'studio' | 'local' | 'midjourney'>;

export const MODEL_HOST_LABELS: Record<ModelHost, string> = {
    studio: 'Studio',
    local: 'Local',
    midjourney: 'Midjourney',
    runway: 'Runway',
    gemini: 'Google (Gemini)',
    fal: 'fal',
    replicate: 'Replicate',
    byteplus: 'BytePlus',
    higgsfield: 'Higgsfield',
    xai: 'xAI',
    machgen: 'MachGen',
    ltx: 'LTX',
    sandai: 'Sand AI',
    wavespeed: 'WaveSpeedAI',
};

/** Order of the groups in every picker. */
export const MODEL_HOST_ORDER: ModelHost[] = ['studio', 'runway', 'gemini', 'fal', 'replicate', 'byteplus', 'higgsfield', 'xai', 'machgen', 'ltx', 'sandai', 'wavespeed', 'midjourney', 'local'];

export type HostResolution = {
    host: ModelHost;
    available: boolean;
    /** Why it cannot run, when `available` is false. */
    reason?: string;
    /** 'route': a key may exist, but a setting sends the model where it cannot run. */
    blockedBy?: 'key' | 'route';
};

/** Live lookups shared by the resolvers. */
export type ModelEnv = {
    /** A usable key for the host: the user's own key, or (browser build) the hosted BYOK proxy. */
    hasKey: (host: KeyedHost) => boolean;
    /** Settings → "Run Google models via": 'gemini' (own Gemini key) or 'replicate'. */
    googleProvider: string;
    /** Host of a fal-catalog / Higgsfield video model (videoCatalogRouter.resolveCatalogProvider). */
    catalogHost: (modelId: string) => 'fal' | 'higgsfield';
    /** Whether ByteDance models (Seedance/Seedream) go to BytePlus (byteplusService.shouldUseBytePlus). */
    byteDanceOnBytePlus: () => boolean;
    /** MAGI-2 host preference (magi2Service.getMagi2HostPreference). */
    magi2Preference: 'auto' | 'sandai' | 'wavespeed';
    isRunwayModel: (modelId: string) => boolean;
    isCatalogModel: (modelId: string) => boolean;
};

export const needsKey = (host: KeyedHost, env: Pick<ModelEnv, 'hasKey'>): HostResolution => (env.hasKey(host)
    ? { host, available: true }
    : { host, available: false, reason: `Needs a ${MODEL_HOST_LABELS[host]} API key`, blockedBy: 'key' });

export type PickerOption = { id: string; label: string; provider: string };

export type ModelGroup<T extends PickerOption> = { host: ModelHost; label: string; options: T[] };

export type GroupedModels<T extends PickerOption> = {
    /** Groups of runnable models, in MODEL_HOST_ORDER, empty groups left out. */
    groups: ModelGroup<T>[];
    /** The selected model when it cannot run (kept visible so the user sees why). */
    selectedUnavailable: { option: T; reason: string; blockedBy: 'key' | 'route' } | null;
    /** How many models are hidden for lack of a key, per host. */
    hidden: { host: ModelHost; label: string; count: number }[];
    /** Models hidden by a setting rather than a missing key. */
    routeBlocked: number;
    /** The distinct reasons for those, to show in the footer. */
    routeReasons: string[];
};

/**
 * Groups `options` by `resolve(id).host`. Ids in `autoIds` (Auto) are runnable only when some
 * option Auto may pick (`isAutoCandidate`, default: any other option) is; `noun` words the message
 * ("No video model has an API key").
 */
export const groupModels = <T extends PickerOption>(
    options: readonly T[],
    selectedId: string | null | undefined,
    resolve: (id: string) => HostResolution,
    opts: { autoIds?: readonly string[]; noun?: string; isAutoCandidate?: (id: string) => boolean } = {},
): GroupedModels<T> => {
    const autoIds = opts.autoIds || ['auto'];
    const byHost = new Map<ModelHost, T[]>();
    const hiddenByHost = new Map<ModelHost, number>();
    const routeReasons: string[] = [];
    let selectedUnavailable: GroupedModels<T>['selectedUnavailable'] = null;
    let routeBlocked = 0;
    const resolved = new Map(options.map((option) => [option.id, autoIds.includes(option.id) ? null : resolve(option.id)]));
    const isAutoCandidate = opts.isAutoCandidate || (() => true);
    const autoRunnable = [...resolved.entries()].some(([id, entry]) => entry?.available && isAutoCandidate(id));
    for (const option of options) {
        const entry: HostResolution = resolved.get(option.id)
            || (autoRunnable
                ? { host: 'studio', available: true }
                : { host: 'studio', available: false, reason: `No ${opts.noun ? `${opts.noun} ` : ''}model has an API key`, blockedBy: 'key' });
        if (!entry.available) {
            if (entry.blockedBy === 'route') {
                routeBlocked += 1;
                if (entry.reason && !routeReasons.includes(entry.reason)) routeReasons.push(entry.reason);
            } else if (entry.host !== 'studio') {
                hiddenByHost.set(entry.host, (hiddenByHost.get(entry.host) || 0) + 1);
            }
            if (option.id === selectedId) selectedUnavailable = { option, reason: entry.reason || 'Needs an API key', blockedBy: entry.blockedBy || 'key' };
            continue;
        }
        const list = byHost.get(entry.host) || [];
        list.push(option);
        byHost.set(entry.host, list);
    }
    const ordered = (map: Map<ModelHost, unknown>) => MODEL_HOST_ORDER.filter((host) => map.has(host));
    return {
        groups: ordered(byHost).map((host) => ({ host, label: MODEL_HOST_LABELS[host], options: byHost.get(host) || [] })),
        selectedUnavailable,
        hidden: ordered(hiddenByHost).map((host) => ({ host, label: MODEL_HOST_LABELS[host], count: hiddenByHost.get(host) || 0 })),
        routeBlocked,
        routeReasons,
    };
};

/** Model ids that can run now (Auto's candidates). */
export const runnableModels = <T extends string>(ids: readonly T[], resolve: (id: string) => HostResolution): T[] =>
    ids.filter((id) => resolve(id).available);
