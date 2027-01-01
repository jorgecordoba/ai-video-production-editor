import { providerResult } from '../utils/providerMedia.ts';
import { httpError } from './providerTasks.ts';
import { submitPaid, untilCollectableEnds } from './paidSubmit.ts';
import { forItsProject } from './paidMedia.ts';
import { isProviderAddress } from '../utils/providerJobUrl.ts';
import type { MediaItem, RunwayPendingTask } from '../types';
import { assertProviderOn } from './modelToggles.ts';
import { errorStatus, isTransientProviderError, MAX_STATUS_CHECK_FAILURES, providerJobs, statusCheckFailed, TaskStillRunningError, waitRanOut } from './providerTasks';
import { recordUsage } from '../utils/usageTracker';
import { listedImages } from '../utils/usagePrice.ts';
import { startTask } from './taskCenter';
import { MACHGEN_VIDEO_MODELS, buildMachgenVideoInput, machgenReferenceLimit, type MachgenImageModelId, type MachgenVideoModelId } from './machgenModels';

export { MACHGEN_VIDEO_MODELS, type MachgenImageModelId, type MachgenVideoModelId, type MachgenVideoSpec } from './machgenModels';

/**
 * MachGen (machgen.ai): fast inference for open image and video models, including
 * MiniMax H3 Turbo. REST API at https://api.machgen.ai:
 *   POST /api/v0/upload            multipart "file" → { artifact_path } (use as "@input/<path>")
 *   POST /api/v0/generate          TaskInput → { task_id }
 *   GET  /api/v0/tasks/{id}        status PENDING | RUNNING | COMPLETED | FAILED
 *   GET  /api/v0/assets/{id}       the result (needs the key, so it is fetched into a blob URL)
 * The key looks like MGA_<key_id>:<secret> and is sent as a bearer token.
 * Docs: https://www.machgen.ai/docs/rest_api (upload path from the official machgen-client 0.2.0).
 */

export const MACHGEN_API_KEY_STORAGE_KEY = 'machgen_api_key';
const BASE_URL = 'https://api.machgen.ai';

export const getMachgenApiKey = () => {
  try {
    return (localStorage.getItem(MACHGEN_API_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
};

const authHeaders = () => {
  const key = getMachgenApiKey();
  if (!key) throw new Error('MachGen API key is missing. Add it in Settings → AI providers (MGA_…).');
  return { Authorization: `Bearer ${key}` };
};

const readError = async (response: Response) => {
  const text = await response.text().catch(() => '');
  try {
    const detail = JSON.parse(text)?.detail;
    if (detail) return typeof detail === 'string' ? detail : JSON.stringify(detail);
  } catch {
    /* not JSON */
  }
  return text || response.statusText;
};

// ---------------------------------------------------------------------------
// Upload, submit, wait, download
// ---------------------------------------------------------------------------

/** Upload an image and return the "@input/…" reference MachGen accepts in src_image_urls. */
export const uploadToMachgen = async (image: { base64: string; mimeType: string }, name = 'reference.png') => {
  assertProviderOn('machgen'); // Settings → Models: nothing is uploaded to a provider that is off
  const bytes = Uint8Array.from(atob(image.base64), (c) => c.charCodeAt(0));
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: image.mimeType || 'image/png' }), name);
  const response = await fetch(`${BASE_URL}/api/v0/upload`, { method: 'POST', headers: authHeaders(), body: form });
  if (!response.ok) throw new Error(`MachGen upload failed (${response.status}): ${await readError(response)}`);
  const { artifact_path } = (await response.json()) as { artifact_path?: string };
  if (!artifact_path) throw new Error('MachGen upload returned no artifact path.');
  return `@input/${artifact_path}`;
};

