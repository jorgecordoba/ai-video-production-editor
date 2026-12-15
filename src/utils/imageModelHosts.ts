/**
 * Which provider (and so which API key) runs each image model, for the image model pickers in
 * Project Hub (Concept, Storyboard, outfits, angles) and the Image workspace. The `provider` label
 * on an option is display text only: "Seedream 5.0 Pro (FAL)" may run on BytePlus, "Nano Banana 2"
 * on Replicate when Google models run through Replicate. This follows the real dispatch:
 * ProjectHubWorkspace.generateReferenceImage / renderStoryboardAttempt / renderWithEditModel and
 * ImageGenerationWorkspace's generate switch, and the services they call.
 */
import { applyModelToggles, groupModels, needsKey, runnableModels, type GroupedModels, type HostResolution, type ModelEnv, type PickerOption } from './modelHosts.ts';

export type ImageHostEnv = ModelEnv & {
    /** The desktop Midjourney agent bridge exists (midjourneyAgentService.isMidjourneyAgentAvailable). */
    midjourneyAvailable: boolean;
    /**
     * Only the Image workspace falls back to Replicate (Nano Banana Pro) for gemini-flash / gemini-pro
     * when there is no Gemini key. Project Hub sends those ids to Gemini only.
     */
    geminiReplicateFallback?: boolean;
};

/** Gemini-family ids: Gemini key, or Replicate (Nano Banana Pro) when Google models run through Replicate. */
const GOOGLE_MODELS = new Set(['gemini-pro', 'nano', 'nano-21', 'nano-3', 'gemini-flash', 'gemini-nano-3']);

/**
 * The Google ids Replicate really runs (Nano Banana Pro = Gemini 3 Pro). The others run only
 * through the Gemini API: on the Replicate route they are refused, not swapped for Pro (#32).
 * The Image workspace also falls back to Replicate for these when there is no Gemini key.
 */
const GOOGLE_ON_REPLICATE = new Set(['gemini-pro']);

/** Seedream 5.0 Pro and 5.5 (and their edits) go to BytePlus when shouldUseBytePlus(); v5 Lite stays on fal. */
const BYTEDANCE_SWITCHABLE = new Set([
    'seedream-v55-fal', 'seedream-v55-edit-fal', 'seedream-v5-pro-fal', 'seedream-v5-pro-edit-fal',
    'seedream-v55-fal-edit', 'seedream-v5-pro-fal-edit',
]);

/** Ids on replicateService (Project Hub and Image workspace names). */
const REPLICATE_MODELS = new Set([
    'wan-2.7-image-pro', 'z-image', 'z-turbo', 'flux', 'flux-klein', 'flux-2-turbo', 'firered', 'gpt-image-1.5', 'seedream',
    'qwen', 'qwen-2512', 'qwen-multiangle', 'nano-banana-pro',
    'gen4-turbo', 'flux-pro', 'flux-2-klein', 'wan-v27-image-pro-replicate', 'gpt-image-1-5', 'z-turbo-img2img',
]);

const LOCAL_MODELS = new Set(['draw-things', 'comfyui']);

/** Where the request for `modelId` really goes, and whether that host has a key (no user switches). */
export const routeImageModelHost = (modelId: string, env: ImageHostEnv): HostResolution => {
    if (modelId === 'auto') return { host: 'studio', available: true };
    // Runway's text_to_image models (#34), Project Hub and Image workspace ids alike.
    if (modelId.endsWith('-runway')) return needsKey('runway', env);
    if (modelId === 'imagen') {
        if (env.googleProvider === 'replicate') {
            return { host: 'gemini', available: false, reason: 'Imagen runs only with "Run Google models via: Gemini" (Settings → API keys)', blockedBy: 'route' };
        }
        return needsKey('gemini', env);
    }
    if (GOOGLE_MODELS.has(modelId)) {
        if (env.googleProvider === 'replicate') {
            return GOOGLE_ON_REPLICATE.has(modelId)
                ? needsKey('replicate', env)
                : { host: 'gemini', available: false, reason: 'Runs only with "Run Google models via: Gemini" (Settings → API keys); on Replicate pick Gemini 3 Pro', blockedBy: 'route' };
        }
        if (env.hasKey('gemini')) return { host: 'gemini', available: true };
        if (env.geminiReplicateFallback && GOOGLE_ON_REPLICATE.has(modelId) && env.hasKey('replicate')) return { host: 'replicate', available: true };
        return needsKey('gemini', env);
    }
    if (BYTEDANCE_SWITCHABLE.has(modelId)) return needsKey(env.byteDanceOnBytePlus() ? 'byteplus' : 'fal', env);
    if (modelId === 'grok-image') return needsKey('xai', env);
    if (modelId.startsWith('machgen-')) return needsKey('machgen', env);
    if (modelId.endsWith('-hf')) return needsKey('higgsfield', env);
    if (modelId === 'midjourney') {
        return env.midjourneyAvailable
            ? { host: 'midjourney', available: true }
            : { host: 'midjourney', available: false, reason: 'Midjourney runs only in the desktop app', blockedBy: 'route' };
    }
    if (LOCAL_MODELS.has(modelId) || modelId.endsWith('-local')) return { host: 'local', available: true };
    if (REPLICATE_MODELS.has(modelId)) return needsKey('replicate', env);
    if (/(^|-)fal($|-)/.test(modelId)) return needsKey('fal', env);
    // Unknown id: Project Hub's last branch is Gemini (Nano Banana).
    if (env.googleProvider === 'replicate') return needsKey('replicate', env);
    return needsKey('gemini', env);
};

