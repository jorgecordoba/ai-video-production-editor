
import { httpError } from './providerTasks.ts';
import { givenTaskId, paidTaskEnder, paidTaskLeft, submitPaid, uncollectableEnded, wasInputRefused } from './paidSubmit.ts';
import { buildSchemaVideoInput, schemaVideoPath, videoModelSpec, type SchemaVideoOptions } from './videoModels';
import { soundExtension } from '../utils/audioReferences.ts';
import { isProviderMedia } from '../utils/providerMedia.ts';
import { providerJobUrl } from '../utils/providerJobUrl.ts';
import { MediaItem, type RunwayPendingTask } from '../types';
import { buildNanoBananaProReplicateInput } from '../utils/nanoBananaProInput';
import { assertProviderOn } from './modelToggles.ts';
import { assertNotRemoved } from '../utils/removedModels.ts';
import { errorStatus, isTransientProviderError, MAX_STATUS_CHECK_FAILURES, providerJobs, statusCheckFailed, TaskStillRunningError, waitRanOut } from './providerTasks';
import { getVideoDuration } from '../utils/helpers';
import { recordUsage } from '../utils/usageTracker';
import { startTask, type TaskKind } from './taskCenter';
import { topazVideoFps, upscaleInput, type UpscaleOptions } from '../utils/upscaleRequest.ts';
import { listedImages, listedUpscale } from '../utils/usagePrice.ts';
import { measureMedia } from '../utils/measureMedia.ts';

// Models
const MODELS = {
    FLUX_PRO: "black-forest-labs/flux-1.1-pro", // High quality generation
    FLUX_2_KLEIN_9B_BASE: "black-forest-labs/flux-2-klein-9b-base", // Flux 2 Klein 9B Base
    FLUX_2_TURBO: "prunaai/flux-2-turbo", // Flux 2 Turbo
    Z_IMAGE_TURBO: "prunaai/z-image-turbo", // Z-Image Turbo
    Z_IMAGE_TURBO_LORA: "prunaai/z-image-turbo-lora", // Z-Image Turbo LoRA
    Z_IMAGE_TURBO_IMG2IMG: "prunaai/z-image-turbo-img2img", // Z-Image Turbo Img2Img
    Z_IMAGE_TURBO_INPAINT: "prunaai/z-image-turbo-inpaint", // Z-Image Turbo Inpaint
    Z_IMAGE: "prunaai/z-image:eb865cc448032613678cd0e4e99548671cdff1286bc04f0f605b3fc10fffe3aa", // Z-Image (versioned)
    SEEDREAM_45: "bytedance/seedream-4.5", // Seedream 4.5
    WAN_2_7_IMAGE_PRO: "wan-video/wan-2.7-image-pro", // Wan 2.7 Image Pro
    NANO_BANANA_PRO: "google/nano-banana-pro", // Nano Banana Pro
    FLUX_2_PRO: "black-forest-labs/flux-2-pro", // Flux 2 Pro
    FLUX_FILL: "black-forest-labs/flux-fill-dev", // Inpainting/Editing
    QWEN_IMAGE_EDIT: "qwen/qwen-image-edit-2511", // Qwen Image Edit 2511
    QWEN_IMAGE_2512: "qwen/qwen-image-2512", // Qwen Image 2512
    QWEN_EDIT_MULTIANGLE: "qwen/qwen-edit-multiangle", // Qwen Edit Multi-Angle
    FIRERED_IMAGE_EDIT: "prunaai/firered-image-edit:778e5a9b1a1c75e0f8013e19db9a9e6ff456c46d796e31070fe740a2874daa96", // FireRed Image Edit (version-pinned to avoid 404 on model endpoint)
    GEMINI_3_PRO_TEXT: "google/gemini-3-pro", // Gemini 3 Pro, the only Gemini text model left on Replicate (#76); images go through NANO_BANANA_PRO
    SEEDANCE_1_5_PRO: "bytedance/seedance-1.5-pro", // Seedance 1.5 Pro (video)
    VEO_3_1_FAST: "google/veo-3.1-fast", // Veo 3.1 Fast
    VEO_3_1: "google/veo-3.1", // Veo 3.1
    KLING_V2_5_TURBO_PRO: "kwaivgi/kling-v2.5-turbo-pro", // Kling 2.6 Turbo Pro
    KLING_V2_6: "kwaivgi/kling-v2.6", // Kling 2.6 Pro
    KLING_V2_6_MOTION_CONTROL: "kwaivgi/kling-v2.6-motion-control", // Kling 2.6 Motion Control
    OPENPOSE: "aiunivers/openpose", // OpenPose pose estimation
    REAL_ESRGAN: "nightmareai/real-esrgan", // Upscaling
    CRYSTAL_UPSCALER: "philz1337x/crystal-upscaler", // Crystal Upscaler
    CLARITY_UPSCALER: "philz1337x/clarity-upscaler", // Clarity Upscaler
    CRYSTAL_VIDEO_UPSCALER: "philz1337x/crystal-video-upscaler", // Crystal Video Upscaler
    TOPAZ_UPSCALER: "topazlabs/image-upscale", // Topaz Image Upscale
    TOPAZ_VIDEO_UPSCALER: "topazlabs/video-upscale", // Topaz Video Upscale
    WAN_2_2_I2V_FAST: "wan-video/wan-2.2-i2v-fast", // Wan 2.2 Image-to-Video Fast
    LTX_2_FAST: "lightricks/ltx-2-fast", // LTX 2 Fast
    LTX_2_3_FAST: "lightricks/ltx-2.3-fast", // LTX 2.3 Fast
    LTX_2_3_PRO: "lightricks/ltx-2.3-pro", // LTX 2.3 Pro
    LTX_AUDIO_TO_VIDEO: "lightricks/audio-to-video", // Lightricks Audio-to-Video
    P_VIDEO: "prunaai/p-video", // P-Video
    GPT_IMAGE_1_5: "openai/gpt-image-1.5", // OpenAI GPT Image 1.5
    LYRIA_2: "google/lyria-2", // Google Lyria 2
    RUNWAY_GEN4_TURBO: "runwayml/gen4-image-turbo", // Runway Gen-4 Image Turbo
    // Not an official model of Replicate: it runs only with its version. It replaces sczhou/rife (#76).
    RIFE: "pollinations/rife-video-interpolation:e4df805c481234a312c9e28f862ea0fb70bc01c9deb0e1fcd2965a2e5d866d52", // RIFE frame interpolation
};

const getReplicateKeyOptional = () => {
    return localStorage.getItem('replicate_api_key');
};

const normalizeReplicateModelForUsage = (model: string) => {
    if (model.startsWith('prunaai/z-image-turbo-lora')) return 'prunaai/z-image-turbo';
    return model.split(':')[0]; // without the version
};

const pickBestImageUrl = (output: any): string => {
    if (!output) return '';
    if (typeof output === 'string') return output;

    if (Array.isArray(output)) {
        for (let i = output.length - 1; i >= 0; i--) {
            const item = output[i];
            if (typeof item === 'string') return item;
            if (item && typeof item === 'object' && typeof item.url === 'string') return item.url;
        }
        return String(output[0] ?? '');
    }

    if (typeof output === 'object') {
        if (typeof output.url === 'string') return output.url;
        if (Array.isArray((output as any).images)) return pickBestImageUrl((output as any).images);
        if (Array.isArray((output as any).output)) return pickBestImageUrl((output as any).output);
    }

    return String(output);
};

const normalizeImageUrls = (output: any): string[] => {
    if (!output) return [];
    if (typeof output === 'string') return [output];

    if (Array.isArray(output)) {
        const urls: string[] = [];
        output.forEach((item) => {
            if (typeof item === 'string') {
                urls.push(item);
                return;
            }
            if (item && typeof item === 'object' && typeof (item as any).url === 'string') {
                urls.push((item as any).url);
                return;
            }
            if (Array.isArray(item)) {
                urls.push(...normalizeImageUrls(item));
                return;
            }
            if (item && typeof item === 'object') {
                if (Array.isArray((item as any).images)) {
                    urls.push(...normalizeImageUrls((item as any).images));
                    return;
                }
                if (Array.isArray((item as any).output)) {
                    urls.push(...normalizeImageUrls((item as any).output));
                }
            }
        });
        return urls.filter(Boolean);
    }

    if (typeof output === 'object') {
        if (typeof (output as any).url === 'string') return [(output as any).url];
        if (Array.isArray((output as any).images)) return normalizeImageUrls((output as any).images);
        if (Array.isArray((output as any).output)) return normalizeImageUrls((output as any).output);
        if (Array.isArray((output as any).result)) return normalizeImageUrls((output as any).result);
    }

    return [];
};

const collectOutputUrls = (output: any, urls: string[] = []): string[] => {
    if (!output) return urls;
    if (typeof output === 'string') {
        urls.push(output);
        return urls;
    }
    if (Array.isArray(output)) {
        output.forEach((item) => collectOutputUrls(item, urls));
        return urls;
    }
    if (typeof output === 'object') {
        Object.values(output).forEach((value) => collectOutputUrls(value, urls));
    }
    return urls;
};

const isProtectedReplicateFileUrl = (url: string) => {
    try {
        const u = new URL(url);
        return u.hostname === 'replicate.com' || u.hostname === 'api.replicate.com';
    } catch {
        return false;
    }
};

