/**
 * Which provider (and so which API key) runs each Filming video model, and how the model picker
 * groups them. The display `provider` on a model option is only a label ("Bytedance" for Kling on
 * Replicate, "FAL" for a catalog model that may run on Higgsfield); this module follows the real
 * request routing in ProjectHubWorkspace.renderVideoAttempt and the services it calls.
 *
 * Pure: the live key and preference lookups are passed in as `VideoHostEnv`
 * (see services/videoModelAvailability.ts), so tests can drive every case.
 */

export type VideoHost =
    | 'studio'
    | 'runway'
    | 'fal'
    | 'replicate'
    | 'byteplus'
    | 'higgsfield'
    | 'xai'
    | 'sandai'
    | 'wavespeed';

export type KeyedHost = Exclude<VideoHost, 'studio'>;

export const VIDEO_HOST_LABELS: Record<VideoHost, string> = {
    studio: 'Studio',
    runway: 'Runway',
    fal: 'fal',
    replicate: 'Replicate',
    byteplus: 'BytePlus',
    higgsfield: 'Higgsfield',
    xai: 'xAI',
    sandai: 'Sand AI',
    wavespeed: 'WaveSpeedAI',
};

/** Order of the groups in the picker. */
export const VIDEO_HOST_ORDER: VideoHost[] = ['studio', 'runway', 'fal', 'replicate', 'byteplus', 'higgsfield', 'xai', 'sandai', 'wavespeed'];

export type VideoHostEnv = {
    /** A usable key for the host: the user's own key, or (browser build) the hosted BYOK proxy. */
    hasKey: (host: KeyedHost) => boolean;
    /** Settings → "Run Google models via": Veo runs only through Replicate (Gemini API Veo is shut down). */
    googleProvider: string;
    /** Host of a fal-catalog / Higgsfield model (videoCatalogRouter.resolveCatalogProvider). */
    catalogHost: (modelId: string) => 'fal' | 'higgsfield';
    /** Whether Seedance 2.5 goes to BytePlus (byteplusService.shouldUseBytePlus). */
    seedance25OnBytePlus: () => boolean;
    /** MAGI-2 host preference (magi2Service.getMagi2HostPreference). */
    magi2Preference: 'auto' | 'sandai' | 'wavespeed';
    isRunwayModel: (modelId: string) => boolean;
    isCatalogModel: (modelId: string) => boolean;
};

/** Filming models served by replicateService (the Kling, Wan and Seedance 1.5 ids are labelled "Bytedance"). */
const REPLICATE_MODELS = new Set([
    'seedance-1.5-pro', 'wan-2.2-i2v-fast', 'kling-v2.6-motion-control', 'kling-v2.5-turbo-pro',
    'ltx-2-fast', 'ltx-2.3-fast', 'ltx-2.3-pro', 'ltx-audio-to-video', 'p-video',
]);

/** Seedance 2.5 ids whose fal functions hand the request to BytePlus when BytePlus is chosen. */
const SEEDANCE_25_MODELS = new Set(['seedance-2.5-i2v-fal', 'seedance-2.5-t2v-fal', 'seedance-2.5-omni-fal']);

/** fal-only ids with their own request in renderVideoAttempt. */
const FAL_MODELS = new Set([
    'seedance-2.0-fal', 'seedance-2.0-omni-fal', 'minimax-h3-reference-fal', 'wan-2.7-t2v-fal', 'wan-2.7-i2v-fal',
    'pixverse-c1-reference-fal', 'grok-imagine-i2v-fal', 'kling-o3-pro-fal', 'kling-v3-pro-i2v-fal',
    'kling-v3-pro-t2v-fal', 'aurora-fal',
]);

export type VideoModelHost = {
    host: VideoHost;
    available: boolean;
    /** Why it cannot run, when `available` is false. */
    reason?: string;
    /** 'route': a key may exist, but a setting sends the model where it cannot run (Veo on the Gemini API). */
    blockedBy?: 'key' | 'route';
};

const needsKey = (host: KeyedHost, env: VideoHostEnv): VideoModelHost => (env.hasKey(host)
    ? { host, available: true }
    : { host, available: false, reason: `Needs a ${VIDEO_HOST_LABELS[host]} API key`, blockedBy: 'key' });

