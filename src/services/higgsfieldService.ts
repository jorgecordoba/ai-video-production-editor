import { httpError } from './providerTasks.ts';
import { givenTaskId, submitPaid, untilCollectableEnds, type AtEnd } from './paidSubmit.ts';
import { forItsProject } from './paidMedia.ts';
import { isProviderMedia, providerResult, uploadPlace } from '../utils/providerMedia.ts';
import { providerJobUrl } from '../utils/providerJobUrl.ts';
import { MediaItem } from '../types';
import { assertProviderOn } from './modelToggles.ts';
import { assertNotRemoved } from '../utils/removedModels.ts';
import { getVideoDuration } from '../utils/helpers';
import { recordUsage } from '../utils/usageTracker';
import { startTask } from './taskCenter';
import { errorStatus, isTransientProviderError, MAX_STATUS_CHECK_FAILURES, providerJobs, statusCheckFailed, TaskStillRunningError, waitRanOut } from './providerTasks';
import type { RunwayPendingTask } from '../types';
import { nearestAspectRatio } from './burstFrame.ts';
import { buildHiggsfieldVideoInput, getHiggsfieldApiKey } from './higgsfieldVideoModels.ts';
import { higgsfieldUsageModel, schemaVideoPath, videoModelSpec } from './videoModels.ts';

export { getHiggsfieldApiKey, getVideoProviderPreference, hasHiggsfieldApiKey, HIGGSFIELD_API_KEY_STORAGE_KEY, higgsfieldHostsVideoModel, setVideoProviderPreference, type VideoProviderPreference } from './higgsfieldVideoModels.ts';

/**
 * Higgsfield API (https://docs.higgsfield.ai) — an alternative host for the same
 * vendor models fal serves (Kling, MiniMax, Seedance, Wan, LTX…) plus Higgsfield's
 * own Soul models. Same queue shape as fal: POST /{model} → request_id +
 * status_url; poll until completed; the status payload carries images[] / video.
 *
 * Two differences matter: auth is `Key <id>:<secret>`, and inputs must be uploaded
 * first (no data: URIs) — /files/generate-upload-url → PUT → public_url.
 */

export const HIGGSFIELD_BASE_URL = 'https://api.higgsfield.ai';
const HIGGSFIELD_HOSTS = [new URL(HIGGSFIELD_BASE_URL).host];

const authHeader = () => {
  const key = (getHiggsfieldApiKey() || '').trim();
  if (!key.includes(':')) throw new Error('Higgsfield API key is missing. Add it in Settings as KEY_ID:KEY_SECRET.');
  return `Key ${key}`;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type HiggsfieldStatus = {
  status?: 'queued' | 'in_progress' | 'completed' | 'failed' | 'nsfw' | 'canceled' | string;
  request_id?: string;
  status_url?: string;
  cancel_url?: string;
  error?: string | null;
  images?: Array<{ url: string }>;
  video?: { url: string };
  audio?: { url: string };
  audios?: Array<{ url: string }>;
};

/** Upload one file and return the public URL to pass into image_url / video_url / audio_url. */
export const uploadToHiggsfield = async (file: { base64: string; mimeType: string }): Promise<string> => {
  assertProviderOn('higgsfield'); // Settings → Models: nothing is uploaded to a provider that is off
  const contentType = file.mimeType || 'image/png';
  const ticket = await fetch(`${HIGGSFIELD_BASE_URL}/files/generate-upload-url`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ content_type: contentType }),
  });
  if (!ticket.ok) throw new Error(`Higgsfield upload ticket failed (${ticket.status}): ${await ticket.text().catch(() => '')}`);
  const { public_url, upload_url, upload_headers } = (await ticket.json()) as { public_url: string; upload_url: string; upload_headers?: Record<string, string> };
  const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  // The presigned URL belongs to the storage provider — never send the Higgsfield key there.
  const place = uploadPlace({ url: upload_url, headers: upload_headers }, 'Higgsfield');
  const put = await fetch(place.url, { method: 'PUT', headers: { ...place.headers, 'Content-Type': contentType }, body: bytes });
  if (!put.ok) throw new Error(`Higgsfield upload failed (${put.status}).`);
  return public_url;
};