const ensureDisplayableFileUrl = async (url: string, opts?: { forceDownload?: boolean }): Promise<string> => {
    if (!url) throw new Error("Replicate returned an empty file URL.");
    // The address comes from the model: it could name a program on this computer, or an address where the key is sent unprotected.
    if (typeof url !== 'string' || !/^(https:\/\/|data:(image|video|audio)\/)/i.test(url)) throw new Error('Replicate returned an address the app does not open. The result is in your Replicate account.');
    const forceDownload = !!opts?.forceDownload;
    const isProtected = isProtectedReplicateFileUrl(url);
    const localKey = getReplicateKeyOptional();

    if (!forceDownload && !isProtected) return url;

    const headers: Record<string, string> = {};
    if (isProtected) {
        if (!localKey) {
            throw new Error("Replicate API Token is missing. Please add it in settings.");
        }
        headers['Authorization'] = `Bearer ${localKey}`;
    }
    const response = await fetch(url, { headers });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`Replicate file download failed (${response.status}): ${body || response.statusText}`);
    }

    const blob = await response.blob();
    return URL.createObjectURL(blob);
};

const ensureDisplayableImageUrl = async (url: string, opts?: { forceDownload?: boolean }): Promise<string> => {
    return ensureDisplayableFileUrl(url, opts);
};

const parseAspectRatio = (aspectRatio: string) => {
    const match = aspectRatio.trim().match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
    return width / height;
};

const normalizeAspectRatio = (aspectRatio: string, fallback: string = '16:9') => {
    return parseAspectRatio(aspectRatio) ? aspectRatio : fallback;
};

const parseLoraValues = (opts?: { loraUrl?: string; loraScale?: number }) => {
    const urls = (opts?.loraUrl || '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
    if (urls.length === 0) return undefined;
    const scale = Number.isFinite(opts?.loraScale) ? Number(opts?.loraScale) : 0.75;
    return {
        loraWeights: urls,
        loraScales: urls.map(() => scale),
    };
};

const aspectRatioToSize = (aspectRatio: string, longSide: number) => {
    const ratio = parseAspectRatio(aspectRatio);
    if (ratio) {
        if (ratio >= 1) {
            return { width: longSide, height: Math.max(1, Math.round(longSide / ratio)) };
        }
        return { width: Math.max(1, Math.round(longSide * ratio)), height: longSide };
    }
    switch (aspectRatio) {
        case '9:16':
            return { width: Math.round((longSide * 9) / 16), height: longSide };
        case '4:3':
            return { width: longSide, height: Math.round((longSide * 3) / 4) };
        case '3:4':
            return { width: Math.round((longSide * 3) / 4), height: longSide };
        case '1:1':
            return { width: longSide, height: longSide };
        case '16:9':
        default:
            return { width: longSide, height: Math.round((longSide * 9) / 16) };
    }
};

const clampToStep = (value: number, step: number, min = step) => {
    if (!Number.isFinite(value)) return min;
    return Math.max(min, Math.round(value / step) * step);
};

const toReplicateDataUri = (image: { base64: string; mimeType: string }) =>
    image.base64.startsWith('data:')
        ? image.base64
        : `data:${image.mimeType};base64,${image.base64}`;

const mapWan27ImageSize = (
    aspectRatio: string,
    size: '1K' | '2K' | '4K',
    opts?: { hasReferences?: boolean }
) => {
    const effectiveSize = size === '4K' && opts?.hasReferences ? '2K' : size;
    const longSide = effectiveSize === '4K' ? 4096 : effectiveSize === '2K' ? 2048 : 1024;
    const { width, height } = aspectRatioToSize(normalizeAspectRatio(aspectRatio), longSide);
    const roundedWidth = Math.min(longSide, clampToStep(width, 32));
    const roundedHeight = Math.min(longSide, clampToStep(height, 32));
    return `${roundedWidth}*${roundedHeight}`;
};

const REPLICATE_HOSTS = ['api.replicate.com'];

/** GET a prediction (its address checked with providerJobUrl) with the user's token. */
const getPrediction = async (url: string, token: string): Promise<any> => {
    const response = await fetch(url, {
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
    });
    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Replicate Polling Error (${response.status}): ${errorText || response.statusText}`);
    }
    return response.json();
};

/**
 * Wait for a created (billed) prediction. Videos get 30 minutes (the old limit of about 60 checks a
 * second apart gave up on most videos after a minute); other predictions keep about a minute. A
 * failed check is asked again while transient, and a wait that ends without an answer throws
 * TaskStillRunningError with the prediction id (review 4, #15).
 */
const waitForPrediction = async (prediction: any, token: string, model: string, kind: TaskKind): Promise<any> => {
    const id = String(prediction?.id || '');
    const url = providerJobUrl(prediction?.urls?.get, REPLICATE_HOSTS, id ? `https://api.replicate.com/v1/predictions/${id}` : '');
    if (!url) throw new Error('Replicate did not return a polling URL.');
    const label = `Replicate ${describeReplicateModel(model)}`;
    const isVideo = kind === 'video';
    const intervalMs = isVideo ? 3000 : 1000;
    // A model that is not official (called with its version) can take minutes to start.
    const maxChecks = isVideo ? (30 * 60 * 1000) / intervalMs : model.includes(':') ? 600 : 60;
    let state = prediction;
    let failedChecks = 0;
    for (let checks = 0; ; checks += 1) {
        if (state?.status === 'succeeded') return state.output;
        if (state?.status === 'failed' || state?.status === 'canceled') {
            throw new Error(`Replicate Prediction Failed: ${state?.error || 'Unknown error'}`);
        }
        if (checks >= maxChecks) throw waitRanOut('replicate', label, id || url, state?.status);
        await new Promise(resolve => setTimeout(resolve, intervalMs));
        try {
            state = await getPrediction(url, token);
            failedChecks = 0;
        } catch (statusError) {
            failedChecks += 1;
            if (!isTransientProviderError(statusError) || failedChecks > MAX_STATUS_CHECK_FAILURES) throw statusCheckFailed('replicate', label, id || url, statusError);
        }
    }
};

/** Create a prediction (retries rate limits). */
const createPrediction = async (model: string, input: any, token: string, sent: Record<string, string> = {}): Promise<any> => {
    const modelParts = model.split('/');
    const owner = modelParts[0];
    const nameWithVersion = modelParts.slice(1).join('/');
    const versionSeparator = nameWithVersion.includes('@') ? '@' : nameWithVersion.includes(':') ? ':' : null;
    const [name, version] = versionSeparator
        ? nameWithVersion.split(versionSeparator)
        : [nameWithVersion, undefined];
    const apiUrl = version
        ? 'https://api.replicate.com/v1/predictions'
        : `https://api.replicate.com/v1/models/${owner}/${name}/predictions`;

    const maxRetries = 3;
    let attempt = 0;
    while (true) {
        const body = version
            ? JSON.stringify({ version, input })
            : JSON.stringify({ input });
        const predictionResponse = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                ...sent,
            },
            body,
        });

        if (predictionResponse.ok) return predictionResponse.json();

        const errorText = await predictionResponse.text().catch(() => '');
        const status = predictionResponse.status;
        // Only a refusal: after a server error the first request may have been accepted, and a second one would be paid too.
        const retryable = status === 429;
        if (!retryable || attempt >= maxRetries) {
            throw httpError(`Replicate API Error (${status}): ${errorText}`, status);
        }

        const delay = Math.min(1000 * Math.pow(2, attempt), 8000);
        await new Promise(resolve => setTimeout(resolve, delay + Math.random() * 500));
        attempt += 1;
    }
};

/** The file of an answer, where the app can show it. */
const fileOf = (opts?: { forceDownload?: boolean }) => (output: any) => ensureDisplayableFileUrl(pickBestImageUrl(output), opts);

/** `deliver` takes the result out of the answer. Until it has, the job stays to be collected: the result is paid. */
const runReplicateInner = async <T>(model: string, input: any, deliver: (output: any) => T | Promise<T>): Promise<T> => {
    const token = getReplicateKeyOptional() || null;
    if (!token) {
        throw new Error("Replicate API Token is missing. Please add it in settings.");
    }
    const kind = replicateTaskKind(model);
    // Here, so that what is wrong before sending is not taken for a lost answer.
    assertNotRemoved(model.split(/[:@]/)[0]);
    assertProviderOn('replicate'); // Settings → Models
    const scope = providerJobs.scope();
    const ended = paidTaskEnder();
    const isCollectable = kind === 'video' || kind === 'image';
    const label = `Replicate · ${describeReplicateModel(model)}`;
    const about = { provider: 'replicate' as const, model, kind, label, duration: kind === 'video' ? Number(input?.duration) || undefined : 0 };
    const statusUrlOf = (prediction: any) => providerJobUrl(prediction?.urls?.get, REPLICATE_HOSTS, `https://api.replicate.com/v1/predictions/${prediction.id}`);
    const prediction = await submitPaid(about, (sent) => createPrediction(model, input, token, sent), (made: any) => ({ taskId: givenTaskId(made?.id), statusUrl: statusUrlOf(made), isCollectable }));
    const id = prediction?.id ? String(prediction.id) : null;
    // Listed as soon as Replicate creates it, so one the app stops waiting for can be collected later: a video from the
    // Video tasks list (review 4, #15), an image from the one of Images (#118). Replicate removes API results after an hour.
    if (id && isCollectable) {
        providerJobs.emit({ scope, type: 'started', task: {
            ...about,
            kind,
            duration: about.duration as number,
            taskId: id,
            statusUrl: statusUrlOf(prediction),
            startedAt: new Date().toISOString(),
        } });
    }
    let kept = false;
    try {
        const output = await waitForPrediction(prediction, token, model, kind);
        try {
            return await deliver(output);
        } catch (error) {
            if (!id || !isCollectable) throw error;
            throw new TaskStillRunningError(`${label} is made and paid for, but its result could not be fetched (${error instanceof Error ? error.message : String(error)}). It stays in the task list: collect it there within an hour, and do not generate it again.`, id, 'replicate');
        }
    } catch (error) {
        kept = error instanceof TaskStillRunningError;
        throw error;
    } finally {
        if (id && isCollectable) providerJobs.emit({ scope, type: 'ended', taskId: id, kept });
        else if (id && !kept) ended(id);
        else if (id) void paidTaskLeft(id);
    }
};

