/**
 * Which provider (and so which API key) runs each Filming video model, and how the model picker
 * groups them. The display `provider` on a model option is only a label ("Bytedance" for Kling on
 * Replicate, "FAL" for a catalog model that may run on Higgsfield); this module follows the real
 * request routing in ProjectHubWorkspace.renderVideoAttempt and the services it calls.
 *
 * Grouping and the shared types live in modelHosts.ts; live lookups in services/modelAvailability.ts.
 */

import { applyModelToggles, groupModels, needsKey, removedHost, runnableModels, type GroupedModels, type HostResolution, type ModelEnv, type PickerOption } from './modelHosts.ts';

export type { KeyedHost, PickerOption } from './modelHosts.ts';
export type VideoHostEnv = ModelEnv;
export type VideoModelHost = HostResolution;

// Filming (ProjectHubWorkspace.renderVideoAttempt) and the Video workspace (VideoGenerationWorkspace's
// generate switch) name the same models differently; both sets of ids are listed.

/** Models served by replicateService (the Kling and Wan ids are labelled "Bytedance"). */
const REPLICATE_MODELS = new Set([
    'wan-2.2-i2v-fast', 'kling-v2.6-motion-control', 'kling-v2.5-turbo-pro',
    'ltx-2-fast', 'ltx-2.3-fast', 'ltx-2.3-pro', 'ltx-audio-to-video', 'p-video',
    // Video workspace
    'wan-i2v', 'kling-26', 'kling-25', 'kling-motion', 'ltx', 'ltx-23-fast', 'ltx-23-pro', 'ltx-audio',
]);

/** Gemini Omni Flash 1.2: Filming id, then the Video workspace id. */
export const GEMINI_OMNI_MODELS = new Set(['gemini-omni-1.2-flash', 'gemini-omni-flash']);

/** Video workspace ids served by MachGen (machgenService). */
const MACHGEN_MODELS = new Set(['machgen-minimax-h3-turbo', 'machgen-minimax-h3', 'machgen-ltx-23-pro', 'machgen-vidu-q3-turbo', 'machgen-wan22-a14b']);

/** Video workspace ids run by local ComfyUI: no key; they need the model downloaded. */
const LOCAL_MODELS = new Set(['wan-22-5b-local', 'ltx-23-local', 'ltx-25-local']);

/** Seedance 2.5 ids whose fal functions hand the request to BytePlus when BytePlus is chosen. */
const SEEDANCE_25_MODELS = new Set(['seedance-2.5-i2v-fal', 'seedance-2.5-t2v-fal', 'seedance-2.5-omni-fal', 'seedance-25-t2v-fal', 'seedance-25-i2v-fal', 'seedance-25-ref-fal']);

/** fal-only ids with their own request in renderVideoAttempt. */
const FAL_MODELS = new Set([
    'seedance-2.0-fal', 'seedance-2.0-omni-fal', 'minimax-h3-reference-fal', 'wan-2.7-t2v-fal', 'wan-2.7-i2v-fal',
    'pixverse-c1-reference-fal', 'grok-imagine-i2v-fal', 'kling-o3-pro-fal', 'kling-v3-pro-i2v-fal',
    'kling-v3-pro-t2v-fal', 'aurora-fal',
    // Video workspace
    'seedance-2-fal', 'seedance-2-omni-fal', 'wan-v27-t2v-fal', 'wan-v27-i2v-fal', 'wan-30-t2v-fal', 'wan-30-i2v-fal',
    'flux-3-t2v-fal', 'flux-3-i2v-fal', 'happy-horse-t2v-fal', 'happy-horse-i2v-fal', 'pixverse-c1-ref-fal',
]);