export const runHiggsfieldQueue = async (
  model: string,
  input: Record<string, unknown>,
  opts?: { pollIntervalMs?: number; maxChecks?: number; label?: string; estimatedMs?: number; atEnd?: AtEnd; scope?: number; shot?: number },
): Promise<HiggsfieldStatus> => {
  assertProviderOn('higgsfield'); // Settings → Models
  assertNotRemoved(model);
  const kind = /image|soul/.test(model) && !/video/.test(model) ? 'image' : 'video';
  const task = startTask({ label: opts?.label || `Higgsfield · ${model}`, kind, provider: 'higgsfield', estimatedMs: opts?.estimatedMs || 3 * 60 * 1000, message: 'Queued…' });
  // A paid video job is listed as soon as Higgsfield accepts it, so one the app stops waiting for
  // can be collected later from the Video tasks list (review 4, #15).
  let announcedId: string | null = null;
  const silent = input.sound === 'off' ? { silent: true as const } : {};
  const scope = opts?.scope ?? opts?.atEnd?.scope ?? providerJobs.scope();
  try {
    const headers = { Authorization: authHeader(), 'Content-Type': 'application/json' };
    const statusUrlOf = (answer: HiggsfieldStatus) => providerJobUrl(answer.status_url, HIGGSFIELD_HOSTS, `${HIGGSFIELD_BASE_URL}/requests/${answer.request_id}/status`);
    let state = await submitPaid<HiggsfieldStatus>({ provider: 'higgsfield', kind, model, label: opts?.label || `Higgsfield · ${model}`, duration: Number(input.duration) || undefined, ...silent, scope, shot: opts?.shot }, async (sent) => {
      const submit = await fetch(`${HIGGSFIELD_BASE_URL}/${model}`, { method: 'POST', headers: { ...headers, ...sent }, body: JSON.stringify(input) });
      if (!submit.ok) throw httpError(`Higgsfield error (${submit.status}): ${await submit.text().catch(() => submit.statusText)}`, submit.status);
      return (await submit.json()) as HiggsfieldStatus;
    }, (answer) => ({ taskId: givenTaskId(answer?.request_id), statusUrl: statusUrlOf(answer) }));
    const statusUrl = statusUrlOf(state);
    if (kind === 'video' && state.request_id) {
      announcedId = state.request_id;
      const duration = Number(input.duration);
      providerJobs.emit({ scope, type: 'started', task: {
        taskId: state.request_id,
        provider: 'higgsfield',
        model,
        statusUrl,
        kind: 'video',
        label: opts?.label || `Higgsfield · ${model}`,
        duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
        startedAt: new Date().toISOString(),
        ...silent,
      } });
    }
    const wait = async () => {
      const pollIntervalMs = opts?.pollIntervalMs ?? 5000;
      const maxChecks = opts?.maxChecks ?? 240;
      let checks = 0;
      // A failed status check is asked again; the job is paid and keeps running (review 4, #15).
      let failedChecks = 0;
      const requestId = state.request_id || 'unknown';
      const label = opts?.label || `Higgsfield ${model}`;
      while (checks < maxChecks && (state.status === 'queued' || state.status === 'in_progress' || !state.status)) {
        checks += 1;
        task.update({ message: state.status === 'in_progress' ? 'Rendering…' : 'Waiting in queue…' });
        await sleep(pollIntervalMs);
        try {
          const poll = await fetch(statusUrl, { headers: { Authorization: authHeader() } });
          if (!poll.ok) throw new Error(`Higgsfield status error (${poll.status}).`);
          state = (await poll.json()) as HiggsfieldStatus;
          failedChecks = 0;
        } catch (statusError) {
          failedChecks += 1;
          if (!isTransientProviderError(statusError) || failedChecks > MAX_STATUS_CHECK_FAILURES) throw statusCheckFailed('higgsfield', label, requestId, statusError);
        }
      }
      if (state.status === 'queued' || state.status === 'in_progress' || !state.status) throw waitRanOut('higgsfield', label, requestId, state.status);
      if (state.status !== 'completed') {
        throw new Error(state.status === 'nsfw' ? 'Higgsfield blocked the request (nsfw).' : state.error ? `Higgsfield failed: ${state.error}` : `Higgsfield ended with status ${state.status || 'unknown'}.`);
      }
      return state;
    };
    // An image is put in the project by its own request; if the wait ends without it, it is collected on the Images page (#127).
    if (kind === 'image' && state.request_id) await untilCollectableEnds({ taskId: state.request_id, provider: 'higgsfield', kind, model, statusUrl, label: opts?.label || `Higgsfield · ${model}`, duration: 0, startedAt: new Date().toISOString() }, wait, opts?.atEnd);
    else await wait();
    task.complete();
    if (announcedId) providerJobs.emit({ scope, type: 'ended', taskId: announcedId, kept: false });
    return state;
  } catch (error) {
    task.fail(error instanceof Error ? error.message : String(error));
    if (announcedId) providerJobs.emit({ scope, type: 'ended', taskId: announcedId, kept: error instanceof TaskStillRunningError });
    throw error;
  }
};