const describeReplicateModel = (model: string) => {
    const name = model.split('/').pop() || model;
    return name.split(/[@:]/)[0].replace(/-/g, ' ').replace(/^\w/, (char) => char.toUpperCase());
};

const replicateTaskKind = (model: string): TaskKind => {
    const normalized = model.toLowerCase();
    if (model === MODELS.GEMINI_3_PRO_TEXT) return 'other';
    if (model === MODELS.WAN_2_7_IMAGE_PRO) return 'image'; // its maker is called "wan-video"
    if (normalized.includes('video') || normalized.includes('veo') || normalized.includes('kling') || normalized.includes('wan') || normalized.includes('seedance') || normalized.includes('ltx') || normalized.includes('omni-human') || normalized.includes('rife')) return 'video';
    if (normalized.includes('whisper') || normalized.includes('audio') || normalized.includes('music')) return 'audio';
    return 'image';
};

const runReplicate = async <T = any>(model: string, input: any, deliver: (output: any) => T | Promise<T> = (output) => output): Promise<T> => {
    const kind = replicateTaskKind(model);
    const task = startTask({ label: describeReplicateModel(model), kind, provider: 'replicate', estimatedMs: kind === 'video' ? 120_000 : 30_000, message: 'Running…' });
    try {
        const result = await runReplicateInner(model, input, deliver);
        task.complete();
        return result;
    } catch (error) {
        task.fail(error);
        throw error;
    }
};

/**
 * For models whose field names changed: the next form of the request is sent only when Replicate refused the one before
 * for what is in it. After any other error the first may be paid (#118).
 */
const runFirstAccepted = async <T>(model: string, inputs: any[], deliver: (output: any) => T | Promise<T>): Promise<T> => {
    for (const [index, input] of inputs.entries()) {
        try {
            return await runReplicate(model, input, deliver);
        } catch (error) {
            if (index === inputs.length - 1 || !wasInputRefused(error)) throw error;
        }
    }
    throw new Error('There is nothing to send.');
};

const coerceTextOutput = (output: any): string => {
    if (typeof output === 'string') return output.trim();
    if (Array.isArray(output)) {
        const parts = output.map((item) => {
            if (typeof item === 'string') return item;
            if (item && typeof item === 'object') {
                if (typeof (item as any).text === 'string') return (item as any).text;
                if (typeof (item as any).content === 'string') return (item as any).content;
            }
            return '';
        }).filter(Boolean);
        return parts.join('').trim();
    }
    if (output && typeof output === 'object') {
        if (typeof (output as any).text === 'string') return (output as any).text.trim();
        if (typeof (output as any).output === 'string') return (output as any).output.trim();
        if (typeof (output as any).content === 'string') return (output as any).content.trim();
        if (Array.isArray((output as any).output)) {
            return coerceTextOutput((output as any).output);
        }
        if (Array.isArray((output as any).content)) {
            return coerceTextOutput((output as any).content);
        }
    }
    return '';
};

/** One request: the model's own names for the instructions and the limits (a name it does not know is ignored). */
export const generateTextWithGemini3ProReplicate = async (
    prompt: string,
    opts?: { systemPrompt?: string; temperature?: number; maxTokens?: number }
): Promise<string> => {
    const systemPrompt = opts?.systemPrompt?.trim();
    const output = await runReplicate(MODELS.GEMINI_3_PRO_TEXT, {
        prompt,
        ...(systemPrompt ? { system_instruction: systemPrompt } : {}),
        ...(opts?.temperature !== undefined ? { temperature: opts.temperature } : {}),
        ...(opts?.maxTokens !== undefined ? { max_output_tokens: opts.maxTokens } : {}),
    });
    const text = coerceTextOutput(output);
    if (!text) throw new Error('The AI gave an empty answer. Try again.');
    return text;
};

export const generateImageWithRunwayGen4Turbo = async (
    prompt: string,
    aspectRatio: string = '16:9'
): Promise<MediaItem> => {
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const payloads = [
        { prompt, aspect_ratio: normalizedRatio },
        { prompt, aspectRatio: normalizedRatio },
        { text: prompt, aspect_ratio: normalizedRatio },
        { input: prompt, aspect_ratio: normalizedRatio },
        { prompt },
    ];

    const imageUrl = await runFirstAccepted(MODELS.RUNWAY_GEN4_TURBO, payloads, fileOf({ forceDownload: true }));
    const item: MediaItem = {
        id: `gen4-turbo-${Date.now()}`,
        name: `gen4_turbo_${prompt.slice(0, 15)}.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.RUNWAY_GEN4_TURBO,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Runway Gen-4 Turbo',
    });
    return item;
};

/** Twice the frames per second of the clip. */
export const interpolateVideoWithRife = async (video: { base64: string; mimeType: string }): Promise<MediaItem> => {
    const url = await runReplicate(MODELS.RIFE, { video: `data:${video.mimeType};base64,${video.base64}`, interpolation_factor: 2 }, fileOf({ forceDownload: true }));
    recordUsage({
        provider: 'replicate',
        model: normalizeReplicateModelForUsage(MODELS.RIFE),
        kind: 'video',
        units: 1,
        unitLabel: 'clip',
        note: 'RIFE interpolation',
    });
    return { id: `rife-${Date.now()}`, name: `rife_${Date.now()}.mp4`, type: 'video', url, source: 'generated' };
};

export const generateImageWithFlux = async (
    prompt: string,
    aspectRatio: string = "16:9",
    opts?: { loraUrl?: string; loraScale?: number }
): Promise<MediaItem> => {
    const normalizedRatio = normalizeAspectRatio(aspectRatio);

    // Flux Pro inputs
    const payload: Record<string, any> = {
        prompt,
        aspect_ratio: normalizedRatio,
        safety_tolerance: 5,
        output_format: "jpg",
    };
    if (opts?.loraUrl) {
        payload.lora = opts.loraUrl;
    }
    if (typeof opts?.loraScale === 'number') {
        payload.lora_scale = opts.loraScale;
    }
    const imageUrl = await runReplicate(MODELS.FLUX_PRO, payload, fileOf());

    const item: MediaItem = {
        id: `flux-${Date.now()}`,
        name: `flux_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.FLUX_PRO,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Flux image generation',
    });
    return item;
};

export const generateImageWithFluxKlein = async (
    prompt: string,
    aspectRatio: string = "16:9",
    image?: { base64: string; mimeType: string },
    opts?: { loraUrl?: string; loraScale?: number }
): Promise<MediaItem> => {
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const dataUri = image
        ? (image.base64.startsWith('data:')
            ? image.base64
            : `data:${image.mimeType};base64,${image.base64}`)
        : undefined;

    const basePayload: Record<string, any> = {
        prompt,
        aspect_ratio: normalizedRatio,
        output_format: "jpg",
    };
    if (opts?.loraUrl) {
        basePayload.lora = opts.loraUrl;
    }
    if (typeof opts?.loraScale === 'number') {
        basePayload.lora_scale = opts.loraScale;
    }
    const initialPayload = dataUri ? { ...basePayload, image: dataUri } : basePayload;

    const { width, height } = aspectRatioToSize(aspectRatio, 1024);
    const fallbackPayload: Record<string, any> = {
        prompt,
        width,
        height,
        output_format: "jpg",
    };
    if (opts?.loraUrl) {
        fallbackPayload.lora = opts.loraUrl;
    }
    if (typeof opts?.loraScale === 'number') {
        fallbackPayload.lora_scale = opts.loraScale;
    }
    if (dataUri) fallbackPayload.image = dataUri;
    const imageUrl = await runFirstAccepted(MODELS.FLUX_2_KLEIN_9B_BASE, [initialPayload, fallbackPayload], fileOf());

    const item: MediaItem = {
        id: `flux-klein-${Date.now()}`,
        name: `flux_klein_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.FLUX_2_KLEIN_9B_BASE,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Flux 2 Klein generation',
        listed: listedImages('flux-klein', { images: image ? 1 : 0 }),
    });
    return item;
};

export const generateImageWithFlux2Turbo = async (
    prompt: string,
    aspectRatio: string = "16:9",
    image?: { base64: string; mimeType: string },
    opts?: { loraUrl?: string; loraScale?: number }
): Promise<MediaItem> => {
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const dataUri = image
        ? (image.base64.startsWith('data:')
            ? image.base64
            : `data:${image.mimeType};base64,${image.base64}`)
        : undefined;

    const basePayload: Record<string, any> = {
        prompt,
        aspect_ratio: normalizedRatio,
        output_format: "jpg",
    };
    if (opts?.loraUrl) {
        basePayload.lora = opts.loraUrl;
    }
    if (typeof opts?.loraScale === 'number') {
        basePayload.lora_scale = opts.loraScale;
    }
    const initialPayload = dataUri ? { ...basePayload, image: dataUri } : basePayload;

    const { width, height } = aspectRatioToSize(aspectRatio, 1024);
    const fallbackPayload: Record<string, any> = {
        prompt,
        width,
        height,
        output_format: "jpg",
    };
    if (opts?.loraUrl) {
        fallbackPayload.lora = opts.loraUrl;
    }
    if (typeof opts?.loraScale === 'number') {
        fallbackPayload.lora_scale = opts.loraScale;
    }
    if (dataUri) fallbackPayload.image = dataUri;
    const imageUrl = await runFirstAccepted(MODELS.FLUX_2_TURBO, [initialPayload, fallbackPayload], fileOf());

    const item: MediaItem = {
        id: `flux-2-turbo-${Date.now()}`,
        name: `flux_2_turbo_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.FLUX_2_TURBO,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Flux 2 Turbo generation',
    });
    return item;
};

