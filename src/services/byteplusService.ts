import { providerResult } from '../utils/providerMedia.ts';
import { httpError } from './providerTasks.ts';
import { submitPaid } from './paidSubmit.ts';
import { forItsProject } from './paidMedia.ts';
import { MediaItem, type RunwayPendingTask } from '../types';
import { assertProviderOn } from './modelToggles.ts';
import { errorStatus, isTransientProviderError, MAX_STATUS_CHECK_FAILURES, providerJobs, statusCheckFailed, TaskStillRunningError, waitRanOut } from './providerTasks';
import { getVideoDuration } from '../utils/helpers';
import { recordUsage } from '../utils/usageTracker';
import { modelTable } from '../utils/modelTable.ts';
import { listedImages } from '../utils/usagePrice.ts';
import { startTask } from './taskCenter';

/**
 * BytePlus ModelArk (https://docs.byteplus.com/en/docs/modelark) — ByteDance's own
 * API for Seedream (images) and Seedance (video). A second host next to fal for the
 * same models, and the only one with Seedance 2.5 in 4K.
 *
 * Auth is `Bearer <API key>`; every model must be activated once in the ModelArk
 * console. The API sends no CORS header for Authorization: the local server asks it for the page.
 */

export const BYTEPLUS_API_KEY_STORAGE_KEY = 'byteplus_api_key';
export const BYTEPLUS_BASE_URL = 'https://ark.ap-southeast.bytepluses.com/api/v3';
export const BYTEDANCE_PROVIDER_PREFERENCE_KEY = 'bytedance_provider_preference_v1';

export type ByteDanceProviderPreference = 'auto' | 'fal' | 'byteplus';

export const BYTEPLUS_MODELS = {
  SEEDREAM_55: 'dola-seedream-5-5-261028',
  SEEDREAM_50_PRO: 'dola-seedream-5-0-pro-260628',
  SEEDANCE_25: 'dreamina-seedance-2-5-260628',
} as const;

export const getBytePlusApiKey = (): string | null => {
  try { return localStorage.getItem(BYTEPLUS_API_KEY_STORAGE_KEY); } catch { return null; }
};
export const hasBytePlusApiKey = () => Boolean((getBytePlusApiKey() || '').trim());

export const getByteDanceProviderPreference = (): ByteDanceProviderPreference => {
  try {
    const raw = localStorage.getItem(BYTEDANCE_PROVIDER_PREFERENCE_KEY);
    return raw === 'fal' || raw === 'byteplus' ? raw : 'auto';
  } catch { return 'auto'; }
};
export const setByteDanceProviderPreference = (value: ByteDanceProviderPreference) => {
  try { localStorage.setItem(BYTEDANCE_PROVIDER_PREFERENCE_KEY, value); } catch { /* ignore */ }
};

const hasFalKey = () => { try { return Boolean(localStorage.getItem('fal_api_key')); } catch { return false; } };

/**
 * Seedream and Seedance exist on fal and on BytePlus. "auto" keeps fal when a fal key
 * is set and falls back to BytePlus otherwise.
 */
export const shouldUseBytePlus = (): boolean => {
  if (!hasBytePlusApiKey()) return false;
  const preference = getByteDanceProviderPreference();
  if (preference === 'byteplus') return true;
  if (preference === 'fal') return false;
  return !hasFalKey();
};

const authHeaders = () => {
  const key = (getBytePlusApiKey() || '').trim();
  if (!key) throw new Error('BytePlus API key is missing. Add it in Settings → API keys.');
  return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
};

const toDataUri = (image: { base64: string; mimeType: string }) =>
  image.base64.startsWith('data:') ? image.base64 : `data:${(image.mimeType || 'image/png').toLowerCase()};base64,${image.base64}`;

const readError = async (response: Response) => {
  const text = await response.text().catch(() => response.statusText);
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
    if (parsed?.error?.message) return `${parsed.error.code ? `${parsed.error.code}: ` : ''}${parsed.error.message}`;
  } catch { /* plain text */ }
  return text;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* ─── Seedream (images) ─── */

export type BytePlusSeedreamVersion = '5.5' | '5.0-pro';