/** What Higgsfield says of a job the app stopped waiting for, once it is completed. The errors are those of its collect. */
const readEndedJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<HiggsfieldStatus> => {
  const requestId = pending.taskId;
  const label = pending.label || `Higgsfield ${pending.model || ''}`;
  onStatus?.(`Asking Higgsfield for job ${requestId}…`);
  let state: HiggsfieldStatus;
  try {
    const response = await fetch(providerJobUrl(pending.statusUrl, HIGGSFIELD_HOSTS, `${HIGGSFIELD_BASE_URL}/requests/${requestId}/status`), { headers: { Authorization: authHeader() } });
    if (!response.ok) throw new Error(`Higgsfield status error (${response.status}).`);
    state = (await response.json()) as HiggsfieldStatus;
  } catch (error) {
    const code = errorStatus(error);
    if (code === 404 || code === 410) throw new Error(`Higgsfield no longer has job ${requestId} (${code}); it expired or was deleted.`);
    throw statusCheckFailed('higgsfield', label, requestId, error);
  }
  if (state.status === 'queued' || state.status === 'in_progress' || !state.status) throw waitRanOut('higgsfield', label, requestId, state.status);
  if (state.status !== 'completed') {
    throw new Error(state.status === 'nsfw' ? `Higgsfield blocked job ${requestId} (nsfw).` : `Higgsfield job ${requestId} ended without a result (${state.error || state.status}).`);
  }
  return state;
};

/**
 * Collect a Higgsfield video job the app stopped waiting for (review 4, #15). Higgsfield keeps a
 * finished request for 7 days. Throws TaskStillRunningError (kept) while it runs or cannot be
 * asked; a plain error when it failed, was blocked, is gone (404/410) or holds no video.
 */
export const collectHiggsfieldVideoJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const requestId = pending.taskId;
  const label = pending.label || `Higgsfield ${pending.model || ''}`;
  const state = await readEndedJob(pending, onStatus);
  const videoUrl = state.video?.url;
  if (typeof videoUrl !== 'string' || !isProviderMedia(videoUrl)) throw new Error(`Higgsfield job ${requestId} finished but returned no video.`);
  let duration = pending.duration || 5;
  try { duration = await getVideoDuration(videoUrl); } catch { /* keep requested */ }
  recordUsage({ provider: 'higgsfield', model: higgsfieldUsageModel(pending.model || 'higgsfield', { seconds: pending.duration || duration, silent: pending.silent === true }), kind: 'video', units: duration, unitLabel: 'second', note: `Higgsfield job collected (${requestId})` });
  return {
    id: `hf-${requestId}`,
    name: `higgsfield_${(pending.model || 'video').replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.mp4`,
    type: 'video',
    url: videoUrl,
    source: 'generated',
    generatedBy: label,
    duration,
  };
};

/** The same for images (#127): all that the job made. */
export const collectHiggsfieldImageJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem[]> => {
  const { taskId, model = 'higgsfield', label = `Higgsfield ${model}` } = pending;
  const urls = ((await readEndedJob(pending, onStatus)).images ?? []).map((image) => image?.url).filter((url): url is string => typeof url === 'string' && isProviderMedia(url));
  if (!urls.length) throw new Error(`Higgsfield job ${taskId} finished but returned no image.`);
  recordUsage({ provider: 'higgsfield', model, kind: 'image', units: urls.length, unitLabel: 'image', note: `Higgsfield job collected (${taskId})` }, taskId);
  return urls.map((url, index) => ({
    id: `hf-image-${index ? `${index + 1}-` : ''}${taskId}`,
    name: `higgsfield_${model.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}${index ? `_${index + 1}` : ''}.png`,
    type: 'image', url, source: 'generated', generatedBy: label,
  }));
};

export const HIGGSFIELD_IMAGE_MODELS: Array<{ id: string; label: string; path: string; goodFor: string; verified?: boolean; badge?: string;
  /** With reference images it goes here, with at most these many. */
  edit?: { path: string; images: number };
  aspectRatios?: readonly string[];
}> = [
  {
    id: 'muse-image-2-hf', label: 'Muse Image 2.0 (Higgsfield)', path: 'meta/muse-image-2.0/text-to-image', edit: { path: 'meta/muse-image-2.0/edit', images: 10 },
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9'], goodFor: 'Generation and editing in one model: combines up to 10 concept refs, 1K or 2K', badge: 'New',
  },
  { id: 'soul-standard-hf', label: 'Soul (Higgsfield)', path: 'higgsfield-ai/soul/standard', goodFor: 'Fashion / editorial realism, strong aesthetic presets', verified: true },
  { id: 'soul-2-hf', label: 'Soul 2 (Higgsfield)', path: 'higgsfield-ai/soul/v2/standard', goodFor: 'Soul 2: real skin, faces and real-material close-ups (text only)', verified: true },
  { id: 'soul-cinema-hf', label: 'Soul Cinema (Higgsfield)', path: 'higgsfield-ai/soul/cinema', goodFor: 'Film-still look for storyboard frames', badge: '🎬 Cinematic' },
];