export const generateImageWithZTurbo = async (
    prompt: string,
    aspectRatio: string = "16:9",
    opts?: { loraUrl?: string; loraScale?: number }
): Promise<MediaItem> => {
    // Uses prunaai/z-image-turbo
    // This model is incredibly fast (Lightning/Turbo)
    const { width, height } = aspectRatioToSize(aspectRatio, 1024);
    const loraValues = parseLoraValues(opts);
    const basePayload: Record<string, any> = {
        prompt,
        num_inference_steps: 8,
        guidance_scale: 0,
        output_format: "jpg",
        output_quality: 95,
    };
    if (loraValues) {
        basePayload.lora_weights = loraValues.loraWeights;
        basePayload.lora_scales = loraValues.loraScales;
    }
    const modelId = loraValues ? MODELS.Z_IMAGE_TURBO_LORA : MODELS.Z_IMAGE_TURBO;

    const imageUrl = await runFirstAccepted(modelId, [{ ...basePayload, width, height }, basePayload], fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `z-turbo-${Date.now()}`,
        name: `turbo_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: modelId,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: loraValues ? 'Z-Turbo LoRA image generation' : 'Z-Turbo image generation',
    });
    return item;
};

export const generateImageWithZImage = async (
    prompt: string,
    aspectRatio: string = "16:9",
    opts?: { loraUrl?: string; loraScale?: number }
): Promise<MediaItem> => {
    // Uses prunaai/z-image (base)
    const { width, height } = aspectRatioToSize(aspectRatio, 1024);
    const loraValues = parseLoraValues(opts);
    const modelId = loraValues ? MODELS.Z_IMAGE_TURBO_LORA : MODELS.Z_IMAGE;
    const basePayload: Record<string, any> = {
        prompt,
        output_format: "jpg",
        output_quality: 95,
    };
    if (loraValues) {
        basePayload.lora_weights = loraValues.loraWeights;
        basePayload.lora_scales = loraValues.loraScales;
    }

    let imageUrl: string;
    try {
        imageUrl = await runFirstAccepted(modelId, [{ ...basePayload, width, height }, basePayload], fileOf({ forceDownload: true }));
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (msg.includes('404')) {
            throw new Error('Z-Image API endpoint not found. Open the Replicate model page and copy the Version ID, then provide it so we can set `prunaai/z-image:<version>`.');
        }
        throw error;
    }

    const item: MediaItem = {
        id: `z-image-${Date.now()}`,
        name: `z_image_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: modelId,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: loraValues ? 'Z-Image LoRA generation' : 'Z-Image generation',
    });
    return item;
};

export const generateImageWithZTurboImg2Img = async (
    prompt: string,
    aspectRatio: string = "16:9",
    image?: { base64: string; mimeType: string },
    opts?: { loraUrl?: string; loraScale?: number }
): Promise<MediaItem> => {
    if (!image) {
        throw new Error('Z-Image Turbo Img2Img requires a reference image.');
    }
    const dataUri = image.base64.startsWith('data:')
        ? image.base64
        : `data:${image.mimeType};base64,${image.base64}`;
    const { width, height } = aspectRatioToSize(aspectRatio, 1024);
    const loraValues = parseLoraValues(opts);
    const basePayload: Record<string, any> = {
        prompt,
        image: dataUri,
        num_inference_steps: 8,
        guidance_scale: 0,
        output_format: "jpg",
        output_quality: 95,
    };
    if (loraValues) {
        basePayload.lora_weights = loraValues.loraWeights;
        basePayload.lora_scales = loraValues.loraScales;
    }

    const imageUrl = await runFirstAccepted(MODELS.Z_IMAGE_TURBO_IMG2IMG, [{ ...basePayload, width, height }, basePayload], fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `z-turbo-img2img-${Date.now()}`,
        name: `turbo_img2img_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.Z_IMAGE_TURBO_IMG2IMG,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: loraValues ? 'Z-Image Turbo Img2Img LoRA generation' : 'Z-Image Turbo Img2Img generation',
    });
    return item;
};

export const generateImageWithGptImage15 = async (
    prompt: string,
    aspectRatio: string = "16:9",
    referenceImages?: { base64: string; mimeType: string }[]
): Promise<MediaItem> => {
    const { width, height } = aspectRatioToSize(aspectRatio, 1024);
    const imageInput = referenceImages && referenceImages.length > 0
        ? referenceImages.map((img) => `data:${img.mimeType};base64,${img.base64}`)
        : null;
    const size = `${width}x${height}`;
    const [all, first] = imageInput ? [{ image_input: imageInput }, { image: imageInput[0] }] : [{}, {}];
    const imageUrl = await runFirstAccepted(MODELS.GPT_IMAGE_1_5, [
        { prompt, width, height, ...all },
        ...(imageInput ? [{ prompt, width, height, ...first }] : []),
        { prompt, size, ...all },
        ...(imageInput ? [{ prompt, size, ...first }] : []),
    ], fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `gpt-image-1.5-${Date.now()}`,
        name: `gpt_image_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.GPT_IMAGE_1_5,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'GPT Image 1.5 generation',
    });
    return item;
};

/** Nano Banana Pro (Gemini 3 Pro Image) on Replicate: one call, exactly what was asked. */
export const generateImageWithNanoBananaPro = async (
    prompt: string,
    aspectRatio: string = "16:9",
    imageSize: string = "1K",
    referenceImages?: { base64: string; mimeType: string }[]
): Promise<MediaItem> => {
    const input = buildNanoBananaProReplicateInput(prompt, normalizeAspectRatio(aspectRatio), imageSize, referenceImages);
    const imageUrl = await runReplicate(MODELS.NANO_BANANA_PRO, input, fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `nano-banana-${Date.now()}`,
        name: `nano_banana_${prompt.slice(0, 15)}.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.NANO_BANANA_PRO,
        kind: 'image',
        // Replicate bills 4K at twice the 1K/2K price.
        units: input.resolution === '4K' ? 2 : 1,
        unitLabel: 'image',
        note: `Nano Banana Pro image generation (Replicate, ${String(input.resolution)})`,
        listed: listedImages('nano-banana-pro', { imageSize: input.resolution as '1K' | '2K' | '4K' }),
    });
    return item;
};

/** Gemini 3 Pro Image through Replicate is Nano Banana Pro (google/gemini-3-pro there is a text model). */
export const generateImageWithGemini3ProReplicate = generateImageWithNanoBananaPro;

export const generateImageWithQwenImage = async (
    prompt: string,
    aspectRatio: string = "16:9",
    image?: { base64: string; mimeType: string }
): Promise<MediaItem> => {
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const dataUri = image
        ? (image.base64.startsWith('data:')
            ? image.base64
            : `data:${image.mimeType};base64,${image.base64}`)
        : undefined;

    const inputPayload: Record<string, any> = {
        prompt,
        aspect_ratio: normalizedRatio,
        go_fast: true,
        output_format: "webp",
        output_quality: 95,
    };

    if (dataUri) {
        inputPayload.image = dataUri;
    }

    const imageUrl = await runReplicate(MODELS.QWEN_IMAGE_2512, inputPayload, fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `qwen-2512-${Date.now()}`,
        name: `qwen_2512_${prompt.slice(0, 15)}.webp`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.QWEN_IMAGE_2512,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Qwen image generation',
    });
    return item;
};

export const generateImageWithSeedream = async (
    prompt: string,
    aspectRatio: string = "16:9",
    size: '2K' | '4K' = '2K'
): Promise<MediaItem> => {
    const normalizedSize = size === '4K' ? '4K' : '2K';
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const imageUrl = await runReplicate(MODELS.SEEDREAM_45, {
        prompt,
        size: normalizedSize,
        aspect_ratio: normalizedRatio,
        max_images: 1,
        sequential_image_generation: "disabled"
    }, fileOf());

    const item: MediaItem = {
        id: `seedream-${Date.now()}`,
        name: `seedream_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.SEEDREAM_45,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Seedream image generation',
    });
    return item;
};

