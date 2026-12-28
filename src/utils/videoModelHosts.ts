/**
 * Which provider (and so which API key) runs each video model now, and how the model picker groups
 * them: the `host` of its entry (services/videoModelSpecs.ts), with the keys and choices in Settings.
 *
 * Grouping and the shared types live in modelHosts.ts; live lookups in services/modelAvailability.ts.
 */

import { modelTable } from './modelTable.ts';
import { VIDEO_MODELS, videoModelSpec, videoPageId } from '../services/videoModels.ts';
import { applyModelToggles, groupModels, needsKey, removedHost, runnableModels, type GroupedModels, type HostResolution, type ModelEnv, type PickerOption } from './modelHosts.ts';

export type { KeyedHost, PickerOption } from './modelHosts.ts';
export type VideoHostEnv = ModelEnv;
export type VideoModelHost = HostResolution;

/** Models Auto never picks, by the name of either page: they run only when chosen. */
export const ONLY_WHEN_CHOSEN = new Set(VIDEO_MODELS.filter((spec) => spec.onlyWhenChosen).flatMap((spec) => [spec.id, videoPageId(spec)]));

/** Where the request for `modelId` really goes, and whether that host has a key (no user switches). */
export const routeVideoModelHost = (modelId: string, env: VideoHostEnv): VideoModelHost => {
    if (modelId === 'auto') return { host: 'studio', available: true };
    const removed = removedHost(modelId);
    if (removed) return removed;
    if (env.isRunwayModel(modelId)) return needsKey('runway', env);
    const spec = videoModelSpec(modelId);
    // Unknown to this version: shown as Replicate's, and the request is refused.
    if (!spec) return needsKey('replicate', env);
    switch (spec.host) {
        case 'veo':
            return env.googleProvider === 'replicate' ? needsKey('replicate', env)
                : { host: 'replicate', available: false, reason: 'Veo runs only with "Run Google models via: Replicate" (Settings → API keys)', blockedBy: 'route' };
        // Gemini Omni Flash (#22) runs only through the Gemini API, whatever "Run Google models via" says.
        case 'local': return { host: 'local', available: true };
        // The fal functions hand Seedance 2.5 to BytePlus when BytePlus is chosen.
        case 'fal or byteplus': return needsKey(env.byteDanceOnBytePlus() ? 'byteplus' : 'fal', env);
        case 'sandai or wavespeed':
            if (env.magi2Preference !== 'auto') return needsKey(env.magi2Preference, env);
            if (env.hasKey('sandai')) return { host: 'sandai', available: true };
            if (env.hasKey('wavespeed')) return { host: 'wavespeed', available: true };
            return { host: 'sandai', available: false, reason: 'Needs a Sand AI or WaveSpeedAI API key', blockedBy: 'key' };
        case 'fal': return needsKey(spec.request ? env.catalogHost(spec.id) : 'fal', env);
        default: return needsKey(spec.host, env);
    }
};


/** The route above, then the user's provider and model switches (Settings → Models). */
export const resolveVideoModelHost = (modelId: string, env: VideoHostEnv): VideoModelHost =>
    applyModelToggles(modelId, routeVideoModelHost(modelId, env), env.toggles);

/** `isAutoCandidate`: the ids Auto may pick here, so Auto shows as runnable only when one of them is. */
export const groupVideoModels = <T extends PickerOption>(options: readonly T[], selectedId: string | null | undefined, env: VideoHostEnv, isAutoCandidate?: (id: string) => boolean): GroupedModels<T> =>
    groupModels(options, selectedId, (id) => resolveVideoModelHost(id, env), {
        noun: 'video',
        // Auto never picks Gemini Omni Flash (#22), so it does not make Auto look runnable either.
        isAutoCandidate: (id) => !ONLY_WHEN_CHOSEN.has(id) && (isAutoCandidate ? isAutoCandidate(id) : true),
    });

/** Auto may try it: it runs when not chosen, and needs no clip to follow (or there is one). */
export const autoMayPickVideo = (id: string, hasMotionReference = false): boolean =>
    id !== 'auto' && !ONLY_WHEN_CHOSEN.has(id) && (hasMotionReference || videoModelSpec(id)?.video !== 'required');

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
export const VIDEO_WORKSPACE_RANKING_IDS: Readonly<Record<string, string>> = modelTable(Object.fromEntries(VIDEO_MODELS.flatMap((spec) => (spec.pageId && spec.video !== 'required' ? [[spec.pageId, spec.id]] : []))));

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
