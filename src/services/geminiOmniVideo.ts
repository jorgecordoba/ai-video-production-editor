/**
 * Gemini Omni Flash 1.2 through the Gemini API (#22). Google's replacement for Veo there; it uses the
 * Interactions API (POST /v1beta/interactions), not generateVideos. Pure: the request body, the
 * reading of the reply and the price, so they can be tested without a network call.
 *
 * Source: Google's Omni docs and model page (aistudio.google.com/docs/omni,
 * /docs/models/gemini-omni-flash, read 2026-12-24):
 * - `input` is the prompt text, or an array of image items then a text item;
 * - `response_format: { type: 'video', aspect_ratio, resolution, duration: '8s' }`;
 * - 3 to 15 s in whole seconds; 3 to 10 s with a first and a last frame;
 * - 360p, 720p (native), 1080p and 4K (both upscaled); 16:9 or 9:16;
 * - native audio, no switch to turn it off;
 * - the video comes back as base64 in `steps[].content[]` (type 'video').
 * Reference images are left out: the docs do not say how a reference is marked in `input`.
 */

export const GEMINI_OMNI_FLASH_MODEL = 'gemini-omni-1.2-flash';
export const GEMINI_OMNI_LABEL = 'Gemini Omni Flash 1.2';
export const GEMINI_OMNI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export type GeminiOmniResolution = '360p' | '720p' | '1080p' | '4k';
export type GeminiOmniAspect = '16:9' | '9:16';

export const GEMINI_OMNI_RESOLUTIONS: readonly GeminiOmniResolution[] = ['360p', '720p', '1080p', '4k'];
export const GEMINI_OMNI_ASPECT_RATIOS: readonly GeminiOmniAspect[] = ['16:9', '9:16'];
export const GEMINI_OMNI_DURATIONS: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
/** Longest clip between a first and a last frame. */
export const GEMINI_OMNI_KEYFRAME_MAX_SECONDS = 10;
export const GEMINI_OMNI_DEFAULT_DURATION = 8;

/** Output tokens per second of video, by resolution (pricing footnote), at US$ 12 per million. */
const OUTPUT_TOKENS_PER_SECOND: Record<GeminiOmniResolution, number> = { '360p': 1931, '720p': 5792, '1080p': 8688, '4k': 17376 };
const USD_PER_OUTPUT_TOKEN = 12 / 1_000_000;

/** What Google charges per second of video at `resolution` (before the app's margin). */
export const geminiOmniUsdPerSecond = (resolution: GeminiOmniResolution): number =>
    OUTPUT_TOKENS_PER_SECOND[resolution] * USD_PER_OUTPUT_TOKEN; // full precision; rounded only when shown

/** The model name usage and cost rows use, one per resolution (the price differs). */
export const geminiOmniRateModel = (resolution: GeminiOmniResolution) => `${GEMINI_OMNI_FLASH_MODEL}:${resolution}`;

export const isGeminiOmniResolution = (value: unknown): value is GeminiOmniResolution =>
    typeof value === 'string' && (GEMINI_OMNI_RESOLUTIONS as readonly string[]).includes(value);

/** The resolution to send: the chosen one when Omni has it, else 720p (Google's native size). */
export const geminiOmniResolutionOrDefault = (value: unknown): GeminiOmniResolution => (isGeminiOmniResolution(value) ? value : '720p');

export const geminiOmniAspectOrDefault = (value: unknown): GeminiOmniAspect => (value === '9:16' ? '9:16' : '16:9');

/** Durations offered: up to 10 s when the clip runs between two frames. */
export const geminiOmniDurationOptions = (withEndFrame: boolean): number[] =>
    GEMINI_OMNI_DURATIONS.filter((seconds) => !withEndFrame || seconds <= GEMINI_OMNI_KEYFRAME_MAX_SECONDS);