// Seedream 5.x accepts 0.92–4.62 MP. The word "1K" or "2K" alone would leave the ratio to the model.
const SEEDREAM_1K_SIZES: Record<string, string> = modelTable({ '16:9': '1536x864', '9:16': '864x1536', '1:1': '1024x1024', '4:3': '1152x864', '3:4': '864x1152' });
const SEEDREAM_2K_SIZES: Record<string, string> = modelTable({
  '16:9': '2560x1440',
  '9:16': '1440x2560',
  '1:1': '2048x2048',
  '4:3': '2304x1728',
  '3:4': '1728x2304',
  '21:9': '2940x1260',
  '3:2': '2496x1664',
  '2:3': '1664x2496',
  '4:5': '1824x2280',
});

/** "1536x864" for a ratio it knows, in the size asked for (2K when none is). */
export const seedreamSize = (ratio: string | undefined, resolution: '1K' | '2K' = '2K'): string => (resolution === '1K' ? SEEDREAM_1K_SIZES : SEEDREAM_2K_SIZES)[ratio ?? ''] ?? resolution;

export const generateImageWithBytePlusSeedream = async (
  prompt: string,
  opts?: {
    version?: BytePlusSeedreamVersion;
    images?: Array<{ base64: string; mimeType: string }>;
    aspectRatio?: string;
    resolution?: '1K' | '2K';
    background?: 'auto' | 'transparent' | 'opaque';
  },
): Promise<MediaItem[]> => {
  return forItsProject(async (atEnd) => {
  const version = opts?.version || '5.5';
  const model = version === '5.5' ? BYTEPLUS_MODELS.SEEDREAM_55 : BYTEPLUS_MODELS.SEEDREAM_50_PRO;
  const label = version === '5.5' ? 'Seedream 5.5' : 'Seedream 5.0 Pro';
  const refs = (opts?.images || []).filter((image) => image?.base64).slice(0, 10);
  const ratio = (opts?.aspectRatio || '').replace(/\s/g, '');
  const body: Record<string, unknown> = {
    model,
    prompt,
    size: seedreamSize(ratio, opts?.resolution),
    response_format: 'url',
    output_format: 'png',
    watermark: false,
  };
  if (refs.length > 0) body.image = refs.length === 1 ? toDataUri(refs[0]) : refs.map(toDataUri);
  if (opts?.background) body.background = opts.background;

  assertProviderOn('byteplus'); // Settings → Models
  const task = startTask({ label: `${label} · BytePlus`, kind: 'image', provider: 'byteplus', estimatedMs: 45_000, message: 'Rendering…' });
  try {
    const headers = authHeaders();
    const payload = await submitPaid({ provider: 'byteplus', kind: 'image', model, label: `${label} · BytePlus`, atEnd }, async (sent) => {
      const response = await fetch(`${BYTEPLUS_BASE_URL}/images/generations`, { method: 'POST', headers: { ...headers, ...sent }, body: JSON.stringify(body) });
      if (!response.ok) throw httpError(`BytePlus ${label} error (${response.status}): ${await readError(response)}`, response.status);
      return (await response.json()) as { data?: Array<{ url?: string; error?: { message?: string } }> };
    });
    const urls = (payload.data || []).map((item) => item.url).filter((url): url is string => Boolean(url));
    if (urls.length === 0) {
      const reason = payload.data?.find((item) => item.error)?.error?.message;
      throw new Error(`BytePlus ${label} returned no image${reason ? `: ${reason}` : '.'}`);
    }
    urls.forEach((url) => providerResult(url, 'BytePlus'));
    task.complete();
    recordUsage({ provider: 'byteplus', model, kind: refs.length > 0 ? 'edit' : 'image', units: urls.length, unitLabel: 'image', note: `${label} via BytePlus`,
      listed: listedImages(`seedream-${version === '5.5' ? 'v55' : 'v5-pro'}${refs.length ? '-edit' : ''}-fal`, { host: 'byteplus', imageSize: opts?.resolution === '1K' ? '1K' : '2K', images: refs.length }, urls.length) });
    const stamp = Date.now();
    return urls.map((url, index) => ({
      id: `byteplus-seedream-${version.replace('.', '')}-${stamp}-${index}`,
      name: `byteplus_seedream_${version.replace(/\W/g, '')}_${prompt.slice(0, 16) || 'image'}${index > 0 ? `_${index + 1}` : ''}.png`,
      type: 'image' as const,
      url,
      source: 'generated' as const,
      generatedBy: `${label} · BytePlus`,
      prompt,
    }));
  } catch (error) {
    task.fail(error instanceof Error ? error.message : String(error));
    throw error;
  }
  });
};