export const resolveVideoModelHost = (modelId: string, env: VideoHostEnv): VideoModelHost => {
    if (modelId === 'auto') return { host: 'studio', available: true };
    if (env.isRunwayModel(modelId)) return needsKey('runway', env);
    if (/^veo-\d/.test(modelId)) {
        if (env.googleProvider !== 'replicate') {
            return { host: 'replicate', available: false, reason: 'Veo runs only with "Run Google models via: Replicate" (Settings → API keys)', blockedBy: 'route' };
        }
        return needsKey('replicate', env);
    }
    if (modelId === 'grok-imagine-video') return needsKey('xai', env);
    if (REPLICATE_MODELS.has(modelId)) return needsKey('replicate', env);
    if (SEEDANCE_25_MODELS.has(modelId)) return needsKey(env.seedance25OnBytePlus() ? 'byteplus' : 'fal', env);
    if (FAL_MODELS.has(modelId)) return needsKey('fal', env);
    if (modelId === 'magi-2') {
        if (env.magi2Preference !== 'auto') return needsKey(env.magi2Preference, env);
        if (env.hasKey('sandai')) return { host: 'sandai', available: true };
        if (env.hasKey('wavespeed')) return { host: 'wavespeed', available: true };
        return { host: 'sandai', available: false, reason: 'Needs a Sand AI or WaveSpeedAI API key', blockedBy: 'key' };
    }
    if (modelId === 'higgsfield-dop-lite' || env.isCatalogModel(modelId)) return needsKey(env.catalogHost(modelId), env);
    // Unknown id: renderVideoAttempt's last branch is LTX on Replicate.
    return needsKey('replicate', env);
};

export type PickerOption = { id: string; label: string; provider: string };

export type VideoModelGroup<T extends PickerOption> = {
    host: VideoHost;
    label: string;
    options: T[];
};

export type GroupedVideoModels<T extends PickerOption> = {
    /** Groups of runnable models, in VIDEO_HOST_ORDER, empty groups left out. */
    groups: VideoModelGroup<T>[];
    /** The selected model when it cannot run (kept visible so the user sees why). */
    selectedUnavailable: { option: T; reason: string; blockedBy: 'key' | 'route' } | null;
    /** How many models are hidden for lack of a key, per host label. */
    hidden: { host: VideoHost; label: string; count: number }[];
    /** Models hidden by a setting rather than a missing key (Veo while Google models use the Gemini API). */
    routeBlocked: number;
};

export const groupVideoModels = <T extends PickerOption>(options: readonly T[], selectedId: string | null | undefined, env: VideoHostEnv): GroupedVideoModels<T> => {
    const byHost = new Map<VideoHost, T[]>();
    const hiddenByHost = new Map<VideoHost, number>();
    let selectedUnavailable: GroupedVideoModels<T>['selectedUnavailable'] = null;
    let routeBlocked = 0;
    // Auto can run only if some other model can.
    const autoRunnable = options.some((option) => option.id !== 'auto' && resolveVideoModelHost(option.id, env).available);
    for (const option of options) {
        const resolved: VideoModelHost = option.id === 'auto' && !autoRunnable
            ? { host: 'studio', available: false, reason: 'No video model has an API key', blockedBy: 'key' }
            : resolveVideoModelHost(option.id, env);
        if (!resolved.available) {
            if (resolved.blockedBy === 'route') routeBlocked += 1;
            else if (resolved.host !== 'studio') hiddenByHost.set(resolved.host, (hiddenByHost.get(resolved.host) || 0) + 1);
            if (option.id === selectedId) selectedUnavailable = { option, reason: resolved.reason || 'Needs an API key', blockedBy: resolved.blockedBy || 'key' };
            continue;
        }
        const list = byHost.get(resolved.host) || [];
        list.push(option);
        byHost.set(resolved.host, list);
    }
    const ordered = (map: Map<VideoHost, unknown>) => VIDEO_HOST_ORDER.filter((host) => map.has(host));
    return {
        groups: ordered(byHost).map((host) => ({ host, label: VIDEO_HOST_LABELS[host], options: byHost.get(host) || [] })),
        selectedUnavailable,
        hidden: ordered(hiddenByHost).map((host) => ({ host, label: VIDEO_HOST_LABELS[host], count: hiddenByHost.get(host) || 0 })),
        routeBlocked,
    };
};

/** Model ids Auto may pick: only those that can run now. */
export const runnableVideoModels = <T extends string>(ids: readonly T[], env: VideoHostEnv): T[] =>
    ids.filter((id) => resolveVideoModelHost(id, env).available);

/**
 * Auto's pool and fallback. The pool is the runnable models (minus `exclude`); the fallback is
 * the first of `preferred` that can run, otherwise the first runnable model, so Auto never falls back to a
 * model without a key. With nothing runnable it throws before any request is made.
 */
export const autoVideoModelPool = <T extends string>(ids: readonly T[], env: VideoHostEnv, preferred: T | readonly T[], exclude: readonly string[] = []): { pool: T[]; fallback: T } => {
    const pool = runnableVideoModels(ids, env).filter((id) => !exclude.includes(id));
    if (pool.length === 0) {
        throw new Error('Auto found no video model it can use: add a video provider API key in Settings → API keys, or pick a model.');
    }
    const preferences = (Array.isArray(preferred) ? preferred : [preferred]) as readonly T[];
    return { pool, fallback: preferences.find((id) => pool.includes(id)) || pool[0] };
};

/**
 * Auto's fallbacks, in order, when its ranking finds nothing: Seedance 2.5 on fal, then Runway
 * Seedance 2.5 (Runway models are not ranked; Seedance takes long prompts, frames or text, where
 * Gen-4.5 stops at 1,000 characters).
 */
export const AUTO_VIDEO_FALLBACKS = ['seedance-2.5-i2v-fal', 'runway-seedance25'] as const;