/** The route above, then the user's provider and model switches (Settings → Models). */
export const resolveImageModelHost = (modelId: string, env: ImageHostEnv): HostResolution =>
    applyModelToggles(modelId, routeImageModelHost(modelId, env), env.toggles);

/**
 * Groups image models by host. `alwaysIds` are pseudo-options that run whatever another setting
 * says ('same', 'project'); they stay in the Studio group.
 */
export const groupImageModelsByHost = <T extends PickerOption>(options: readonly T[], selectedId: string | null | undefined, env: ImageHostEnv, alwaysIds: readonly string[] = []): GroupedModels<T> =>
    groupModels(options, selectedId, (id) => (alwaysIds.includes(id) ? { host: 'studio', available: true } : resolveImageModelHost(id, env)), { noun: 'image', isAutoCandidate: isAutoImageCandidate });

/**
 * Auto's candidates and fallback: only models that can run. The fallback is the first runnable
 * id in `preferred`, otherwise the first runnable candidate; with none it throws before any request.
 */
export const autoImageModelPool = <T extends string>(ids: readonly T[], env: ImageHostEnv, preferred: readonly T[]): { pool: T[]; fallback: T } => {
    const pool = runnableModels(ids, (id) => resolveImageModelHost(id, env));
    if (pool.length === 0) {
        throw new Error('Auto found no image model it can use: add an image provider API key in Settings → API keys, turn one on in Settings → Models, or pick a model.');
    }
    return { pool, fallback: preferred.find((id) => pool.includes(id)) || pool[0] };
};

/** Models that need a base image to edit (Qwen 2511, Multi-Angle). */
const NEEDS_BASE_IMAGE = new Set(['qwen', 'qwen-multiangle', 'qwen-multiangle-fal', 'firered', 'z-turbo-img2img']);

/**
 * Auto never picks local models (they may not be downloaded), the Midjourney agent, models that
 * need a base image, or Runway's image models (picked by hand only, like Nano Banana 3; #34).
 */
export const isAutoImageCandidate = (id: string) => id !== 'auto' && id !== 'midjourney' && !LOCAL_MODELS.has(id) && !id.endsWith('-local') && !NEEDS_BASE_IMAGE.has(id) && !id.endsWith('-runway');

/** Auto's fallbacks, in order, when the ranking finds nothing runnable. */
export const AUTO_IMAGE_FALLBACKS = ['seedream-v5-pro-fal'] as const;

/**
 * Why `modelId` cannot run now, or null when it can. For Auto, `autoIds` are its candidates. Call it
 * before any paid step (prompt helpers, billing checks, uploads) so nothing is sent for a model
 * that would fail.
 */
export const imageModelBlockReason = (modelId: string, env: ImageHostEnv, autoIds: readonly string[]): string | null => {
    if (modelId === 'auto') {
        return runnableModels(autoIds.filter(isAutoImageCandidate), (id) => resolveImageModelHost(id, env)).length > 0
            ? null
            : 'Auto found no image model it can use: add an image provider API key in Settings → API keys, turn one on in Settings → Models, or pick a model';
    }
    const host = resolveImageModelHost(modelId, env);
    return host.available ? null : host.reason || 'Needs an API key';
};

/**
 * Gemini 3 Pro Image runs as google/nano-banana-pro when it goes through Replicate, which bills per
 * image (4K = twice 1K/2K). Cost estimates and the hosted pre-check must price that host (#32).
 */
export const replicatePricingForGoogleImage = (modelId: string, host: string | undefined, imageSize: string) =>
    host === 'replicate' && modelId === 'gemini-pro'
        ? { provider: 'replicate' as const, kind: 'image' as const, model: 'google/nano-banana-pro', units: imageSize === '4K' ? 2 : 1 }
        : null;