/* ─── Seedance 2.5 (video) ─── */

export type BytePlusSeedanceResolution = '480p' | '720p' | '1080p' | '4k';

type SeedanceTask = {
  id?: string;
  status?: 'queued' | 'running' | 'succeeded' | 'failed' | 'expired' | 'cancelled' | string;
  content?: { video_url?: string; last_frame_url?: string };
  error?: { message?: string; code?: string } | null;
  duration?: number;
};

const readSeedanceTask = async (id: string): Promise<SeedanceTask> => {
  const poll = await fetch(`${BYTEPLUS_BASE_URL}/contents/generations/tasks/${encodeURIComponent(id)}`, { headers: authHeaders() });
  if (!poll.ok) throw new Error(`BytePlus Seedance status error (${poll.status}): ${await readError(poll)}`);
  return (await poll.json()) as SeedanceTask;
};

export const generateVideoWithBytePlusSeedance25 = async (
  prompt: string,
  opts?: {
    image?: { base64: string; mimeType: string };
    endImage?: { base64: string; mimeType: string };
    referenceImages?: Array<{ base64: string; mimeType: string }>;
    duration?: number | 'auto';
    aspectRatio?: string;
    resolution?: BytePlusSeedanceResolution;
    generateAudio?: boolean;
  },
): Promise<MediaItem> => {
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  const firstFrame = opts?.image?.base64 ? opts.image : undefined;
  const references = firstFrame ? [] : (opts?.referenceImages || []).filter((image) => image?.base64).slice(0, 30);
  if (firstFrame) {
    content.push({ type: 'image_url', image_url: { url: toDataUri(firstFrame) }, role: 'first_frame' });
    if (opts?.endImage?.base64) content.push({ type: 'image_url', image_url: { url: toDataUri(opts.endImage) }, role: 'last_frame' });
  }
  references.forEach((image) => content.push({ type: 'image_url', image_url: { url: toDataUri(image) }, role: 'reference_image' }));

  const requested = typeof opts?.duration === 'number' ? Math.round(opts.duration) : undefined;
  const duration = requested === undefined ? -1 : Math.min(30, Math.max(4, requested));
  const ratioCandidates = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'];
  // First-frame tasks only accept "adaptive" on 2.5.
  const ratio = firstFrame ? 'adaptive' : ratioCandidates.includes(opts?.aspectRatio || '') ? opts!.aspectRatio! : 'adaptive';
  const body = {
    model: BYTEPLUS_MODELS.SEEDANCE_25,
    content,
    resolution: opts?.resolution || '720p',
    ratio,
    duration,
    generate_audio: opts?.generateAudio ?? true,
    watermark: false,
  };

  const label = `Seedance 2.5 ${firstFrame ? 'image-to-video' : references.length ? 'reference-to-video' : 'text-to-video'}`;
  assertProviderOn('byteplus'); // Settings → Models
  const task = startTask({ label: `${label} · BytePlus`, kind: 'video', provider: 'byteplus', estimatedMs: opts?.resolution === '4k' ? 8 * 60_000 : 3 * 60_000, message: 'Queued…' });
  // Listed as soon as BytePlus accepts the task, so one the app stops waiting for can be collected
  // later from the Video tasks list (review 4, #15).
  let announcedId: string | null = null;
  const scope = providerJobs.scope();
  try {
    const headers = authHeaders();
    const id = await submitPaid({ provider: 'byteplus', kind: 'video', model: BYTEPLUS_MODELS.SEEDANCE_25, label: `${label} · BytePlus`, duration: duration > 0 ? duration : undefined, scope }, async (sent) => {
      const created = await fetch(`${BYTEPLUS_BASE_URL}/contents/generations/tasks`, { method: 'POST', headers: { ...headers, ...sent }, body: JSON.stringify(body) });
      if (!created.ok) throw httpError(`BytePlus Seedance error (${created.status}): ${await readError(created)}`, created.status);
      const answer = (await created.json()) as { id?: string };
      if (!answer.id) throw new Error('BytePlus Seedance returned no task id.');
      return answer.id;
    }, (taskId) => ({ taskId }));
    announcedId = id;
    providerJobs.emit({ scope, type: 'started', task: {
      taskId: id, provider: 'byteplus', model: BYTEPLUS_MODELS.SEEDANCE_25, kind: 'video',
      label: `${label} · BytePlus`, duration: duration > 0 ? duration : undefined, startedAt: new Date().toISOString(),
    } });

    let state: SeedanceTask = { status: 'queued' };
    let failedChecks = 0;
    for (let checks = 0; checks < 360 && (state.status === 'queued' || state.status === 'running'); checks += 1) {
      task.update({ message: state.status === 'running' ? 'Rendering…' : 'Waiting in queue…' });
      await sleep(5000);
      try {
        state = await readSeedanceTask(id);
        failedChecks = 0;
      } catch (statusError) {
        failedChecks += 1;
        if (!isTransientProviderError(statusError) || failedChecks > MAX_STATUS_CHECK_FAILURES) throw statusCheckFailed('byteplus', `${label} · BytePlus`, id, statusError);
      }
    }
    if (state.status === 'queued' || state.status === 'running') throw waitRanOut('byteplus', `${label} · BytePlus`, id, state.status);
    const videoUrl = state.content?.video_url;
    if (state.status !== 'succeeded' || !videoUrl) {
      throw new Error(state.error?.message ? `BytePlus Seedance failed: ${state.error.message}` : `BytePlus Seedance ended with status ${state.status || 'unknown'}.`);
    }
    providerResult(videoUrl, 'BytePlus');
    let resolvedDuration = state.duration || (duration > 0 ? duration : 10);
    try { resolvedDuration = await getVideoDuration(videoUrl); } catch { /* keep reported */ }
    task.complete();
    providerJobs.emit({ scope, type: 'ended', taskId: id, kept: false });
    recordUsage({ provider: 'byteplus', model: BYTEPLUS_MODELS.SEEDANCE_25, kind: 'video', units: resolvedDuration, unitLabel: 'second', note: `${label} ${body.resolution} via BytePlus` });
    return {
      id: `byteplus-seedance-25-${Date.now()}`,
      name: `byteplus_seedance_25_${prompt.slice(0, 15) || 'clip'}.mp4`,
      type: 'video',
      url: videoUrl,
      source: 'generated',
      generatedBy: `${label} · BytePlus`,
      prompt,
      duration: resolvedDuration,
    };
  } catch (error) {
    task.fail(error instanceof Error ? error.message : String(error));
    if (announcedId) providerJobs.emit({ scope, type: 'ended', taskId: announcedId, kept: error instanceof TaskStillRunningError });
    throw error;
  }
};