/** The nearest allowed duration (whole seconds, 3–15, at most 10 with an end frame). */
export const geminiOmniDuration = (requested: number, withEndFrame: boolean): number => {
    const options = geminiOmniDurationOptions(withEndFrame);
    const wanted = Number.isFinite(requested) ? requested : GEMINI_OMNI_DEFAULT_DURATION;
    return options.reduce((best, value) => (Math.abs(value - wanted) < Math.abs(best - wanted) ? value : best), options[0]);
};

export type GeminiOmniImage = { base64: string; mimeType: string };

export type GeminiOmniRequestInput = {
    prompt: string;
    aspectRatio: GeminiOmniAspect;
    resolution: GeminiOmniResolution;
    durationSeconds: number;
    startFrame?: GeminiOmniImage;
    endFrame?: GeminiOmniImage;
};

const IMAGE_MIME = /^image\/(png|jpeg|jpg|webp)$/i;
/** About 20 MB of image as base64 (the app's upload cap). */
const GEMINI_OMNI_MAX_IMAGE_BASE64 = Math.ceil(20 * 1024 * 1024 * 4 / 3);

const imageItem = (image: GeminiOmniImage, which: string) => {
    const mimeType = (image.mimeType || '').trim().toLowerCase();
    if (!IMAGE_MIME.test(mimeType)) throw new Error(`${GEMINI_OMNI_LABEL} takes PNG, JPEG or WebP images; the ${which} is ${mimeType || 'of an unknown type'}. Nothing was sent.`);
    const data = (image.base64 || '').replace(/^data:[^,]*,/, '').trim();
    if (!data) throw new Error(`The ${which} is empty. Nothing was sent.`);
    if (data.length > GEMINI_OMNI_MAX_IMAGE_BASE64) throw new Error(`The ${which} is larger than ${GEMINI_OMNI_LABEL} takes here (about 20 MB). Nothing was sent.`);
    return { type: 'image', data, mime_type: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType };
};

/**
 * The body of POST /v1beta/interactions. Runs in the foreground and is not stored at Google
 * (`background: false`, `store: false`), so the reply carries the video. Throws before any request
 * when the input cannot work (no prompt, an end frame without a start frame, a bad duration).
 */
export const buildGeminiOmniRequest = (input: GeminiOmniRequestInput) => {
    const prompt = (input.prompt || '').trim();
    if (!prompt) throw new Error(`${GEMINI_OMNI_LABEL} needs a prompt. Nothing was sent.`);
    if (input.endFrame && !input.startFrame) {
        throw new Error(`${GEMINI_OMNI_LABEL} on the Gemini API takes an end frame only with a start frame. Nothing was sent.`);
    }
    if (!isGeminiOmniResolution(input.resolution)) throw new Error(`${GEMINI_OMNI_LABEL} makes 360p, 720p, 1080p or 4K video. Nothing was sent.`);
    const withEnd = Boolean(input.endFrame);
    const seconds = input.durationSeconds;
    if (!Number.isInteger(seconds) || !geminiOmniDurationOptions(withEnd).includes(seconds)) {
        throw new Error(withEnd
            ? `${GEMINI_OMNI_LABEL} makes 3 to 10 seconds between a start and an end frame. Nothing was sent.`
            : `${GEMINI_OMNI_LABEL} makes 3 to 15 seconds. Nothing was sent.`);
    }
    const images = [
        ...(input.startFrame ? [imageItem(input.startFrame, 'start frame')] : []),
        ...(input.endFrame ? [imageItem(input.endFrame, 'end frame')] : []),
    ];
    return {
        model: GEMINI_OMNI_FLASH_MODEL,
        input: images.length ? [...images, { type: 'text', text: prompt }] : prompt,
        response_format: {
            type: 'video',
            aspect_ratio: geminiOmniAspectOrDefault(input.aspectRatio),
            resolution: input.resolution,
            duration: `${seconds}s`,
        },
        background: false,
        store: false,
        stream: false,
    };
};