/** Where the request for `modelId` really goes, and whether that host has a key (no user switches). */
export const routeVideoModelHost = (modelId: string, env: VideoHostEnv): VideoModelHost => {
    if (modelId === 'auto') return { host: 'studio', available: true };
    const removed = removedHost(modelId);
    if (removed) return removed;
    if (env.isRunwayModel(modelId)) return needsKey('runway', env);
    if (/^veo-\d/.test(modelId) || modelId === 'veo' || modelId === 'veo-fast') {
        if (env.googleProvider !== 'replicate') {
            return { host: 'replicate', available: false, reason: 'Veo runs only with "Run Google models via: Replicate" (Settings → API keys)', blockedBy: 'route' };
        }
        return needsKey('replicate', env);
    }
    // Gemini Omni Flash (#22) runs only through the Gemini API, whatever "Run Google models via" says.
    if (GEMINI_OMNI_MODELS.has(modelId)) return needsKey('gemini', env);
    if (modelId === 'grok-imagine-video' || modelId === 'grok-video') return needsKey('xai', env);
    if (MACHGEN_MODELS.has(modelId)) return needsKey('machgen', env);
    if (LOCAL_MODELS.has(modelId)) return { host: 'local', available: true };
    if (REPLICATE_MODELS.has(modelId)) return needsKey('replicate', env);
    if (SEEDANCE_25_MODELS.has(modelId)) return needsKey(env.byteDanceOnBytePlus() ? 'byteplus' : 'fal', env);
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


/** The route above, then the user's provider and model switches (Settings → Models). */
export const resolveVideoModelHost = (modelId: string, env: VideoHostEnv): VideoModelHost =>
    applyModelToggles(modelId, routeVideoModelHost(modelId, env), env.toggles);

/** `isAutoCandidate`: the ids Auto may pick here, so Auto shows as runnable only when one of them is. */
export const groupVideoModels = <T extends PickerOption>(options: readonly T[], selectedId: string | null | undefined, env: VideoHostEnv, isAutoCandidate?: (id: string) => boolean): GroupedModels<T> =>
    groupModels(options, selectedId, (id) => resolveVideoModelHost(id, env), {
        noun: 'video',
        // Auto never picks Gemini Omni Flash (#22), so it does not make Auto look runnable either.
        isAutoCandidate: (id) => !GEMINI_OMNI_MODELS.has(id) && (isAutoCandidate ? isAutoCandidate(id) : true),
    });

/** Model ids Auto may pick: only those that can run now. */
export const runnableVideoModels = <T extends string>(ids: readonly T[], env: VideoHostEnv): T[] =>
    runnableModels(ids, (id) => resolveVideoModelHost(id, env));

/**
 * Auto's pool and fallback. The pool is the runnable models (minus `exclude`); the fallback is
 * the first of `preferred` that can run, otherwise the first runnable model, so Auto never falls back to a
 * model without a key. With nothing runnable it throws before any request is made.
 */
export const autoVideoModelPool = <T extends string>(ids: readonly T[], env: VideoHostEnv, preferred: T | readonly T[], exclude: readonly string[] = []): { pool: T[]; fallback: T } => {
    const pool = runnableVideoModels(ids, env).filter((id) => !exclude.includes(id));
    if (pool.length === 0) {
        throw new Error('Auto found no video model it can use: add a video provider API key in Settings → API keys, turn one on in Settings → Models, or pick a model.');
    }
    const preferences = (Array.isArray(preferred) ? preferred : [preferred]) as readonly T[];
    return { pool, fallback: preferences.find((id) => pool.includes(id)) || pool[0] };
};

/**
 * Auto's fallbacks, in order, when its ranking finds nothing: Seedance 2.5 on fal, then Runway
 * Seedance 2.5, then Runway Seedance 2.6 (Runway models are not ranked; Seedance takes long prompts, frames or text, where
 * Gen-4.5 stops at 1,000 characters).
 */
export const AUTO_VIDEO_FALLBACKS = ['seedance-2.5-i2v-fal', 'runway-seedance25', 'runway-seedance26'] as const;

/**
 * Auto's ranking (modelAutoSelect.pickVideoModel) uses Filming ids; the Video workspace names the
 * same models differently. Each workspace id here maps to its ranking id, so the ranking can find it.
 * Motion Control is left out: it needs a motion reference video.
 */
export const VIDEO_WORKSPACE_RANKING_IDS: Readonly<Record<string, string>> = {
    'seedance-25-i2v-fal': 'seedance-2.5-i2v-fal',
    'seedance-25-t2v-fal': 'seedance-2.5-t2v-fal',
    'seedance-25-ref-fal': 'seedance-2.5-omni-fal',
    'seedance-2-fal': 'seedance-2.0-fal',
    'seedance-2-omni-fal': 'seedance-2.0-omni-fal',
    veo: 'veo-3.1-generate-preview',
    'veo-fast': 'veo-3.1-fast-generate-preview',
    'gemini-omni-flash': 'gemini-omni-1.2-flash',
    'wan-v27-i2v-fal': 'wan-2.7-i2v-fal',
    'wan-v27-t2v-fal': 'wan-2.7-t2v-fal',
    'pixverse-c1-ref-fal': 'pixverse-c1-reference-fal',
};

/**
 * Runs Auto's ranking over workspace ids: translates them to ranking ids, picks, and translates the
 * pick back. Ids without an alias are passed through unchanged.
 */
export const pickWithRankingIds = <T extends string>(
    pool: readonly T[],
    fallback: T,
    aliases: Readonly<Record<string, string>>,
    pick: (available: readonly string[], fallback: string) => { model: string; reason: string },
): { model: T; reason: string } => {
    const toRanking = (id: T) => aliases[id] ?? id;
    const back = new Map<string, T>(pool.map((id) => [toRanking(id), id]));
    const result = pick(pool.map(toRanking), toRanking(fallback));
    return { model: back.get(result.model) ?? fallback, reason: result.reason };
};