export const generateImageWithSeedreamReferences = async (
    prompt: string,
    referenceImages: { base64: string; mimeType: string }[],
    aspectRatio: string = "16:9",
    size: '2K' | '4K' = '2K'
): Promise<MediaItem> => {
    const normalizedSize = size === '4K' ? '4K' : '2K';
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const imageInput = referenceImages.map((img) => `data:${img.mimeType};base64,${img.base64}`);
    const imageUrl = await runReplicate(MODELS.SEEDREAM_45, {
        prompt,
        size: normalizedSize,
        aspect_ratio: normalizedRatio,
        max_images: 1,
        sequential_image_generation: "disabled",
        image_input: imageInput
    }, fileOf());

    const item: MediaItem = {
        id: `seedream-ref-${Date.now()}`,
        name: `seedream_ref_${prompt.slice(0, 15)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.SEEDREAM_45,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'Seedream reference image generation',
    });
    return item;
};

export const generateImageWithWan27ImagePro = async (
    prompt: string,
    aspectRatio: string = "16:9",
    size: '1K' | '2K' | '4K' = '1K',
    referenceImages?: { base64: string; mimeType: string }[],
    opts?: {
        thinkingMode?: boolean;
        seed?: number;
        numOutputs?: number;
        imageSetMode?: boolean;
    }
): Promise<MediaItem> => {
    const references = Array.isArray(referenceImages)
        ? referenceImages.filter((image) => !!image?.base64).slice(0, 9)
        : [];
    const hasReferences = references.length > 0;
    const input: Record<string, any> = {
        prompt,
        size: mapWan27ImageSize(aspectRatio, size, { hasReferences }),
        num_outputs: Math.max(1, Math.round(opts?.numOutputs || 1)),
    };

    if (hasReferences) {
        input.images = references.map((image) => toReplicateDataUri(image));
    }

    const thinkingMode = typeof opts?.thinkingMode === 'boolean' ? opts.thinkingMode : !hasReferences;
    if (thinkingMode) {
        input.thinking_mode = true;
    }
    if (typeof opts?.imageSetMode === 'boolean') {
        input.image_set_mode = opts.imageSetMode;
    }
    if (typeof opts?.seed === 'number' && Number.isFinite(opts.seed)) {
        input.seed = Math.round(opts.seed);
    }

    const imageUrl = await runReplicate(MODELS.WAN_2_7_IMAGE_PRO, input, fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `wan27-image-pro-${Date.now()}`,
        name: `wan27_image_pro_${prompt.slice(0, 15) || 'image'}.webp`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.WAN_2_7_IMAGE_PRO,
        kind: hasReferences ? 'edit' : 'image',
        units: 1,
        unitLabel: 'image',
        note: hasReferences ? 'Wan 2.7 Image Pro edit' : 'Wan 2.7 Image Pro generation',
    });
    return item;
};

export const inpaintWithNanoBanana = async (
    prompt: string,
    maskedImageDataUrl: string,
    resolution: '1K' | '2K' | '4K' = '2K'
): Promise<MediaItem> => {
    const imageUrl = await runReplicate(MODELS.NANO_BANANA_PRO, {
        prompt,
        image_input: [maskedImageDataUrl],
        aspect_ratio: 'match_input_image',
        resolution,
        output_format: 'png',
        safety_filter_level: 'block_only_high'
    }, fileOf());
    const item: MediaItem = {
        id: `nano-banana-${Date.now()}`,
        name: `nano_banana_${prompt.slice(0, 15)}.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.NANO_BANANA_PRO,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Nano Banana inpaint',
        listed: listedImages('nano-banana-pro', { imageSize: resolution }),
    });
    return item;
};

export const inpaintWithFlux2Pro = async (
    prompt: string,
    maskedImageDataUrl: string,
    resolution: 'match_input_image' | '0.5 MP' | '1 MP' | '2 MP' | '4 MP' = 'match_input_image'
): Promise<MediaItem> => {
    const imageUrl = await runReplicate(MODELS.FLUX_2_PRO, {
        prompt,
        input_images: [maskedImageDataUrl],
        aspect_ratio: 'match_input_image',
        resolution,
        output_format: 'png',
        safety_tolerance: 2
    }, fileOf());
    const item: MediaItem = {
        id: `flux2-pro-${Date.now()}`,
        name: `flux2_inpaint_${prompt.slice(0, 15)}.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.FLUX_2_PRO,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Flux 2 Pro inpaint',
    });
    return item;
};

export const inpaintWithZTurboInpaint = async (
    prompt: string,
    maskedImageDataUrl: string
): Promise<MediaItem> => {
    const imageUrl = await runReplicate(MODELS.Z_IMAGE_TURBO_INPAINT, {
        prompt,
        image: maskedImageDataUrl,
        output_format: 'png',
    }, fileOf({ forceDownload: true }));
    const item: MediaItem = {
        id: `z-turbo-inpaint-${Date.now()}`,
        name: `z_turbo_inpaint_${prompt.slice(0, 15)}.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.Z_IMAGE_TURBO_INPAINT,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Z-Image Turbo inpaint',
    });
    return item;
};

export const upscaleImage = async (
    image: { base64: string, mimeType: string },
    opts?: UpscaleOptions
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const output = await runReplicate(MODELS.REAL_ESRGAN, { image: dataUri, ...upscaleInput(MODELS.REAL_ESRGAN, opts) }, fileOf());
    if (!output) throw new Error('Real-ESRGAN upscale failed.');

    const item: MediaItem = {
        id: `upscale-${Date.now()}`,
        name: `upscaled_image.png`,
        type: 'image',
        url: output, // Replicate URL
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.REAL_ESRGAN,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Image upscale',
    });
    return item;
};

export const upscaleImageWithCrystal = async (
    image: { base64: string; mimeType: string },
    opts?: UpscaleOptions
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const imageUrl = await runReplicate(MODELS.CRYSTAL_UPSCALER, { image: dataUri, ...upscaleInput(MODELS.CRYSTAL_UPSCALER, opts) }, fileOf({ forceDownload: true }));
    const item: MediaItem = {
        id: `crystal-upscale-${Date.now()}`,
        name: `crystal_upscaled.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.CRYSTAL_UPSCALER,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Crystal image upscale',
        listed: listedUpscale(MODELS.CRYSTAL_UPSCALER, opts?.output ?? await measureMedia(imageUrl, 'image')),
    });
    return item;
};

export const upscaleImageWithClarity = async (
    image: { base64: string; mimeType: string },
    opts?: UpscaleOptions
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const imageUrl = await runReplicate(MODELS.CLARITY_UPSCALER, { image: dataUri, ...upscaleInput(MODELS.CLARITY_UPSCALER, opts) }, fileOf({ forceDownload: true }));
    const item: MediaItem = {
        id: `clarity-upscale-${Date.now()}`,
        name: `clarity_upscaled.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.CLARITY_UPSCALER,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Clarity image upscale',
    });
    return item;
};

export const upscaleImageWithTopaz = async (
    image: { base64: string; mimeType: string },
    opts?: UpscaleOptions
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const imageUrl = await runReplicate(MODELS.TOPAZ_UPSCALER, { image: dataUri, ...upscaleInput(MODELS.TOPAZ_UPSCALER, opts) }, fileOf({ forceDownload: true }));
    const item: MediaItem = {
        id: `topaz-upscale-${Date.now()}`,
        name: `topaz_upscaled.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.TOPAZ_UPSCALER,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Topaz image upscale',
        listed: listedUpscale(MODELS.TOPAZ_UPSCALER, opts?.output ?? await measureMedia(imageUrl, 'image')),
    });
    return item;
};

/** The seconds the Upscale window priced, so a rate the user typed gives the amount it showed (#75). */
const pricedSeconds = (opts?: UpscaleOptions) => (opts?.output ? Math.max(1, Math.ceil(opts.output.seconds)) : undefined);

export const upscaleVideoWithCrystal = async (
    video: { base64: string; mimeType: string },
    opts?: UpscaleOptions
): Promise<MediaItem> => {
    const dataUri = `data:${video.mimeType};base64,${video.base64}`;
    const videoUrl = await runReplicate(MODELS.CRYSTAL_VIDEO_UPSCALER, { video: dataUri, ...upscaleInput(MODELS.CRYSTAL_VIDEO_UPSCALER, opts) }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    const item: MediaItem = {
        id: `crystal-video-upscale-${Date.now()}`,
        name: `crystal_video_upscaled.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.CRYSTAL_VIDEO_UPSCALER,
        kind: 'edit',
        units: pricedSeconds(opts) ?? (duration || 5),
        unitLabel: 'second',
        note: 'Crystal video upscale',
        listed: listedUpscale(MODELS.CRYSTAL_VIDEO_UPSCALER, opts?.output ?? (opts?.fps ? await measureMedia(videoUrl, 'video', opts.fps) : null)),
    });
    return item;
};