export type GeminiOmniVideo = { data: string; mimeType: string } | { uri: string; mimeType: string };

export type GeminiOmniReply =
    | { state: 'done'; id?: string; video: GeminiOmniVideo }
    | { state: 'running'; id?: string }
    | { state: 'failed'; id?: string; message: string };

const RUNNING = new Set(['in_progress', 'requires_continuation']);
const text = (value: unknown, max = 300) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');

/** Read an interaction: the video when it is done, or why it is not. */
export const readGeminiOmniInteraction = (json: unknown): GeminiOmniReply => {
    const body = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    const id = text(body.id, 200) || undefined;
    const status = text(body.status, 40);
    const error = body.error && typeof body.error === 'object' ? text((body.error as Record<string, unknown>).message) : '';
    if (error || status === 'failed' || status === 'cancelled' || status === 'incomplete') {
        return { state: 'failed', id, message: error || `Google reported the video as ${status || 'failed'}.` };
    }
    const steps = Array.isArray(body.steps) ? body.steps : [];
    for (const step of steps) {
        const content = step && typeof step === 'object' && Array.isArray((step as Record<string, unknown>).content) ? (step as { content: unknown[] }).content : [];
        if ((step as Record<string, unknown>)?.type !== 'model_output') continue;
        for (const item of content) {
            if (!item || typeof item !== 'object') continue;
            const part = item as Record<string, unknown>;
            if (part.type !== 'video') continue;
            const mimeType = text(part.mime_type, 60) || 'video/mp4';
            if (typeof part.data === 'string' && part.data) return { state: 'done', id, video: { data: part.data, mimeType } };
            if (typeof part.uri === 'string' && geminiOmniVideoUriAllowed(part.uri)) return { state: 'done', id, video: { uri: part.uri, mimeType } };
        }
    }
    if (RUNNING.has(status)) return { state: 'running', id };
    if (status === 'requires_action') return { state: 'failed', id, message: 'Google asked for an action the app does not support.' };
    return { state: 'failed', id, message: status === 'completed' ? 'Google finished without a video (the prompt or image may have been blocked).' : 'Google sent no video.' };
};

/**
 * Whether a video link may get the Gemini key: only Google's Gemini API host, so the key never goes
 * to another server named in a reply.
 */
const plainHttpsUrl = (uri: string): URL | null => {
    try {
        const url = new URL(uri);
        return url.protocol === 'https:' && !url.username && !url.password && (url.port === '' || url.port === '443') ? url : null;
    } catch {
        return null;
    }
};

export const geminiOmniUriTakesKey = (uri: string): boolean => plainHttpsUrl(uri)?.hostname === 'generativelanguage.googleapis.com';

/** Hosts a video link in a reply may point to: Google's own (never a local or LAN address). */
export const geminiOmniVideoUriAllowed = (uri: string): boolean => {
    const host = plainHttpsUrl(uri)?.hostname;
    return Boolean(host && (host === 'generativelanguage.googleapis.com' || host === 'storage.googleapis.com' || host.endsWith('.googleusercontent.com')));
};

/** An interaction id safe to put in the poll URL path (no `.`/`..` segments, no slashes). */
export const geminiOmniPollableId = (id: string | undefined): id is string => typeof id === 'string' && /^[A-Za-z0-9][\w-]{0,199}$/.test(id);

/** Largest reply the app reads (a 15 s 4K clip is far smaller); a bigger one is refused, not decoded. */
export const GEMINI_OMNI_MAX_REPLY_BYTES = 512 * 1024 * 1024;

/** Whether a reply's Content-Length (when given) is over the cap. */
export const geminiOmniReplyTooLarge = (contentLength: string | null): boolean => {
    if (!contentLength) return false;
    const bytes = Number(contentLength);
    return Number.isFinite(bytes) && bytes > GEMINI_OMNI_MAX_REPLY_BYTES;
};