type MachgenTaskStatus = {
  task_id: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  error_msg?: string | null;
  task_output?: Record<string, string> | null;
  metadata?: { duration_secs?: number; width?: number; height?: number } & Record<string, unknown>;
  progress?: { percent?: number; fraction?: number } & Record<string, unknown>;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const readMachgenTask = async (taskId: string): Promise<MachgenTaskStatus> => {
  const poll = await fetch(`${BASE_URL}/api/v0/tasks/${encodeURIComponent(taskId)}`, { headers: authHeaders() });
  if (!poll.ok) throw new Error(`MachGen status (${poll.status}): ${await readError(poll)}`);
  return (await poll.json()) as MachgenTaskStatus;
};

/**
 * Submit a task and wait for it; reports progress in the Activity center. MachGen charges at
 * submit, so after that a failed status check is asked again, and a wait that ends without an
 * answer throws TaskStillRunningError with the task id (review 4, #15). `follow` says where the task
 * is listed meanwhile, and gives what is made of its end.
 */
export const runMachgenTask = async <T,>(input: Record<string, unknown>, label: string, kind: 'image' | 'video', follow: (taskId: string, wait: () => Promise<MachgenTaskStatus>) => Promise<T>, scope = providerJobs.scope(), shot = providerJobs.shot()): Promise<T> => {
  assertProviderOn('machgen'); // Settings → Models
  const task = startTask({ label: `MachGen · ${label}`, kind, provider: 'machgen', estimatedMs: kind === 'video' ? 90 * 1000 : 15 * 1000, message: 'Queued…' });
  try {
    const headers = { ...authHeaders(), 'Content-Type': 'application/json' };
    const taskId = await submitPaid({ provider: 'machgen', kind, model: typeof input.model === 'string' ? input.model : undefined, label: `MachGen · ${label}`, scope, shot }, async (sent) => {
      const submit = await fetch(`${BASE_URL}/api/v0/generate`, { method: 'POST', headers: { ...headers, ...sent }, body: JSON.stringify(input) });
      if (!submit.ok) throw httpError(`MachGen (${submit.status}): ${await readError(submit)}`, submit.status);
      const answer = (await submit.json()) as { task_id?: string };
      if (!answer.task_id) throw new Error('MachGen returned no task id.');
      return answer.task_id;
    }, (id) => ({ taskId: id }));
    const result = await follow(taskId, async () => {
      const started = Date.now();
      const timeoutMs = kind === 'video' ? 30 * 60 * 1000 : 5 * 60 * 1000;
      let failedChecks = 0;
      for (;;) {
        await sleep(kind === 'video' ? 2500 : 1200);
        let state: MachgenTaskStatus;
        try {
          state = await readMachgenTask(taskId);
          failedChecks = 0;
        } catch (statusError) {
          failedChecks += 1;
          if (!isTransientProviderError(statusError) || failedChecks > MAX_STATUS_CHECK_FAILURES) throw statusCheckFailed('machgen', `MachGen · ${label}`, taskId, statusError);
          continue;
        }
        if (state.status === 'COMPLETED') return state;
        if (state.status === 'FAILED') throw new Error(`MachGen failed: ${state.error_msg || 'unknown error'}`);
        task.update({ message: state.status === 'RUNNING' ? 'Rendering…' : 'Waiting in queue…' });
        if (Date.now() - started > timeoutMs) throw waitRanOut('machgen', `MachGen · ${label}`, taskId, state.status);
      }
    });
    task.complete();
    return result;
  } catch (error) {
    task.fail(error instanceof Error ? error.message : String(error));
    throw error;
  }
};

/** Results need the key, so download them into a blob URL. */
const downloadAsset = async (state: MachgenTaskStatus, kind: 'image' | 'video') => {
  const assetUrl = state.task_output?.[kind] || Object.values(state.task_output || {})[0] || `${BASE_URL}/api/v0/assets/${state.task_id}`;
  const url = assetUrl.startsWith('http') ? assetUrl : `${BASE_URL}${assetUrl.startsWith('/') ? '' : '/'}${assetUrl}`;
  const response = await fetch(providerResult(url, 'MachGen'), { headers: isProviderAddress(url, [new URL(BASE_URL).host]) ? authHeaders() : {} });
  if (!response.ok) throw new Error(`MachGen download failed (${response.status}).`);
  return URL.createObjectURL(await response.blob());
};

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

export type MachgenVideoOptions = {
  duration?: number;
  aspectRatio?: string;
  height?: number;
  audio?: boolean;
  seed?: number;
  enhancePrompt?: boolean;
  startImage?: { base64: string; mimeType: string };
  endImage?: { base64: string; mimeType: string };
  /** Reference-to-video subjects (MiniMax H3 / Turbo, Vidu); address them as @ref1, @ref2… */
  references?: Array<{ base64: string; mimeType: string }>;
};

export const generateVideoWithMachgen = async (model: MachgenVideoModelId, prompt: string, opts: MachgenVideoOptions = {}): Promise<MediaItem> => {
  const spec = MACHGEN_VIDEO_MODELS[model];
  const [scope, shot] = [providerJobs.scope(), providerJobs.shot()]; // before the uploads
  const uploads: { startUrls?: string[]; referenceUrls?: string[] } = {};
  if (opts.startImage) {
    uploads.startUrls = [await uploadToMachgen(opts.startImage, 'start.png')];
    if (opts.endImage && spec.endFrame) uploads.startUrls.push(await uploadToMachgen(opts.endImage, 'end.png'));
  } else if (opts.references?.length) {
    uploads.referenceUrls = [];
    for (const [index, ref] of opts.references.slice(0, machgenReferenceLimit(model)).entries()) {
      uploads.referenceUrls.push(await uploadToMachgen(ref, `ref${index + 1}.png`));
    }
  }
  const { input, duration } = buildMachgenVideoInput(model, prompt, opts, uploads);

  // Listed as soon as MachGen accepts (and charges) the task, until its video is downloaded, so
  // one the app stops waiting for can be collected later from the Video tasks list (review 4, #15).
  const label = `${model} ${input.task_type}`;
  let announcedId: string | null = null;
  let state: MachgenTaskStatus;
  let url: string;
  try {
    state = await runMachgenTask(input, label, 'video', (taskId, wait) => {
      announcedId = taskId;
      providerJobs.emit({ scope, type: 'started', task: { taskId, provider: 'machgen', model, kind: 'video', label: `MachGen · ${label}`, duration, startedAt: new Date().toISOString() } });
      return wait();
    }, scope, shot);
    try {
      url = await downloadAsset(state, 'video');
    } catch (downloadError) {
      throw statusCheckFailed('machgen', `MachGen · ${label}`, state.task_id, downloadError);
    }
  } catch (error) {
    if (announcedId) providerJobs.emit({ scope, type: 'ended', taskId: announcedId, kept: error instanceof TaskStillRunningError });
    throw error;
  }
  if (announcedId) providerJobs.emit({ scope, type: 'ended', taskId: announcedId, kept: false });
  const seconds = typeof state.metadata?.duration_secs === 'number' ? state.metadata.duration_secs : duration;
  recordUsage({ provider: 'machgen', model, kind: 'video', units: seconds, unitLabel: 'second', note: `MachGen ${model} ${input.task_type}` });
  return {
    id: `machgen-${model.toLowerCase()}-${Date.now()}`,
    name: `machgen_${model.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${prompt.slice(0, 15) || 'clip'}.mp4`,
    type: 'video',
    url,
    source: 'generated',
    duration: seconds,
    generatedBy: `${model} (MachGen)`,
    prompt,
  } as MediaItem;
};

/** The file of a task the app stopped waiting for. The errors are those of its collect. */
const collectMachgenResult = async (pending: RunwayPendingTask, kind: 'image' | 'video', onStatus?: (message: string) => void): Promise<{ url: string; state: MachgenTaskStatus }> => {
  const taskId = pending.taskId;
  const label = pending.label || `MachGen ${kind}`;
  const gone = (error: unknown) => {
    const code = errorStatus(error);
    return code === 404 || code === 410 ? new Error(`MachGen no longer has task ${taskId} (${code}).`) : null;
  };
  onStatus?.(`Asking MachGen for task ${taskId}…`);
  let state: MachgenTaskStatus;
  try {
    state = await readMachgenTask(taskId);
  } catch (error) {
    throw gone(error) || statusCheckFailed('machgen', label, taskId, error);
  }
  if (state.status === 'FAILED') throw new Error(`MachGen task ${taskId} failed (${state.error_msg || 'unknown error'}); MachGen refunds failed tasks.`);
  if (state.status !== 'COMPLETED') throw waitRanOut('machgen', label, taskId, state.status);
  let url: string;
  try {
    url = await downloadAsset({ ...state, task_id: state.task_id || taskId }, kind);
  } catch (error) {
    throw gone(error) || statusCheckFailed('machgen', label, taskId, error);
  }
  return { url, state };
};

/**
 * Collect a MachGen video task the app stopped waiting for (review 4, #15). MachGen does not
 * document how long it keeps results. Throws TaskStillRunningError (kept) while it runs or cannot
 * be asked or downloaded; a plain error when it failed or is gone (404/410).
 */
export const collectMachgenVideoJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const taskId = pending.taskId;
  const label = pending.label || 'MachGen video';
  const { url, state } = await collectMachgenResult(pending, 'video', onStatus);
  const seconds = typeof state.metadata?.duration_secs === 'number' ? state.metadata.duration_secs : pending.duration || 5;
  recordUsage({ provider: 'machgen', model: pending.model || 'machgen', kind: 'video', units: seconds, unitLabel: 'second', note: `MachGen task collected (${taskId})` });
  return {
    id: `machgen-${taskId}`,
    name: `machgen_${(pending.model || 'video').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.mp4`,
    type: 'video',
    url,
    source: 'generated',
    duration: seconds,
    generatedBy: label,
  } as MediaItem;
};