export const upscaleVideoWithTopaz = async (
    video: { base64: string; mimeType: string },
    opts?: UpscaleOptions
): Promise<MediaItem> => {
    const dataUri = `data:${video.mimeType};base64,${video.base64}`;
    const videoUrl = await runReplicate(MODELS.TOPAZ_VIDEO_UPSCALER, { video: dataUri, ...upscaleInput(MODELS.TOPAZ_VIDEO_UPSCALER, opts) }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    const item: MediaItem = {
        id: `topaz-video-upscale-${Date.now()}`,
        name: `topaz_video_upscaled.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.TOPAZ_VIDEO_UPSCALER,
        kind: 'edit',
        units: pricedSeconds(opts) ?? (duration || 5),
        unitLabel: 'second',
        note: 'Topaz video upscale',
        listed: listedUpscale(MODELS.TOPAZ_VIDEO_UPSCALER, opts?.output ?? await measureMedia(videoUrl, 'video', topazVideoFps(opts?.fps))),
    });
    return item;
};

export const editImageWithFlux = async (prompt: string, image: { base64: string, mimeType: string }, mask?: { base64: string, mimeType: string }): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const maskUri = mask ? `data:${mask.mimeType};base64,${mask.base64}` : undefined;

    // Flux Fill parameters
    const inputPayload: any = {
        image: dataUri,
        prompt: prompt,
        guidance: 30, // Higher guidance for editing usually
        output_format: "jpg"
    };

    if (maskUri) {
        inputPayload.mask = maskUri;
    }

    const imageUrl = await runReplicate(MODELS.FLUX_FILL, inputPayload, fileOf());

    const item: MediaItem = {
        id: `flux-edit-${Date.now()}`,
        name: `edit_${prompt.slice(0, 10)}.jpg`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.FLUX_FILL,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Flux edit',
    });
    return item;
};

export const editImageWithQwen = async (
    prompt: string,
    image: { base64: string; mimeType: string },
    opts?: {
        aspectRatio?: string;
        goFast?: boolean;
        outputFormat?: 'webp' | 'jpg' | 'png';
        outputQuality?: number;
        extraImages?: { base64: string; mimeType: string }[];
    }
): Promise<MediaItem> => {
    const allImages = [image, ...(opts?.extraImages || [])];
    const dataUris = allImages.map((img) =>
        img.base64.startsWith('data:')
            ? img.base64
            : `data:${img.mimeType};base64,${img.base64}`
    );

    const imageUrl = await runReplicate(MODELS.QWEN_IMAGE_EDIT, {
        prompt,
        image: dataUris,
        aspect_ratio: opts?.aspectRatio || 'match_input_image',
        go_fast: opts?.goFast ?? true,
        output_format: opts?.outputFormat || 'webp',
        output_quality: opts?.outputQuality ?? 95,
    }, fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `qwen-edit-${Date.now()}`,
        name: `qwen_edit_${prompt.slice(0, 10)}.webp`,
        type: 'image',
        url: imageUrl,
        source: 'generated'
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.QWEN_IMAGE_EDIT,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'Qwen image edit',
    });
    return item;
};

export const editImageWithFireRed = async (
    prompt: string,
    images: { base64: string; mimeType: string }[],
    opts?: {
        aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | 'match_input_image';
        goFast?: boolean;
        outputFormat?: 'webp' | 'jpg' | 'png';
        outputQuality?: number;
        trueCfgScale?: number;
        numInferenceSteps?: number;
        seed?: number;
    }
): Promise<MediaItem> => {
    if (!images.length) {
        throw new Error('FireRed Edit requires at least one reference image.');
    }

    const dataUris = images.map((img) =>
        img.base64.startsWith('data:')
            ? img.base64
            : `data:${img.mimeType};base64,${img.base64}`
    );

    const imageUrl = await runReplicate(MODELS.FIRERED_IMAGE_EDIT, {
        prompt,
        image: dataUris,
        aspect_ratio: opts?.aspectRatio || 'match_input_image',
        go_fast: opts?.goFast ?? true,
        output_format: opts?.outputFormat || 'webp',
        output_quality: opts?.outputQuality ?? 95,
        true_cfg_scale: opts?.trueCfgScale ?? 4,
        num_inference_steps: opts?.numInferenceSteps ?? 40,
        seed: opts?.seed,
    }, fileOf({ forceDownload: true }));

    const item: MediaItem = {
        id: `firered-edit-${Date.now()}`,
        name: `firered_edit_${prompt.slice(0, 10)}.webp`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.FIRERED_IMAGE_EDIT,
        kind: 'edit',
        units: 1,
        unitLabel: 'image',
        note: 'FireRed image edit',
    });
    return item;
};

export const relightImageWithReplicate = async (
    prompt: string,
    image: { base64: string; mimeType: string },
    opts?: { aspectRatio?: string }
): Promise<MediaItem> => {
    const item = await editImageWithQwen(prompt, image, {
        aspectRatio: opts?.aspectRatio || 'match_input_image',
        outputFormat: 'png',
        outputQuality: 95,
        goFast: true,
    });
    return {
        ...item,
        name: `relight_${Date.now()}.png`,
    };
};

export const editImageWithQwenMultiAngle = async (
    prompt: string,
    image: { base64: string; mimeType: string },
    opts?: { numOutputs?: number }
): Promise<MediaItem[]> => {
    const dataUri = image.base64.startsWith('data:')
        ? image.base64
        : `data:${image.mimeType};base64,${image.base64}`;
    const input: Record<string, any> = {
        prompt,
        image: dataUri,
    };
    if (opts?.numOutputs) {
        input.num_outputs = opts.numOutputs;
    }

    const displayUrls = await runReplicate(MODELS.QWEN_EDIT_MULTIANGLE, input, (output) => {
        const urls = normalizeImageUrls(output);
        const all = urls.length ? urls : [pickBestImageUrl(output)].filter(Boolean);
        if (!all.length) throw new Error('Qwen multi-angle returned no images.');
        return Promise.all(Array.from(new Set(all)).map((url) => ensureDisplayableImageUrl(url, { forceDownload: true })));
    });

    recordUsage({
        provider: 'replicate',
        model: MODELS.QWEN_EDIT_MULTIANGLE,
        kind: 'edit',
        units: displayUrls.length || 1,
        unitLabel: 'image',
        note: 'Qwen multi-angle edit',
    });

    return displayUrls.map((url, index) => ({
        id: `qwen-multi-${Date.now()}-${index}`,
        name: `qwen_multi_${prompt.slice(0, 10)}_${index + 1}.png`,
        type: 'image',
        url,
        source: 'generated'
    }));
};

export const generateVideoWithVeoReplicate = async (
    prompt: string,
    aspectRatio: string = '16:9',
    model: string = 'veo-3.1-fast-generate-preview',
    referenceImage?: { base64: string; mimeType: string },
    onProgress?: (message: string) => void
): Promise<MediaItem> => {
    const normalizedRatio = normalizeAspectRatio(aspectRatio);
    const imageUri = referenceImage ? `data:${referenceImage.mimeType};base64,${referenceImage.base64}` : undefined;
    const modelId = model.includes('fast') ? MODELS.VEO_3_1_FAST : MODELS.VEO_3_1;
    const basePayload: Record<string, any> = {
        prompt,
        aspect_ratio: normalizedRatio,
        resolution: '720p',
    };
    if (imageUri) {
        basePayload.image = imageUri;
    }

    onProgress?.('Starting Veo on Replicate...');
    const videoUrl = await runFirstAccepted(modelId, [basePayload, { prompt, ...(imageUri ? { image: imageUri } : {}) }], fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    recordUsage({
        provider: 'replicate',
        model: modelId,
        kind: 'video',
        units: duration || 5,
        unitLabel: 'second',
        note: 'Veo video generation (Replicate)',
    });

    return {
        id: `veo-${Date.now()}`,
        name: `veo_video_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithWanI2V = async (
    prompt: string,
    image: { base64: string; mimeType: string },
    opts?: { resolution?: '480p' | '720p'; numFrames?: number; fps?: number; interpolate?: boolean }
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const videoUrl = await runReplicate(MODELS.WAN_2_2_I2V_FAST, {
        prompt,
        image: dataUri,
        resolution: opts?.resolution || '720p',
        num_frames: opts?.numFrames || 81,
        frames_per_second: opts?.fps || 16,
        interpolate_output: opts?.interpolate || false,
    }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.WAN_2_2_I2V_FAST,
        kind: 'video',
        units: duration || 5,
        unitLabel: 'second',
        note: 'Wan I2V',
    });

    return {
        id: `wan-${Date.now()}`,
        name: `wan_video_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithSeedance = async (
    prompt: string,
    image?: { base64: string; mimeType: string }
): Promise<MediaItem> => {
    const imageUri = image ? `data:${image.mimeType};base64,${image.base64}` : undefined;
    const input: Record<string, any> = { prompt };
    if (imageUri) {
        input.image = imageUri;
    }

    const videoUrl = await runReplicate(MODELS.SEEDANCE_1_5_PRO, input, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.SEEDANCE_1_5_PRO,
        kind: 'video',
        units: duration || 5,
        unitLabel: 'second',
        note: 'Seedance video',
    });

    return {
        id: `seedance-${Date.now()}`,
        name: `seedance_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithKling26 = async (
    prompt: string,
    opts?: {
        startImage?: { base64: string; mimeType: string };
        aspectRatio?: '16:9' | '9:16' | '1:1';
        duration?: 5 | 10;
        negativePrompt?: string;
        generateAudio?: boolean;
    }
): Promise<MediaItem> => {
    const startImageUri = opts?.startImage
        ? `data:${opts.startImage.mimeType};base64,${opts.startImage.base64}`
        : undefined;
    const videoUrl = await runReplicate(MODELS.KLING_V2_6, {
        prompt,
        negative_prompt: opts?.negativePrompt || '',
        start_image: startImageUri,
        aspect_ratio: opts?.aspectRatio || '16:9',
        duration: opts?.duration || 5,
        generate_audio: opts?.generateAudio ?? true,
    }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.KLING_V2_6,
        kind: 'video',
        units: duration || 5,
        unitLabel: 'second',
        note: 'Kling 2.6 video',
    });

    return {
        id: `kling-26-${Date.now()}`,
        name: `kling_26_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithKling = async (
    prompt: string,
    image: { base64: string; mimeType: string }
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const videoUrl = await runReplicate(MODELS.KLING_V2_5_TURBO_PRO, {
        prompt,
        image: dataUri,
    }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.KLING_V2_5_TURBO_PRO,
        kind: 'video',
        units: duration || 5,
        unitLabel: 'second',
        note: 'Kling Turbo video',
    });

    return {
        id: `kling-${Date.now()}`,
        name: `kling_video_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithKlingMotionControl = async (
    prompt: string,
    image: { base64: string; mimeType: string },
    video: { base64: string; mimeType: string },
    opts?: { mode?: 'std' | 'pro'; keepOriginalSound?: boolean; characterOrientation?: 'image' | 'video' }
): Promise<MediaItem> => {
    const imageUri = `data:${image.mimeType};base64,${image.base64}`;
    const videoUri = `data:${video.mimeType};base64,${video.base64}`;
    const videoUrl = await runReplicate(MODELS.KLING_V2_6_MOTION_CONTROL, {
        prompt,
        image: imageUri,
        video: videoUri,
        mode: opts?.mode || 'std',
        keep_original_sound: opts?.keepOriginalSound ?? true,
        character_orientation: opts?.characterOrientation || 'image',
    }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 5;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.KLING_V2_6_MOTION_CONTROL,
        kind: 'video',
        units: duration || 5,
        unitLabel: 'second',
        note: 'Kling motion control',
    });

    return {
        id: `kling-motion-${Date.now()}`,
        name: `kling_motion_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateOpenPose = async (
    image: { base64: string; mimeType: string },
    opts?: { includeFace?: boolean; includeHands?: boolean; useOpenpose?: boolean }
): Promise<MediaItem> => {
    const dataUri = `data:${image.mimeType};base64,${image.base64}`;
    const imageUrl = await runReplicate(MODELS.OPENPOSE, {
        image: dataUri,
        use_openpose: opts?.useOpenpose ?? true,
        include_face: opts?.includeFace ?? true,
        include_hands: opts?.includeHands ?? true,
    }, fileOf());

    const item: MediaItem = {
        id: `openpose-${Date.now()}`,
        name: `openpose_${Date.now()}.png`,
        type: 'image',
        url: imageUrl,
        source: 'generated',
    };
    recordUsage({
        provider: 'replicate',
        model: MODELS.OPENPOSE,
        kind: 'image',
        units: 1,
        unitLabel: 'image',
        note: 'OpenPose',
    });
    return item;
};

/** A model whose request is described in `videoModelSpecs.ts`. */
export const generateVideoWithReplicateSchema = async (
    modelId: string,
    prompt: string,
    opts?: Omit<SchemaVideoOptions, 'imageUrl' | 'endImageUrl'> & { image?: { base64: string; mimeType: string }; endImage?: { base64: string; mimeType: string } }
): Promise<MediaItem> => {
    const spec = videoModelSpec(modelId);
    if (spec?.host !== 'replicate' || !spec.request) throw new Error(`Replicate does not host ${modelId}. Nothing was sent.`);
    const uri = (image?: { base64: string; mimeType: string }) => (image?.base64 ? `data:${image.mimeType};base64,${image.base64}` : undefined);
    const { image, endImage, ...options } = opts ?? {};
    const imageUrl = uri(image);
    const model = schemaVideoPath(spec, spec.request.paths, Boolean(imageUrl));
    const { input, duration: asked } = buildSchemaVideoInput(spec, prompt, { ...options, imageUrl, endImageUrl: uri(endImage) });
    const url = await runReplicate(model, input, fileOf({ forceDownload: true }));
    const duration = await getVideoDuration(url).catch(() => asked);
    recordUsage({ provider: 'replicate', model, kind: 'video', units: duration || asked, unitLabel: 'second', note: spec.label });
    return { id: `${spec.id}-${Date.now()}`, name: `${spec.id.replace(/[^a-z0-9]+/gi, '_')}_${prompt.slice(0, 15) || 'clip'}.mp4`, type: 'video', url, source: 'generated', generatedBy: spec.label, prompt, duration };
};

export const generateVideoWithLtx = async (
    prompt: string,
    opts?: {
        image?: { base64: string; mimeType: string };
        duration?: 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20;
        resolution?: '1080p' | '2k' | '4k';
        generateAudio?: boolean;
    }
): Promise<MediaItem> => {
    const dataUri = opts?.image ? `data:${opts.image.mimeType};base64,${opts.image.base64}` : undefined;
    const videoUrl = await runReplicate(MODELS.LTX_2_FAST, {
        prompt,
        image: dataUri,
        duration: opts?.duration || 6,
        resolution: opts?.resolution || '1080p',
        generate_audio: opts?.generateAudio ?? true,
    }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch (e) {
        duration = 6;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.LTX_2_FAST,
        kind: 'video',
        units: duration || 6,
        unitLabel: 'second',
        note: 'LTX video',
    });

    return {
        id: `ltx-${Date.now()}`,
        name: `ltx_video_${prompt.slice(0, 15)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithLtx23Fast = async (
    prompt: string,
    opts?: {
        image?: { base64: string; mimeType: string };
        lastFrameImage?: { base64: string; mimeType: string };
        aspectRatio?: '16:9' | '9:16';
        duration?: 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20;
        resolution?: '1080p' | '2k' | '4k';
        fps?: 24 | 25 | 48 | 50;
        loop?: boolean;
        seed?: number;
    }
): Promise<MediaItem> => {
    const imageUri = opts?.image ? `data:${opts.image.mimeType};base64,${opts.image.base64}` : undefined;
    const lastFrameUri = opts?.lastFrameImage ? `data:${opts.lastFrameImage.mimeType};base64,${opts.lastFrameImage.base64}` : undefined;
    const videoUrl = await runReplicate(MODELS.LTX_2_3_FAST, {
        prompt,
        image: imageUri,
        last_frame_image: lastFrameUri,
        aspect_ratio: opts?.aspectRatio || '16:9',
        duration: opts?.duration || 6,
        resolution: opts?.resolution || '1080p',
        fps: opts?.fps || 24,
        loop: opts?.loop ?? false,
        seed: opts?.seed,
    }, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch {
        duration = opts?.duration || 6;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.LTX_2_3_FAST,
        kind: 'video',
        units: duration || opts?.duration || 6,
        unitLabel: 'second',
        note: 'LTX 2.3 Fast video',
    });

    return {
        id: `ltx23-fast-${Date.now()}`,
        name: `ltx23_fast_${prompt.slice(0, 18)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithLtx23Pro = async (
    prompt: string,
    opts?: {
        image?: { base64: string; mimeType: string };
        lastFrameImage?: { base64: string; mimeType: string };
        audio?: { base64: string; mimeType: string };
        task?: 'text_to_video' | 'image_to_video' | 'audio_to_video';
        aspectRatio?: '16:9' | '9:16';
        duration?: 6 | 8 | 10;
        resolution?: '1080p' | '2k' | '4k';
        fps?: 24 | 25 | 48 | 50;
        cameraMotion?: 'none' | 'low' | 'medium' | 'high';
        generateAudio?: boolean;
        seed?: number;
    }
): Promise<MediaItem> => {
    const imageUri = opts?.image ? `data:${opts.image.mimeType};base64,${opts.image.base64}` : undefined;
    const lastFrameUri = opts?.lastFrameImage ? `data:${opts.lastFrameImage.mimeType};base64,${opts.lastFrameImage.base64}` : undefined;
    const audioUri = opts?.audio ? `data:${opts.audio.mimeType};base64,${opts.audio.base64}` : undefined;
    const task = opts?.task || (audioUri ? 'audio_to_video' : imageUri ? 'image_to_video' : 'text_to_video');
    if (task === 'audio_to_video' && !audioUri) {
        throw new Error('LTX 2.3 Pro audio-to-video requires an audio track.');
    }
    if (lastFrameUri && !imageUri) {
        throw new Error('LTX 2.3 Pro end-frame guidance requires a start frame.');
    }

    const input: Record<string, any> = {
        task,
        prompt,
        image: imageUri,
        last_frame_image: lastFrameUri,
        audio: audioUri,
        aspect_ratio: opts?.aspectRatio || '16:9',
        duration: opts?.duration || 6,
        resolution: opts?.resolution || '1080p',
        fps: opts?.fps || 24,
        camera_motion: opts?.cameraMotion || 'medium',
        generate_audio: opts?.generateAudio ?? true,
        seed: opts?.seed,
    };

    const videoUrl = await runReplicate(MODELS.LTX_2_3_PRO, input, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch {
        duration = opts?.duration || 6;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.LTX_2_3_PRO,
        kind: 'video',
        units: duration || opts?.duration || 6,
        unitLabel: 'second',
        note: `LTX 2.3 Pro ${task}`,
    });

    return {
        id: `ltx23-pro-${Date.now()}`,
        name: `ltx23_pro_${prompt.slice(0, 18)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithLtxAudioToVideo = async (
    audio: { base64: string; mimeType: string },
    opts?: {
        prompt?: string;
        image?: { base64: string; mimeType: string };
        duration?: 6 | 8 | 10;
        resolution?: '720p' | '1080p' | '1440p' | '2160p';
        seed?: number;
    }
): Promise<MediaItem> => {
    const imageUri = opts?.image ? `data:${opts.image.mimeType};base64,${opts.image.base64}` : undefined;
    const audioUri = `data:${audio.mimeType};base64,${audio.base64}`;
    const input: Record<string, any> = {
        audio: audioUri,
        image: imageUri,
        prompt: opts?.prompt?.trim() || undefined,
        duration: opts?.duration || 6,
        resolution: opts?.resolution || '1080p',
        seed: opts?.seed,
    };
    const videoUrl = await runReplicate(MODELS.LTX_AUDIO_TO_VIDEO, input, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch {
        duration = opts?.duration || 6;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.LTX_AUDIO_TO_VIDEO,
        kind: 'video',
        units: duration || opts?.duration || 6,
        unitLabel: 'second',
        note: 'LTX audio-to-video',
    });

    return {
        id: `ltx-audio-${Date.now()}`,
        name: `ltx_audio_${Date.now()}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const generateVideoWithPVideo = async (
    prompt: string,
    opts?: {
        image?: { base64: string; mimeType: string };
        audio?: { base64: string; mimeType: string };
        duration?: number;
        aspectRatio?: '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '1:1';
        resolution?: '720p' | '1080p';
        fps?: 24 | 48;
        draftMode?: boolean;
        promptUpsampling?: boolean;
        seed?: number;
    }
): Promise<MediaItem> => {
    const imageUri = opts?.image ? `data:${opts.image.mimeType};base64,${opts.image.base64}` : undefined;
    const audioUri = opts?.audio ? `data:${opts.audio.mimeType};base64,${opts.audio.base64}` : undefined;
    const safeDuration = Number.isFinite(opts?.duration) ? Math.max(1, Math.min(10, Math.round(Number(opts?.duration)))) : 5;
    const input: Record<string, any> = {
        prompt,
        image: imageUri,
        audio: audioUri,
        duration: audioUri ? undefined : safeDuration,
        aspect_ratio: opts?.aspectRatio || '16:9',
        resolution: opts?.resolution || '720p',
        fps: opts?.fps || 24,
        draft_mode: opts?.draftMode ?? false,
        prompt_upsampling: opts?.promptUpsampling ?? true,
        seed: opts?.seed,
    };
    const videoUrl = await runReplicate(MODELS.P_VIDEO, input, fileOf({ forceDownload: true }));

    let duration: number | undefined;
    try {
        duration = await getVideoDuration(videoUrl);
    } catch {
        duration = audioUri ? undefined : safeDuration;
    }

    recordUsage({
        provider: 'replicate',
        model: MODELS.P_VIDEO,
        kind: 'video',
        units: duration || safeDuration,
        unitLabel: 'second',
        note: opts?.draftMode ? 'P-Video draft' : 'P-Video',
    });

    return {
        id: `p-video-${Date.now()}`,
        name: `p_video_${prompt.slice(0, 18)}.mp4`,
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

export const FAST_FLUX_TRAINER_MODEL = 'replicate/fast-flux-trainer';
const FAST_FLUX_TRAINER_VERSION = '8b10720c9270af0fce9f3afef0f04077bd7865f2f86608f0f6a0b17f97c8f83f';

export type ReplicateLoraTraining = {
    id: string;
    status?: string;
    destination?: string;
    error?: string;
    output?: any;
    logs?: string;
};

const mapReplicateTraining = (payload: any): ReplicateLoraTraining => ({
    id: payload?.id || '',
    status: payload?.status,
    destination: payload?.destination,
    error: payload?.error,
    output: payload?.output,
    logs: payload?.logs,
});

const requestReplicateTraining = async (
    url: string,
    method: 'GET' | 'POST',
    body?: Record<string, any>,
    sent: Record<string, string> = {},
) => {
    const token = getReplicateKeyOptional();
    if (!token) {
        throw new Error("Replicate API Token is missing. Please add it in settings.");
    }
    const response = await fetch(url, {
        method,
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...sent,
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw httpError(`Replicate training request failed (${response.status}): ${errorText || response.statusText}`, response.status);
    }
    return response.json();
};

export const startFastFluxLoraTraining = async (opts: {
    destination: string;
    inputImagesUrl: string;
    triggerWord: string;
    loraType?: 'subject' | 'style';
}): Promise<ReplicateLoraTraining> => {
    const destination = (opts.destination || '').trim();
    const inputImagesUrl = (opts.inputImagesUrl || '').trim();
    const triggerWord = (opts.triggerWord || '').trim();
    if (!destination) throw new Error('LoRA destination is required (e.g. yourname/my-flux-lora).');
    if (!inputImagesUrl) throw new Error('Input ZIP URL is required.');
    if (!triggerWord) throw new Error('Trigger word is required.');

    const url = `https://api.replicate.com/v1/models/${FAST_FLUX_TRAINER_MODEL}/versions/${FAST_FLUX_TRAINER_VERSION}/trainings`;
    if (!getReplicateKeyOptional()) throw new Error("Replicate API Token is missing. Please add it in settings.");
    assertProviderOn('replicate'); // Settings → Models
    const payload = await submitPaid({ provider: 'replicate', kind: 'other', model: FAST_FLUX_TRAINER_MODEL, label: `Replicate · LoRA training of ${destination}` }, (sent) => requestReplicateTraining(url, 'POST', {
        destination,
        input: {
            input_images: inputImagesUrl,
            trigger_word: triggerWord,
            lora_type: opts.loraType || 'subject',
        },
    }, sent), (made) => ({ taskId: givenTaskId(made?.id), isCollectable: false }));
    return mapReplicateTraining(payload);
};

export const getReplicateTraining = async (trainingId: string, { isEndSeen = true } = {}): Promise<ReplicateLoraTraining> => {
    const id = (trainingId || '').trim();
    if (!id) throw new Error('Training ID is required.');
    const url = `https://api.replicate.com/v1/trainings/${encodeURIComponent(id)}`;
    const payload = await requestReplicateTraining(url, 'GET');
    if (isEndSeen && /^(succeeded|failed|canceled)$/.test(payload?.status)) void uncollectableEnded(id); // the user has seen how it ended
    return mapReplicateTraining(payload);
};

/**
 * Collect a Replicate video prediction the app stopped waiting for (review 4, #15). Replicate
 * removes API results after an hour. Throws TaskStillRunningError (kept) while it runs or cannot
 * be asked; a plain error when it failed, its result was removed, or it is gone (404/410).
 */
/** The output of a prediction the app stopped waiting for. */
const collectReplicateOutput = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<unknown> => {
    const id = pending.taskId;
    const label = pending.label || 'Replicate';
    const token = getReplicateKeyOptional() || null;
    onStatus?.(`Asking Replicate for prediction ${id}…`);
    let state: any;
    try {
        if (!token) throw new Error('Replicate API Token is missing; add it in Settings');
        state = await getPrediction(providerJobUrl(pending.statusUrl, REPLICATE_HOSTS, `https://api.replicate.com/v1/predictions/${id}`), token);
    } catch (error) {
        const code = errorStatus(error);
        if (code === 404 || code === 410) throw new Error(`Replicate no longer has prediction ${id} (${code}).`);
        throw statusCheckFailed('replicate', label, id, error);
    }
    if (state?.status === 'failed' || state?.status === 'canceled') throw new Error(`Replicate prediction ${id} ended without a result (${state?.error || state.status}).`);
    if (state?.status !== 'succeeded') throw waitRanOut('replicate', label, id, state?.status);
    if (state?.data_removed || state?.output == null) throw new Error(`Replicate removed the result of prediction ${id}; it keeps API results for an hour.`);
    return state.output;
};

export const collectReplicateVideoJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
    const id = pending.taskId;
    const videoUrl = pickBestImageUrl(await collectReplicateOutput(pending, onStatus));
    if (!videoUrl) throw new Error(`Replicate prediction ${id} finished but returned no video.`);
    let duration = pending.duration || 5;
    try { duration = await getVideoDuration(videoUrl); } catch { /* keep requested */ }
    recordUsage({ provider: 'replicate', model: pending.model || 'replicate', kind: 'video', units: duration, unitLabel: 'second', note: `Replicate prediction collected (${id})` }, id);
    return {
        id: `replicate-${id}`,
        name: 'replicate_video.mp4',
        type: 'video',
        url: videoUrl,
        source: 'generated',
        duration,
    };
};

/** The same for a sound (#127), which has no list of its own: paidJobCheck.ts. */
export const collectReplicateSoundJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
    const url = collectOutputUrls(await collectReplicateOutput(pending, onStatus)).find(isProviderMedia);
    if (!url) throw new Error(`Replicate prediction ${pending.taskId} finished but returned no sound.`);
    recordUsage({ provider: 'replicate', model: normalizeReplicateModelForUsage(pending.model || 'replicate'), kind: 'audio', units: 1, unitLabel: 'clip', note: `Replicate prediction collected (${pending.taskId})` }, pending.taskId);
    return { id: `replicate-audio-${pending.taskId}`, name: `replicate_sound.${soundExtension(url)}`, type: 'audio', url, source: 'generated' };
};

/** The same for images (#118): all that the prediction made. */
export const collectReplicateImageJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem[]> => {
    const id = pending.taskId;
    const addresses = [...new Set(collectOutputUrls(await collectReplicateOutput(pending, onStatus)))];
    if (!addresses.length) throw new Error(`Replicate prediction ${id} finished but returned no image.`);
    const urls = await Promise.all(addresses.map((url) => ensureDisplayableImageUrl(url)));
    recordUsage({ provider: 'replicate', model: normalizeReplicateModelForUsage(pending.model || 'replicate'), kind: 'image', units: urls.length, unitLabel: 'image', note: `Replicate prediction collected (${id})` }, id);
    return urls.map((url, index) => ({
        id: `replicate-image-${index ? `${index + 1}-` : ''}${id}`,
        name: `replicate_image${index ? `_${index + 1}` : ''}.png`,
        type: 'image',
        url,
        source: 'generated',
    }));
};