/**
 * Collect a BytePlus Seedance task the app stopped waiting for (review 4, #15). BytePlus keeps the
 * task for 7 days but its video URL for only 24 hours. Throws TaskStillRunningError (kept) while it
 * runs or cannot be asked; a plain error when it failed, expired, is gone (404) or holds no video.
 */
export const collectBytePlusVideoJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const id = pending.taskId;
  const label = pending.label || 'Seedance 2.5 · BytePlus';
  onStatus?.(`Asking BytePlus for task ${id}…`);
  let state: SeedanceTask;
  try {
    state = await readSeedanceTask(id);
  } catch (error) {
    const code = errorStatus(error);
    if (code === 404 || code === 410) throw new Error(`BytePlus no longer has task ${id} (${code}); task records are kept for 7 days.`);
    throw statusCheckFailed('byteplus', label, id, error);
  }
  if (state.status === 'queued' || state.status === 'running' || !state.status) throw waitRanOut('byteplus', label, id, state.status);
  const videoUrl = state.content?.video_url;
  if (state.status !== 'succeeded' || !videoUrl) {
    throw new Error(`BytePlus task ${id} ended without a video (${state.error?.message || state.status}).`);
  }
  providerResult(videoUrl, 'BytePlus');
  let duration = state.duration || pending.duration || 5;
  try { duration = await getVideoDuration(videoUrl); } catch { /* keep reported */ }
  recordUsage({ provider: 'byteplus', model: pending.model || BYTEPLUS_MODELS.SEEDANCE_25, kind: 'video', units: duration, unitLabel: 'second', note: `BytePlus task collected (${id})` });
  return {
    id: `byteplus-${id}`,
    name: 'byteplus_seedance_25.mp4',
    type: 'video',
    url: videoUrl,
    source: 'generated',
    generatedBy: label,
    duration,
  };
};