export const isHiggsfieldImageModel = (id: string | null | undefined) => HIGGSFIELD_IMAGE_MODELS.some((m) => m.id === id);
export const isHiggsfieldTextOnlyModel = (id: string | null | undefined) => HIGGSFIELD_IMAGE_MODELS.some((m) => m.id === id && !m.edit);

export const generateVideoWithHiggsfield = async (
  modelId: string,
  prompt: string,
  opts?: { image?: { base64: string; mimeType: string }; endImage?: { base64: string; mimeType: string }; duration?: number; aspectRatio?: string; resolution?: string; audio?: boolean; negativePrompt?: string },
): Promise<MediaItem> => {
  const entry = videoModelSpec(modelId);
  if (!entry?.request?.higgsfield) throw new Error(`Higgsfield does not host ${modelId}.`);
  const [scope, shot] = [providerJobs.scope(), providerJobs.shot()]; // before the uploads
  const hasImage = Boolean(opts?.image?.base64);
  const path = schemaVideoPath(entry, entry.request.higgsfield, hasImage);
  const imageUrl = hasImage ? await uploadToHiggsfield(opts!.image!) : undefined;
  const endImageUrl = hasImage && opts?.endImage?.base64 ? await uploadToHiggsfield(opts.endImage) : undefined;
  const { input, duration } = buildHiggsfieldVideoInput(modelId, prompt, { ...opts, imageUrl, endImageUrl });
  const state = await runHiggsfieldQueue(path, input, { label: `${entry.label.replace(/ \((?:FAL|Higgsfield)\)$/, '')} · Higgsfield`, estimatedMs: entry.estimatedMs, scope, shot });
  const videoUrl = state.video?.url;
  if (!videoUrl) throw new Error(`${entry.label} (Higgsfield) returned no video.`);
  providerResult(videoUrl, 'Higgsfield');
  let resolvedDuration = duration;
  try { resolvedDuration = await getVideoDuration(videoUrl); } catch { /* keep requested */ }
  recordUsage({ provider: 'higgsfield', model: higgsfieldUsageModel(path, { seconds: duration, silent: opts?.audio === false }), kind: 'video', units: resolvedDuration, unitLabel: 'second', note: `${entry.label} via Higgsfield` });
  return {
    id: `hf-${modelId}-${Date.now()}`,
    name: `${modelId.replace(/[^a-z0-9]+/gi, '_')}_${prompt.slice(0, 15) || 'clip'}.mp4`,
    type: 'video',
    url: videoUrl,
    source: 'generated',
    generatedBy: `${entry.label.replace(/ \((?:FAL|Higgsfield)\)$/, '')} · Higgsfield`,
    prompt,
    duration: resolvedDuration,
  };
};

export const generateImageWithHiggsfield = async (modelId: string, prompt: string, opts?: { aspectRatio?: string; resolution?: '720p' | '1080p' | '1k' | '2k'; references?: Array<{ base64: string; mimeType: string }> }): Promise<MediaItem> => {
  return forItsProject(async (atEnd) => {
  const model = HIGGSFIELD_IMAGE_MODELS.find((m) => m.id === modelId);
  if (!model) throw new Error(`Unknown Higgsfield image model: ${modelId}`);
  const requested = (opts?.aspectRatio || '16:9').replace(/\s/g, '');
  const ratios = model.aspectRatios ?? ['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2'];
  const [width, height] = requested.split(':').map(Number);
  const aspect = ratios.includes(requested) ? requested : model.aspectRatios && width > 0 && height > 0 ? nearestAspectRatio(width, height, [...ratios]) : requested === '4:5' ? '3:4' : '16:9';
  const references = (opts?.references ?? []).slice(0, model.edit?.images ?? 0);
  const imageUrls = await Promise.all(references.map(uploadToHiggsfield));
  const path = imageUrls.length ? model.edit!.path : model.path;
  const input = model.edit
    ? { prompt, aspect_ratio: aspect, resolution: opts?.resolution || '2k', ...(imageUrls.length ? { image_urls: imageUrls } : {}) }
    : { prompt, aspect_ratio: aspect, resolution: opts?.resolution || '1080p', batch_size: 1, enhance_prompt: false };
  const state = await runHiggsfieldQueue(path, input, { label: model.label, pollIntervalMs: 2500, maxChecks: 120, atEnd });
  const url = state.images?.[0]?.url;
  if (!url) throw new Error(`${model.label} returned no image.`);
  providerResult(url, 'Higgsfield');
  recordUsage({ provider: 'higgsfield', model: path, kind: 'image', units: 1, unitLabel: 'image', note: model.label });
  return { id: `${modelId}-${Date.now()}`, name: `${modelId}_${prompt.slice(0, 15) || 'image'}.png`, type: 'image', url, source: 'generated', generatedBy: model.label, prompt };
  });
};
