import { MediaItem } from '../types';
import { assertProviderOn } from './modelToggles.ts';
import { getVideoDuration } from '../utils/helpers';
import { recordUsage } from '../utils/usageTracker';
import { byokProxyJson, shouldUseByokProxy } from './byokProxyClient';
import { errorStatus, isTransientProviderError, MAX_STATUS_CHECK_FAILURES, providerJobs, statusCheckFailed, TaskStillRunningError, waitRanOut } from './providerTasks';
import type { RunwayPendingTask } from '../types';

const XAI_BASE_URL = 'https://api.x.ai/v1';
export const GROK_IMAGE_MODEL = 'grok-2-image';
export const GROK_VIDEO_MODEL = 'grok-imagine-video';

const isElectron = typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes(' electron/');

const proxyUrl = (url: string) => (isElectron ? url : `https://corsproxy.io/?${encodeURIComponent(url)}`);

const getXaiKeyOptional = () => localStorage.getItem('xai_api_key');

const inferXaiKind = (path: string) => {
  if (path.includes('/videos')) return 'video';
  if (path.includes('/images')) return 'image';
  return 'other';
};

const parseMaybeJsonBody = (value: BodyInit | null | undefined) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const xaiFetch = async (
  path: string,
  options: RequestInit = {},
  usage?: { kind?: string; model?: string; units?: number; billable?: boolean; note?: string },
) => {
  // New work is a POST; polling a submitted job (GET) stays allowed.
  if ((options.method || 'GET').toUpperCase() === 'POST') assertProviderOn('xai'); // Settings → Models
  const key = getXaiKeyOptional();
  if (!key && shouldUseByokProxy('xai')) {
    const method = (options.method || 'GET').toUpperCase();
    const body = parseMaybeJsonBody(options.body);
    return byokProxyJson<any>({
      provider: 'xai',
      url: `${XAI_BASE_URL}${path}`,
      method,
      body,
      usage: {
        kind: usage?.kind || inferXaiKind(path),
        model: usage?.model || (path.includes('/images') ? GROK_IMAGE_MODEL : path.includes('/videos') ? GROK_VIDEO_MODEL : 'xai'),
        units: usage?.units || 1,
      },
      meta: {
        billable: usage?.billable ?? !['GET', 'HEAD'].includes(method),
        note: usage?.note || `xAI proxy ${path}`,
      },
    });
  }
  if (!key) {
    throw new Error('xAI API key is missing. Please add it in Settings.');
  }

  const url = proxyUrl(`${XAI_BASE_URL}${path}`);
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${key}`);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');

  const response = await fetch(url, { ...options, headers });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const message = body || response.statusText;
    throw new Error(`xAI API error (${response.status}): ${message}`);
  }
  const json = await response.json().catch(() => null);
  return json;
};

const extractImageUrl = (payload: any): string => {
  const data = payload?.data || payload;
  const first = Array.isArray(data) ? data[0] : Array.isArray(data?.data) ? data.data[0] : data;
  const url = first?.url || data?.url || data?.image_url;
  if (url) return url;
  const b64 = first?.b64_json || data?.b64_json;
  if (b64) return `data:image/png;base64,${b64}`;
  return '';
};

export const generateImageWithGrok = async (prompt: string): Promise<MediaItem> => {
  const payload = {
    model: GROK_IMAGE_MODEL,
    prompt,
    n: 1,
  };
  const response = await xaiFetch('/images/generations', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, {
    kind: 'image',
    model: GROK_IMAGE_MODEL,
    units: 1,
    billable: true,
    note: 'xAI image generation',
  });
  const imageUrl = extractImageUrl(response);
  if (!imageUrl) {
    throw new Error('xAI did not return an image URL.');
  }

  recordUsage({
    provider: 'xai',
    model: GROK_IMAGE_MODEL,
    kind: 'image',
    units: 1,
    unitLabel: 'image',
    note: 'Grok image generation',
  });

  return {
    id: `grok-image-${Date.now()}`,
    name: `grok_image_${prompt.slice(0, 16) || 'output'}.png`,
    type: 'image',
    url: imageUrl,
    source: 'generated',
  };
};

const extractVideoStatus = (payload: any) => {
  const data = payload?.data || payload;
  const status = data?.status || data?.state || data?.phase;
  const url =
    data?.url ||
    data?.video?.url ||
    data?.video_url ||
    data?.result?.url ||
    data?.data?.url ||
    (Array.isArray(data?.data) ? data.data?.[0]?.url : undefined);
  const error = data?.error || data?.error_message;
  return { status, url, error };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Where a Grok video request stands: its video URL once done, an error once it failed or expired,
 * else still running. xAI answers GET /videos/{id} with status pending | done | failed (or expired)
 * and the result in video.url.
 */
const readGrokVideoState = (payload: any): { url?: string; failed?: string } => {
  const { status, url, error } = extractVideoStatus(payload);
  const normalized = String(status || '').toLowerCase();
  if (error) return { failed: typeof error === 'string' ? error : error?.message || JSON.stringify(error) };
  if (normalized === 'failed' || normalized === 'expired' || normalized === 'cancelled' || normalized === 'canceled') return { failed: normalized };
  if (url) return { url };
  if (normalized === 'completed' || normalized === 'succeeded' || normalized === 'done') return { failed: 'completed but returned no URL' };
  return {};
};

const pollGrokVideo = (requestId: string) => xaiFetch(`/videos/${requestId}`, { method: 'GET' }, {
  kind: 'other',
  model: `${GROK_VIDEO_MODEL}/status`,
  units: 1,
  billable: false,
  note: 'xAI video status poll',
});

export const generateVideoWithGrok = async (options: {
  prompt: string;
  duration?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  resolution?: '480p' | '720p';
  imageUrl?: string;
  onProgress?: (message: string) => void;
}): Promise<MediaItem> => {
  const {
    prompt,
    duration = 5,
    aspectRatio = '16:9',
    resolution = '720p',
    imageUrl,
    onProgress,
  } = options;

  onProgress?.('Starting Grok video generation...');
  const payload: Record<string, any> = {
    model: GROK_VIDEO_MODEL,
    prompt,
    duration,
    aspect_ratio: aspectRatio,
    resolution,
  };
  if (imageUrl) {
    payload.image_url = imageUrl;
  }

  const startResponse = await xaiFetch('/videos/generations', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, {
    kind: 'video',
    model: GROK_VIDEO_MODEL,
    units: 1,
    billable: true,
    note: 'xAI video generation start',
  });
  const requestId = startResponse?.request_id || startResponse?.id || startResponse?.data?.request_id;
  if (!requestId) {
    throw new Error('xAI did not return a request_id for video generation.');
  }

  // Listed as soon as xAI accepts the request, so one the app stops waiting for can be collected
  // later from the Video tasks list (review 4, #15).
  const jobId = String(requestId);
  providerJobs.emit({ type: 'started', task: {
    taskId: jobId, provider: 'xai', model: GROK_VIDEO_MODEL, kind: 'video', label: 'xAI · Grok video', duration, startedAt: new Date().toISOString(),
  } });
  let kept = false;
  try {
    let checks = 0;
    // A failed status check is asked again; the job is paid and keeps running (review 4, #15).
    let failedChecks = 0;
    while (checks < 60) {
      checks += 1;
      onProgress?.(`Rendering video... (${checks})`);
      await sleep(5000);
      let pollResponse: any;
      try {
        pollResponse = await pollGrokVideo(jobId);
        failedChecks = 0;
      } catch (statusError) {
        failedChecks += 1;
        if (!isTransientProviderError(statusError) || failedChecks > MAX_STATUS_CHECK_FAILURES) throw statusCheckFailed('xai', 'xAI Grok video', jobId, statusError);
        continue;
      }
      const state = readGrokVideoState(pollResponse);
      if (state.failed) throw new Error(`xAI video failed: ${state.failed}`);
      if (!state.url) continue;
      let clipDuration = duration;
      try {
        clipDuration = await getVideoDuration(state.url);
      } catch {
        clipDuration = duration;
      }

      recordUsage({
        provider: 'xai',
        model: GROK_VIDEO_MODEL,
        kind: 'video',
        units: clipDuration,
        unitLabel: 'second',
        note: 'Grok video generation',
      });

      return {
        id: `grok-video-${Date.now()}`,
        name: `grok_video_${prompt.slice(0, 16) || 'clip'}.mp4`,
        type: 'video',
        url: state.url,
        source: 'generated',
        duration: clipDuration,
      };
    }
    throw waitRanOut('xai', 'xAI Grok video', jobId);
  } catch (error) {
    kept = error instanceof TaskStillRunningError;
    throw error;
  } finally {
    providerJobs.emit({ type: 'ended', taskId: jobId, kept });
  }
};

/**
 * Collect a Grok video request the app stopped waiting for (review 4, #15). xAI calls its result
 * URLs temporary and does not say for how long. Throws TaskStillRunningError (kept) while it runs
 * or cannot be asked; a plain error when it failed, expired or is gone (404/410).
 */
export const collectGrokVideoJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const requestId = pending.taskId;
  const label = pending.label || 'xAI · Grok video';
  onStatus?.(`Asking xAI for video ${requestId}…`);
  let payload: any;
  try {
    payload = await pollGrokVideo(requestId);
  } catch (error) {
    const code = errorStatus(error);
    if (code === 404 || code === 410) throw new Error(`xAI no longer has video ${requestId} (${code}).`);
    throw statusCheckFailed('xai', label, requestId, error);
  }
  const state = readGrokVideoState(payload);
  if (state.failed) throw new Error(`xAI video ${requestId} ended without a result (${state.failed}).`);
  if (!state.url) throw waitRanOut('xai', label, requestId, String(extractVideoStatus(payload).status || '') || undefined);
  let duration = pending.duration || 5;
  try { duration = await getVideoDuration(state.url); } catch { /* keep requested */ }
  recordUsage({ provider: 'xai', model: pending.model || GROK_VIDEO_MODEL, kind: 'video', units: duration, unitLabel: 'second', note: `Grok video collected (${requestId})` });
  return {
    id: `grok-video-${requestId}`,
    name: 'grok_video.mp4',
    type: 'video',
    url: state.url,
    source: 'generated',
    duration,
  };
};