/** The same for images (#127). */
export const collectMachgenImageJob = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const { taskId, model = 'machgen', label = 'MachGen image' } = pending;
  const { url } = await collectMachgenResult(pending, 'image', onStatus);
  recordUsage({ provider: 'machgen', model, kind: 'image', units: 1, unitLabel: 'image', note: `MachGen task collected (${taskId})` }, taskId);
  return { id: `machgen-image-${taskId}`, name: `machgen_${model.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.jpg`, type: 'image', url, source: 'generated', generatedBy: label };
};

const IMAGE_SIZES: Record<string, [number, number]> = {
  '16:9': [1344, 768],
  '9:16': [768, 1344],
  '1:1': [1024, 1024],
  '4:3': [1152, 864],
  '3:4': [864, 1152],
};

export const generateImageWithMachgen = async (
  model: MachgenImageModelId,
  prompt: string,
  opts: { aspectRatio?: string; imageSize?: '1K' | '2K' | '4K'; seed?: number; references?: Array<{ base64: string; mimeType: string }> } = {}
): Promise<MediaItem> => {
  return forItsProject(async (atEnd) => {
  const [baseW, baseH] = IMAGE_SIZES[opts.aspectRatio || '16:9'] || IMAGE_SIZES['16:9'];
  const scale = opts.imageSize === '2K' ? 1.5 : opts.imageSize === '4K' ? 2 : 1;
  const round = (value: number) => Math.round((value * scale) / 16) * 16;
  const input: Record<string, unknown> = {
    model,
    prompt,
    task_type: 'T2I',
    image_config: { width: round(baseW), height: round(baseH) },
  };
  if (typeof opts.seed === 'number') input.seed = opts.seed;
  if (opts.references?.length && model === 'FLUX.2-dev') {
    const urls: string[] = [];
    for (const [index, ref] of opts.references.slice(0, 4).entries()) urls.push(await uploadToMachgen(ref, `ref${index + 1}.png`));
    input.task_type = 'I2I';
    input.src_image_urls = urls;
  }
  const label = `${model} ${input.task_type}`;
  // Put in the project by this request; if the wait ends without it, it is collected on the Images page (#127).
  const url = await runMachgenTask(input, label, 'image', (taskId, wait) => untilCollectableEnds({ taskId, provider: 'machgen', model, kind: 'image', label: `MachGen · ${label}`, duration: 0, startedAt: new Date().toISOString() }, async () => {
    const state = await wait();
    try {
      return await downloadAsset(state, 'image');
    } catch (downloadError) {
      throw statusCheckFailed('machgen', `MachGen · ${label}`, taskId, downloadError);
    }
  }, atEnd), atEnd.scope);
  recordUsage({ provider: 'machgen', model, kind: input.task_type === 'I2I' ? 'edit' : 'image', units: 1, unitLabel: 'image', note: `MachGen ${model} ${input.task_type}`,
    listed: listedImages(model === 'FLUX.2-dev' ? 'machgen-flux2-dev' : 'machgen-hidream-o1', { imageSize: opts.imageSize || '1K', aspectRatio: opts.aspectRatio || '16:9' }) });
  return {
    id: `machgen-${model.toLowerCase()}-${Date.now()}`,
    name: `machgen_${model.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${prompt.slice(0, 16) || 'image'}.jpg`,
    type: 'image',
    url,
    source: 'generated',
    generatedBy: `${model} (MachGen)`,
    prompt,
  } as MediaItem;
  });
};
