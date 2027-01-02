import { isPublicHttpsUrl } from '../utils/publicUrl.ts';
import { givenTaskId, mayHaveStarted, paidTaskLeft, submitPaid, uncollectableEnded, untilPaidTaskEnds, type AtEnd, type PaidWork } from './paidSubmit.ts';
import { isProviderMedia, uploadPlace } from '../utils/providerMedia.ts';
import type { UpscaledOutput } from '../utils/upscaleRequest.ts';
import { listedUpscale } from '../utils/usagePrice.ts';
import { alone, forItsProject } from './paidMedia.ts';
import { providerJobs, providerLabel, TaskStillRunningError } from './providerTasks.ts';
import { assertProviderOn } from './modelToggles.ts';
import type { MediaItem, RunwayPendingTask, UsageKind } from '../types';
import { recordUsage } from '../utils/usageTracker.ts';
import { trackTask } from './taskCenter.ts';
import type { RunwayVoiceRecord } from '../utils/characterVoice';
import {
  buildRunwayVideoRequest,
  isRunwayApiVideoModel,
  RUNWAY_DATA_URI_MAX,
  RUNWAY_VIDEO_SPECS,
  runwayBilledInputs,
  runwayUsageModelKey,
  type RunwayAspect,
  type RunwayAudioInput,
  type RunwayImageInput,
  type RunwayResolution,
  type RunwayVideoModel,
} from './runwayVideoRequest.ts';
import { estimateRunwayVideoCost, RUNWAY_CREDITS_USAGE_MODEL } from './runwayVideoPricing.ts';
import { buildRunwayImageRequest, estimateRunwayImageCost, RUNWAY_IMAGE_SPECS, type RunwayImageRequestInput } from './runwayImageRequest.ts';

/**
 * Runway Dev API client: Ruby (SDR -> HDR) and video generation (Gen-4.5, Seedance 2.5,
 * Kling 4.0, MiniMax H3, WAN 3.0, WAN 3.0 Prime; request bodies in runwayVideoRequest.ts).
 * Ruby is only offered through Runway's own API, not through fal.ai.
 *
 * Docs: https://docs.dev.runwayml.com (video_to_hdr + tasks endpoints)
 */

export const RUNWAY_API_BASE_URL = 'https://api.dev.runwayml.com/v1';
export const RUNWAY_API_VERSION = '2024-11-06';
export const RUNWAY_API_KEY_STORAGE_KEY = 'runway_api_key';
export const RUNWAY_RUBY_MODEL = 'ruby';
export const RUNWAY_VIDEO_MODEL: RunwayVideoModel = 'gen4.5';
export const RUNWAY_SEEDANCE_MODEL = 'seedance2_5';
export type RunwaySeedanceResolution = '480p' | '720p' | '1080p' | '4k';
export type { RunwayAspect, RunwayImageInput, RunwayResolution, RunwayVideoModel } from './runwayVideoRequest';

export type RunwayRubyOutputFormat =
  | 'hdr10'
  | 'hlg'
  | 'hdr_prores'
  | 'hdr_exr_sequence'
  | 'hdr_exr_acescg_sequence_1_3';

export type RunwayRubyProresProfile = '422' | '422 HQ' | '4444';

export const RUNWAY_RUBY_OUTPUT_FORMATS: Array<{ id: RunwayRubyOutputFormat; label: string; hint: string; extension: string }> = [
  { id: 'hdr10', label: 'HDR10 (HEVC 10-bit)', hint: 'Ready for delivery and review players.', extension: 'mp4' },
  { id: 'hlg', label: 'HLG (HEVC 10-bit)', hint: 'Broadcast-style hybrid log-gamma.', extension: 'mp4' },
  { id: 'hdr_prores', label: 'ProRes HDR (BT.2020 PQ)', hint: 'Editorial mezzanine .mov.', extension: 'mov' },
  { id: 'hdr_exr_sequence', label: 'EXR sequence (linear BT.2020)', hint: 'Half-float frames for compositing.', extension: 'zip' },
  { id: 'hdr_exr_acescg_sequence_1_3', label: 'EXR sequence (ACEScg 1.3)', hint: 'ACES-ready frames for grading.', extension: 'zip' },
];

export const getRunwayApiKeyOptional = () => {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(RUNWAY_API_KEY_STORAGE_KEY);
};

export const hasRunwayApiKey = () => Boolean(getRunwayApiKeyOptional());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type RunwayTask = {
  id: string;
  status: 'PENDING' | 'THROTTLED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  output?: string[];
  failure?: string;
  failureCode?: string;
  progress?: number;
  /** Final charge of a finished task (0 when refunded). */
  cost?: { credits?: number };
};

/**
 * Record what a finished task cost. Runway reports the final charge on the task; that is used
 * when present (units are credits). `estimate` records the app's own price table otherwise.
 */
const recordRunwayTaskUsage = (task: RunwayTask, kind: UsageKind, note: string, estimate: () => void) => {
  const credits = task.cost?.credits;
  if (typeof credits === 'number' && Number.isFinite(credits) && credits >= 0) {
    recordUsage({ provider: 'runway', model: RUNWAY_CREDITS_USAGE_MODEL, kind, units: credits, unitLabel: 'credit', note: `${note} (charged by Runway, task ${task.id})` }, task.id);
    return;
  }
  estimate();
};

/** An HTTP error answer from Runway, with its status code. */
export class RunwayHttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'RunwayHttpError';
    this.status = status;
  }
}

/**
 * The app stopped waiting for a task that may still be running (and be billed) on Runway. Callers
 * keep the task id so the result can be collected later instead of being generated and paid again.
 */
export class RunwayTaskStillRunningError extends TaskStillRunningError {
  constructor(message: string, taskId: string) {
    super(message, taskId, 'runway');
    this.name = 'RunwayTaskStillRunningError';
  }
}

/**
 * Errors worth asking again about: no answer at all (fetch's TypeError, an aborted or timed-out
 * request), an unreadable reply, a timeout, rate limiting, or a server error. Anything else (a
 * missing key, a bug) would fail the same way for 20 minutes, so it is not retried.
 */
export const isTransientRunwayError = (error: unknown) => {
  if (error instanceof RunwayHttpError) return error.status === 408 || error.status === 425 || error.status === 429 || error.status >= 500;
  if (error instanceof TypeError || error instanceof SyntaxError) return true;
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'AbortError' || name === 'TimeoutError' || name === 'NetworkError';
};

const readError = async (response: Response) => {
  const text = await response.text().catch(() => '');
  if (!text) return `${response.status} ${response.statusText}`;
  try {
    const parsed = JSON.parse(text);
    return [parsed?.error, parsed?.error?.message, parsed?.message].find((entry) => entry && typeof entry === 'string') || text;
  } catch {
    return text;
  }
};

/** What stops a call before anything is sent. Gives the key. */
const assertRunwayCanBeCalled = (method: string) => {
  // New work is a POST; reading or collecting tasks already paid for (GET) stays allowed.
  if (method.toUpperCase() === 'POST') assertProviderOn('runway'); // Settings → Models
  const apiKey = getRunwayApiKeyOptional();
  if (!apiKey) {
    throw new Error('Runway API key missing. Add it in Settings to use Runway.');
  }
  return apiKey;
};

const runwayFetch = async (path: string, init: RequestInit) => {
  const apiKey = assertRunwayCanBeCalled(init.method || 'GET');
  // With the local server, `fetch` goes through it (backend/providerTransport.ts).
  const response = await fetch(`${RUNWAY_API_BASE_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${apiKey}`, 'X-Runway-Version': RUNWAY_API_VERSION, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!response.ok) {
    throw new RunwayHttpError(`Runway API error: ${await readError(response)}`, response.status);
  }
  // DELETE answers 204 with no body.
  const text = await response.text();
  return text ? JSON.parse(text) : null;
};

export const toRunwayVideoUri = (video: { base64: string; mimeType: string }) => {
  if (video.base64.startsWith('data:')) return video.base64;
  // "video/webm;codecs=vp9", from a clip cut here: Runway takes the type alone.
  return `data:${(video.mimeType || '').split(';')[0].trim() || 'video/mp4'};base64,${video.base64}`;
};

export type RunwayRubyInput = {
  videoUri: string;
  /** Its size and length, which are what Runway bills. */
  output?: UpscaledOutput;
  outputFormat?: RunwayRubyOutputFormat;
  proresProfile?: RunwayRubyProresProfile;
  sourceName?: string;
  onStatus?: (message: string) => void;
  pollIntervalMs?: number;
  maxChecks?: number;
};

/** An address that a provider can be given as it is: public, and with nothing in it that gives access to a file. */
export const isBareVideoAddress = (url: string): boolean => url.length <= 2048 && isPublicHttpsUrl(url) && !/[?#]/.test(url);

/** The Ruby (SDR -> HDR) request. Pure: validates and builds, sends nothing. */
export const buildRunwayRubyRequest = (input: Pick<RunwayRubyInput, 'videoUri' | 'outputFormat' | 'proresProfile'>) => {
  const videoUri = input.videoUri.trim();
  if (!videoUri) {
    throw new Error('Runway Ruby requires an input video.');
  }
  if (!videoUri.startsWith('data:') && !/^(https|runway):\/\//i.test(videoUri)) {
    throw new Error('Runway Ruby requires an HTTPS video URL or base64 data URI.');
  }
  if (/^https:/i.test(videoUri) && !isBareVideoAddress(videoUri)) {
    throw new Error('Runway Ruby: the address of this video is private, or has access data in it (anything after "?" or "#"). Add the video itself instead. Nothing was sent.');
  }
  if (/^runway:/i.test(videoUri) && !/^runway:\/\/\S{1,2048}$/i.test(videoUri)) throw new Error('Not an address of Runway. Nothing was sent.');
  if (videoUri.length > RUNWAY_DATA_URI_MAX) throw new Error('Runway Ruby takes a video of up to about 3.9 MB inside the request. Nothing was sent.');
  const body: Record<string, unknown> = {
    model: RUNWAY_RUBY_MODEL,
    videoUri,
    outputFormat: input.outputFormat || 'hdr10',
  };
  if ((input.outputFormat || 'hdr10') === 'hdr_prores') {
    body.proresProfile = input.proresProfile || '422 HQ';
  }
  return { endpoint: '/video_to_hdr' as const, body };
};

/** "Runway Ruby HDR conversion (HDR10) of clip.mp4", for status lines and errors. */
export const runwayRubyTaskLabel = (input: Pick<RunwayRubyInput, 'outputFormat' | 'sourceName'>) => {
  const format = RUNWAY_RUBY_OUTPUT_FORMATS.find((entry) => entry.id === (input.outputFormat || 'hdr10'));
  return `Runway Ruby HDR conversion (${format?.label || 'HDR'})${input.sourceName ? ` of ${input.sourceName}` : ''}`;
};

const MOST_UPLOADED = 200_000_000;
const VIDEO_ENDINGS: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv' };

/** Puts a file in Runway's own store, for the ones too large to go inside a request. Gives its `runway://` address, good for 24 hours. */
export const uploadToRunway = async (dataUri: string): Promise<string> => {
  const [head, base64 = ''] = dataUri.split(/;base64,/, 2);
  const type = head.slice(5).split(';')[0].toLowerCase();
  const ending = Object.hasOwn(VIDEO_ENDINGS, type) ? VIDEO_ENDINGS[type] : null;
  if (!ending) throw new Error('Runway takes MP4, MOV, WebM and MKV videos. Nothing was sent.');
  if (base64.length * 3 / 4 > MOST_UPLOADED) throw new Error('This video is over 200 MB, the most Runway takes. Shorten it or make it smaller. Nothing was sent.');
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  // The name of the file stays on this computer.
  const ticket = await runwayFetch('/uploads', { method: 'POST', body: JSON.stringify({ filename: `video.${ending}`, type: 'ephemeral' }) }) as { uploadUrl?: unknown; fields?: unknown; runwayUri?: unknown } | null;
  if (typeof ticket?.uploadUrl !== 'string' || typeof ticket.runwayUri !== 'string' || !/^runway:\/\/\S+$/.test(ticket.runwayUri)) throw new Error('Runway did not say where to put the video. Nothing was generated.');
  // The store is not Runway: it gets the form it asks for, and never the key.
  const place = uploadPlace({ url: ticket.uploadUrl, method: 'POST' }, 'Runway', 'POST');
  const form = new FormData();
  const fields = ticket.fields && typeof ticket.fields === 'object' ? Object.entries(ticket.fields) : [];
  if (fields.length > 50 || fields.some(([name, value]) => name === 'file' || typeof value !== 'string' || value.length > 20_000)) throw new Error('Runway gave a form for the video that the app does not know. Nothing was generated.');
  for (const [name, value] of fields) form.append(name, value as string);
  form.append('file', new Blob([bytes], { type }), `video.${ending}`);
  const answer = await fetch(place.url, { method: 'POST', body: form });
  if (!answer.ok) throw new Error(`Runway could not keep the video (${answer.status}). Nothing was generated.`);
  return ticket.runwayUri;
};

export const submitRunwayRubyJob = async (input: RunwayRubyInput): Promise<string> => {
  const scope = providerJobs.scope(); // before the upload
  // Asked again before the paid step; here, before the video leaves this computer.
  const problem = providerJobs.nowhereToKeep(scope);
  if (problem) throw new Error(`${problem} Nothing was sent.`);
  const isLarge = input.videoUri.startsWith('data:') && input.videoUri.length > RUNWAY_DATA_URI_MAX;
  if (isLarge) input.onStatus?.('Uploading the video to Runway…');
  const request = buildRunwayRubyRequest(isLarge ? { ...input, videoUri: await uploadToRunway(input.videoUri) } : input);
  return submitRunwayTask(runwayRubyTaskLabel(input), request.endpoint, request.body, { kind: 'video', model: RUNWAY_RUBY_MODEL, scope }, false);
};

/** Runway task ids are UUIDs; anything else (e.g. ".." from an edited project file) is refused. */
const RUNWAY_TASK_ID = /^[A-Za-z0-9-]{1,128}$/;

export const getRunwayTask = async (taskId: string): Promise<RunwayTask> => {
  if (typeof taskId !== 'string' || !RUNWAY_TASK_ID.test(taskId)) throw new Error('Not a Runway task id.');
  return runwayFetch(`/tasks/${encodeURIComponent(taskId)}`, { method: 'GET' });
};

/** The first output of a task with a public address. Others (file:, http:, this computer, the local network) are never fetched or saved. */
export const runwayOutputUrl = (task: Pick<RunwayTask, 'output'>): string | undefined =>
  (Array.isArray(task.output) ? task.output : []).find((value): value is string => {
    if (typeof value !== 'string') return false;
    return isProviderMedia(value);
  });

const STATUS_WORDS: Record<string, string> = { PENDING: 'queued', THROTTLED: 'waiting for a free Runway slot', RUNNING: 'running' };

const formatWait = (ms: number) => (ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 1000)} s`);

type RunwayWait = {
  label?: string; pollIntervalMs?: number; maxChecks?: number; onStatus?: (message: string) => void; usageKind?: UsageKind;
  /** false: the app does not keep this task (Ruby, speech), so errors must not send the user to Collect (review 6, L8). */
  collectable?: boolean;
  /** For one without Collect (paidMedia.ts). */
  atEnd?: AtEnd;
  /** Where Collect is for this task (default: on the shot or in Video). */
  collectWhere?: string;
};

/**
 * Poll a task until it ends. `label` says what the task is doing (e.g. "Runway Seedance 2.5
 * image-to-video (720p, 5 s)"); status lines and errors start with it.
 */
export const waitForRunwayTask = (taskId: string, opts?: RunwayWait): Promise<RunwayTask> =>
  (opts?.collectable === false ? untilPaidTaskEnds(taskId, () => waitForTask(taskId, opts), opts.atEnd) : waitForTask(taskId, opts));

const waitForTask = async (
  taskId: string,
  opts?: RunwayWait,
): Promise<RunwayTask> => {
  const label = opts?.label || 'Runway task';
  const collectable = opts?.collectable !== false;
  const collectWhere = opts?.collectWhere || 'on the shot or in Video';
  const later = (taskId: string) => (collectable
    ? `collect it later (Collect, ${collectWhere}) instead of generating it again`
    : `the app does not keep this task, so check task ${taskId} in your Runway dashboard before running it again`);
  const interval = opts?.pollIntervalMs ?? 5000;
  const maxChecks = opts?.maxChecks ?? 240;
  // How long to wait in total. A failed check does not end the wait: the task keeps running (and
  // is billed) on Runway whether or not we can reach it, so only a definite answer stops us.
  const budget = interval * maxChecks;
  let waited = 0;
  let failures = 0;
  let lastStatus = 'not checked yet';
  // Without a key every check fails at once: say so and keep the task to collect later.
  if (!hasRunwayApiKey()) {
    throw new RunwayTaskStillRunningError(collectable
      ? `${label}: no Runway API key, so task ${taskId} cannot be checked. Add the key in Settings, then use Collect (${collectWhere}); the task is kept.`
      : `${label}: no Runway API key, so task ${taskId} cannot be checked. Add the key in Settings; ${later(taskId)}.`, taskId);
  }
  while (waited < budget) {
    let task: RunwayTask;
    try {
      task = await getRunwayTask(taskId);
      failures = 0;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (error instanceof RunwayHttpError && error.status === 404) {
        throw new Error(`${label}: Runway has no task ${taskId} (${reason}).`);
      }
      if (!isTransientRunwayError(error)) {
        throw new RunwayTaskStillRunningError(`${label}: could not check task ${taskId} on Runway (${reason}). It may still be running there; ${later(taskId)}.`, taskId);
      }
      failures += 1;
      const delay = Math.min(interval * 2 ** Math.min(failures, 4), 60_000);
      opts?.onStatus?.(`${label}: lost contact with Runway (${reason}); trying again in ${formatWait(delay)}…`);
      await sleep(delay);
      waited += delay;
      continue;
    }
    if (task.status === 'SUCCEEDED') return task;
    // Runway may bill a task that failed or was cancelled: record what it reports, then throw.
    if ((task.status === 'FAILED' || task.status === 'CANCELLED') && (task.cost?.credits ?? 0) > 0) {
      recordUsage({ provider: 'runway', model: RUNWAY_CREDITS_USAGE_MODEL, kind: opts?.usageKind ?? 'video', units: task.cost?.credits ?? 0, unitLabel: 'credit', note: `${label} (${task.status === 'FAILED' ? 'failed' : 'cancelled'}; charged by Runway, task ${taskId})` });
    }
    if (task.status === 'FAILED') {
      const code = task.failureCode ? ` [${task.failureCode}]` : '';
      throw new Error(`${label} failed on Runway: ${task.failure || 'no reason given'}${code} (task ${taskId}).`);
    }
    if (task.status === 'CANCELLED') throw new Error(`${label} was cancelled on Runway (task ${taskId}).`);
    lastStatus = STATUS_WORDS[task.status] || String(task.status).toLowerCase();
    const progress = typeof task.progress === 'number' ? ` ${Math.round(task.progress * 100)}%` : '';
    opts?.onStatus?.(`${label}: ${lastStatus}${progress}…`);
    await sleep(interval);
    waited += interval;
  }
  throw new RunwayTaskStillRunningError(`${label} did not finish within ${formatWait(budget)} (last status: ${failures ? 'Runway not reachable' : lastStatus}, task ${taskId}). It may still finish on Runway: ${later(taskId)}, so you don't pay twice.`, taskId);
};

/**
 * Did a failed POST certainly not start a task? Only when Runway refused it (4xx other than 408)
 * or it never left the app (no key, body too large). A lost connection, a timeout, a 5xx/408 or
 * an unreadable 2xx answer may come after Runway created — and charged — the task (review 4, L5).
 */
export const runwaySubmitMayHaveStarted = (error: unknown) => {
  if (error instanceof RunwayHttpError) return error.status >= 500 || error.status === 408;
  const name = (error as { name?: string } | null)?.name;
  return error instanceof TypeError || error instanceof SyntaxError || name === 'AbortError' || name === 'TimeoutError' || name === 'NetworkError';
};

export const runwaySubmitFailureMessage = (label: string, error: unknown, mayHaveBegun = runwaySubmitMayHaveStarted(error)) => {
  const reason = error instanceof Error ? error.message : String(error);
  if (!mayHaveBegun) return `${label} was not started. ${reason}`;
  return `${label}: Runway did not answer clearly (${reason}), so the task may have started and been charged. Check your task history in the Runway developer portal before trying again, so you don't pay twice.`;
};

/** POST a generation and return its task id; errors say which request Runway refused. */
const submitRunwayTask = async (label: string, endpoint: string, body: Record<string, unknown>, about: Omit<PaidWork, 'label' | 'provider' | 'saysLost'>, isCollectable = true): Promise<string> => {
  let submitted: { id?: unknown } | null;
  let isSent = false;
  try {
    assertRunwayCanBeCalled('POST');
    submitted = await submitPaid<{ id?: unknown } | null>(
      { ...about, provider: 'runway', label, saysLost: true },
      (sent) => { isSent = true; return runwayFetch(endpoint, { method: 'POST', headers: sent, body: JSON.stringify(body) }); },
      (answer) => ({ taskId: givenTaskId(answer?.id), isCollectable }),
    );
  } catch (error) {
    throw new Error(runwaySubmitFailureMessage(label, error, isSent && mayHaveStarted(error)));
  }
  return String(submitted!.id);
};

/** What a video request does, for status lines and errors: "Runway Kling 4.0 text-to-video (1080p, 10 s)". */
export const runwayVideoTaskLabel = (model: RunwayVideoModel, endpoint: string, resolution: RunwayResolution, duration: number, draft?: boolean) =>
  `${RUNWAY_VIDEO_SPECS[model].label} ${endpoint === '/image_to_video' ? 'image-to-video' : 'text-to-video'} (${draft ? 'draft 480p' : resolution}, ${duration} s)`;

const convertVideoToHdrWithRunwayRubyInner = async (input: RunwayRubyInput, atEnd: AtEnd): Promise<MediaItem> => {
  input.onStatus?.('Submitting to Runway Ruby…');
  const taskId = await submitRunwayRubyJob(input);
  const task = await waitForRunwayTask(taskId, {
    collectable: false,
    atEnd,
    label: runwayRubyTaskLabel(input),
    usageKind: 'edit',
    pollIntervalMs: input.pollIntervalMs,
    maxChecks: input.maxChecks,
    onStatus: input.onStatus,
  });
  const outputUrl = runwayOutputUrl(task);
  if (!outputUrl) {
    throw new Error(`${runwayRubyTaskLabel(input)} finished without an output file (task ${taskId}).`);
  }
  const format = RUNWAY_RUBY_OUTPUT_FORMATS.find((entry) => entry.id === (input.outputFormat || 'hdr10'));
  const baseName = (input.sourceName || 'video').replace(/\.[a-z0-9]+$/i, '');
  recordRunwayTaskUsage(task, 'edit', `Runway Ruby ${format?.label || 'HDR'}`, () => recordUsage({
    provider: 'runway',
    model: RUNWAY_RUBY_MODEL,
    kind: 'edit',
    units: input.output?.seconds || 0,
    unitLabel: 'second',
    listed: listedUpscale(RUNWAY_RUBY_MODEL, input.output ?? null),
    note: `Runway Ruby ${format?.label || 'HDR'}`,
  }));
  return {
    id: `runway-ruby-${Date.now()}`,
    name: `${baseName}_ruby_hdr.${format?.extension || 'mp4'}`,
    type: 'video',
    url: outputUrl,
    source: 'generated',
    generatedBy: `Runway Ruby (${format?.label || 'HDR'})`,
  };
};

export const convertVideoToHdrWithRunwayRuby = (input: RunwayRubyInput): Promise<MediaItem> =>
  trackTask({ label: 'Runway Ruby HDR', kind: 'video', provider: 'runway', estimatedMs: 180_000, message: 'Submitting…' }, (task) =>
    forItsProject((atEnd) => convertVideoToHdrWithRunwayRubyInner({
      ...input,
      onStatus: (message) => {
        task.update({ message });
        input.onStatus?.(message);
      },
    }, atEnd)));

export type RunwayVideoInput = {
  prompt: string;
  /** Start frame. `image` is the older name, kept for existing callers. */
  startImage?: RunwayImageInput;
  image?: { base64: string; mimeType: string };
  endImage?: RunwayImageInput;
  referenceImages?: RunwayImageInput[];
  ratio: RunwayAspect;
  duration: number;
  /** Defaults to Gen-4.5. */
  model?: RunwayVideoModel;
  resolution?: RunwayResolution;
  audio?: boolean;
  draft?: boolean;
  hdr?: boolean;
  /** Reference audio clips (#58). */
  referenceAudio?: RunwayAudioInput[];
  onStatus?: (message: string) => void;
  /** Called as soon as Runway accepts the task (it is billed from then on), before waiting. */
  onTaskStarted?: (task: { taskId: string; label: string }) => void;
};

/** The endpoint and body for a video input. Pure: validates and builds, sends nothing. */
export const buildRunwayVideoRequestFromInput = (input: Omit<RunwayVideoInput, 'onStatus'>) => buildRunwayVideoRequest({
  model: input.model || RUNWAY_VIDEO_MODEL,
  prompt: input.prompt,
  duration: input.duration,
  aspect: input.ratio,
  resolution: input.resolution,
  startImage: input.startImage || input.image,
  endImage: input.endImage,
  referenceImages: input.referenceImages,
  audio: input.audio,
  draft: input.draft,
  hdr: input.hdr,
  referenceAudio: input.referenceAudio,
});

/** Generate a video with any Runway model in runwayVideoRequest.ts. The output URL expires: keep a copy. */
export const generateVideoWithRunway = (input: RunwayVideoInput): Promise<MediaItem> => {
  const model = input.model || RUNWAY_VIDEO_MODEL;
  const spec = RUNWAY_VIDEO_SPECS[model];
  return trackTask({ label: spec.label, kind: 'video', provider: 'runway', estimatedMs: 180_000, message: 'Submitting…' }, async (tracked) => {
    // Build (and validate) before any network call.
    const request = buildRunwayVideoRequestFromInput(input);
    const taskLabel = runwayVideoTaskLabel(model, request.endpoint, request.resolution, input.duration, input.draft);
    const taskId = await submitRunwayTask(taskLabel, request.endpoint, request.body, { kind: 'video', model, duration: input.duration, draft: input.draft });
    input.onTaskStarted?.({ taskId, label: taskLabel });
    const task = await waitForRunwayTask(taskId, {
      label: taskLabel,
      onStatus: (status) => {
        tracked.update({ message: status });
        input.onStatus?.(status);
      },
    });
    const outputUrl = runwayOutputUrl(task);
    if (!outputUrl) throw new Error(`${taskLabel} finished without a video output (task ${taskId}).`);
    const label = model === RUNWAY_VIDEO_MODEL
      ? spec.label
      : `${spec.label}${input.draft ? ' Draft 480p' : ` ${request.resolution}`}`;
    recordRunwayTaskUsage(task, 'video', label, () => {
      // No charge reported: log the estimate in credits, so minimums and per-image credits count too.
      const promptImage = request.body.promptImage;
      const imageCount = (Array.isArray(promptImage) ? promptImage.length : promptImage ? 1 : 0)
        + (Array.isArray(request.body.references) ? request.body.references.length : 0);
      const inputs = runwayBilledInputs(model, imageCount, Array.isArray(request.body.referenceAudio) ? request.body.referenceAudio.length : 0);
      const estimate = estimateRunwayVideoCost(model, request.resolution, input.duration, { imageCount: inputs, audio: request.body.audio === true });
      if (estimate) {
        recordUsage({ provider: 'runway', model: RUNWAY_CREDITS_USAGE_MODEL, kind: 'video', units: estimate.credits, unitLabel: 'credit', note: `${label} (estimated)` });
      } else {
        recordUsage({ provider: 'runway', model: runwayUsageModelKey(model, request.resolution, request.body.audio === true), kind: 'video', units: input.duration, unitLabel: 'second', note: label });
      }
    });
    const slug = runwayItemSlug(model);
    return {
      id: `runway-${slug}-${input.draft ? 'draft-' : ''}${taskId}`,
      name: `runway_${slug}_${Date.now()}.mp4`,
      type: 'video',
      url: outputUrl,
      source: 'generated',
      generatedBy: label,
      prompt: String(request.body.promptText || ''),
      duration: input.duration,
    };
  });
};

/**
 * One image on POST /v1/text_to_image (#34). The request is built and checked before any network
 * call (prompt length, reference count); the charge Runway reports on the task is recorded, else
 * the app's price.
 */
export const generateImageWithRunway = (input: RunwayImageRequestInput & { onStatus?: (message: string) => void; /** The project session when the user pressed Generate (`providerJobs.scope()` then). */ scope?: number }): Promise<MediaItem> => {
  const spec = RUNWAY_IMAGE_SPECS[input.model];
  // The project the user started this in: its task list gets the task, even if another opens meanwhile (#35 review).
  const scope = input.scope ?? providerJobs.scope();
  return trackTask({ label: spec.label, kind: 'image', provider: 'runway', estimatedMs: 60_000, message: 'Submitting…' }, async (tracked) => {
    const request = buildRunwayImageRequest(input);
    const taskLabel = `Runway ${spec.label.replace(/ \(Runway\)$/, '')} image (${request.size}, ${request.ratio})`;
    const estimate = estimateRunwayImageCost(input.model, input.size, input.aspectRatio, request.referenceCount);
    const taskId = await submitRunwayTask(taskLabel, request.endpoint, request.body, { kind: 'image', model: spec.apiModel, estimatedCredits: estimate.credits });
    // Paid from here on: the task joins the project's task list (saved with the project and in the
    // task journal), so it can be collected in Images if the wait below ends without the image (#35).
    providerJobs.emit({ scope, type: 'started', task: { taskId, provider: 'runway', kind: 'image', label: taskLabel, startedAt: new Date().toISOString(), duration: 0, model: spec.apiModel, estimatedCredits: estimate.credits } });
    let kept = false;
    try {
      const task = await waitForRunwayTask(taskId, {
        label: taskLabel,
        pollIntervalMs: 3000,
        usageKind: 'image',
        collectWhere: RUNWAY_IMAGE_COLLECT_WHERE,
        onStatus: (status) => {
          tracked.update({ message: status });
          input.onStatus?.(status);
        },
      });
      const outputUrl = runwayOutputUrl(task);
      if (!outputUrl) throw new Error(`${taskLabel} finished without an image output (task ${taskId}).`);
      recordRunwayTaskUsage(task, 'image', taskLabel, () => {
        recordUsage({ provider: 'runway', model: RUNWAY_CREDITS_USAGE_MODEL, kind: 'image', units: estimate.credits, unitLabel: 'credit', note: `${taskLabel} (estimated)` });
      });
      return { ...runwayImageItem(spec.apiModel, taskId, outputUrl, spec.label), prompt: String(request.body.promptText || '') };
    } catch (error) {
      kept = error instanceof TaskStillRunningError;
      throw error;
    } finally {
      providerJobs.emit({ scope, type: 'ended', taskId, kept });
    }
  });
};

/** Image tasks whose cost was recorded on Collect in this app run. */
const imageUsageRecorded = new Set<string>();

/** Where a Runway image task the app stopped waiting for is collected (#35). */
export const RUNWAY_IMAGE_COLLECT_WHERE = 'in Images; the image goes to the Library';

const runwayImageItem = (apiModel: string | undefined, taskId: string, url: string, generatedBy: string): MediaItem => {
  const slug = (apiModel || 'image').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return { id: `runway-${slug}-${taskId}`, name: `runway_${slug}_${Date.now()}.png`, type: 'image', url, source: 'generated', generatedBy };
};

/** Used in media ids and file names. Seedance draft ids are parsed by runwayVideoModels.ts. */
const RUNWAY_ITEM_SLUG: Partial<Record<RunwayVideoModel, string>> = {
  'gen4.5': 'gen45',
  seedance2_5: 'seedance25',
  kling_4: 'kling4',
  hailuo3: 'hailuo3',
  wan3: 'wan3',
  wan3_prime: 'wan3prime',
};
/** The first six models keep their existing slugs; newer ones use the API id without punctuation. */
const runwayItemSlug = (model: RunwayVideoModel) => RUNWAY_ITEM_SLUG[model] || model.replace(/[^a-z0-9]/gi, '').toLowerCase();

/** The request that re-renders a Seedance 2.5 draft at full quality. Pure: validates and builds, sends nothing. */
export const buildRunwayDraftEnhanceRequest = (draftTaskId: string) => {
  if (!/^[a-zA-Z0-9-]+$/.test(draftTaskId)) throw new Error('Invalid Runway draft task id.');
  return { endpoint: '/text_to_video' as const, body: { model: RUNWAY_SEEDANCE_MODEL, draftTaskId } };
};

export const enhanceRunwaySeedanceDraft = (
  draftTaskId: string,
  duration: number,
  onStatus?: (message: string) => void,
  onTaskStarted?: (task: { taskId: string; label: string }) => void,
): Promise<MediaItem> =>
  trackTask({ label: 'Runway Seedance 2.5 Enhance', kind: 'video', provider: 'runway', estimatedMs: 180_000, message: 'Submitting…' }, async (tracked) => {
    const request = buildRunwayDraftEnhanceRequest(draftTaskId);
    const taskLabel = `Runway Seedance 2.5 draft enhancement to 1080p (${duration} s, draft task ${draftTaskId})`;
    const taskId = await submitRunwayTask(taskLabel, request.endpoint, request.body, { kind: 'draft-enhance', duration, draftTaskId });
    onTaskStarted?.({ taskId, label: taskLabel });
    const task = await waitForRunwayTask(taskId, { label: taskLabel, onStatus: (status) => {
      tracked.update({ message: status });
      onStatus?.(status);
    } });
    const outputUrl = runwayOutputUrl(task);
    if (!outputUrl) throw new Error(`${taskLabel} finished without a video output (task ${taskId}).`);
    recordRunwayTaskUsage(task, 'video', 'Runway Seedance 2.5 Draft enhancement', () => recordUsage({ provider: 'runway', model: 'seedance2_5:1080p', kind: 'video', units: duration, unitLabel: 'second', note: 'Runway Seedance 2.5 Draft enhancement (estimated)' }));
    return { id: `runway-seedance25-enhanced-${taskId}`, name: `runway_seedance25_1080p_${Date.now()}.mp4`, type: 'video', url: outputUrl, source: 'generated', generatedBy: 'Runway Seedance 2.5 Enhanced 1080p', duration, enhancedFromDraftTaskId: draftTaskId };
  });

/**
 * Collect a task started earlier (see RunwayPendingTask): wait for it like a new generation and
 * return the same kind of result. Throws RunwayTaskStillRunningError if it still isn't done.
 */
export const collectRunwayTask = (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> =>
  pending.provider && pending.provider !== 'runway'
    // Kept (a TaskStillRunningError is never dropped): collectors for other providers come next (review 4, #15).
    ? Promise.reject(new TaskStillRunningError(`Collecting ${providerLabel(pending.provider)} jobs is not available yet (job ${pending.taskId}); it is kept.`, pending.taskId, pending.provider))
    : trackTask({ label: `Collecting ${pending.label}`, kind: 'video', provider: 'runway', estimatedMs: 60_000, message: 'Checking…' }, async (tracked) => {
    const task = await waitForRunwayTask(pending.taskId, {
      label: pending.label,
      ...(pending.kind === 'image' ? { pollIntervalMs: 3000, usageKind: 'image' as const, collectWhere: RUNWAY_IMAGE_COLLECT_WHERE } : {}),
      onStatus: (status) => {
        tracked.update({ message: status });
        onStatus?.(status);
      },
    });
    const outputUrl = runwayOutputUrl(task);
    if (pending.kind === 'image') {
      if (!outputUrl) throw new Error(`${pending.label} finished without an image output (task ${pending.taskId}).`);
      // Once per task in this app run: a Collect whose result was dropped (another project opened
      // meanwhile) and collected again does not count the cost twice (#35 review). No charge
      // reported: the estimate kept on the task when it started.
      if (!imageUsageRecorded.has(pending.taskId)) {
        imageUsageRecorded.add(pending.taskId);
        recordRunwayTaskUsage(task, 'image', `${pending.label} (collected later)`, () => {
          if (pending.estimatedCredits && Number.isFinite(pending.estimatedCredits)) {
            recordUsage({ provider: 'runway', model: RUNWAY_CREDITS_USAGE_MODEL, kind: 'image', units: pending.estimatedCredits, unitLabel: 'credit', note: `${pending.label} (collected later; estimated)` }, task.id);
          }
        });
      }
      const spec = Object.values(RUNWAY_IMAGE_SPECS).find((entry) => entry.apiModel === pending.model);
      return runwayImageItem(pending.model, pending.taskId, outputUrl, spec?.label || 'Runway image');
    }
    if (!outputUrl) throw new Error(`${pending.label} finished without a video output (task ${pending.taskId}).`);
    // No estimate fallback: the original resolution isn't stored, and Runway reports the cost.
    recordRunwayTaskUsage(task, 'video', `${pending.label} (collected later)`, () => undefined);
    if (pending.kind === 'draft-enhance') {
      return { id: `runway-seedance25-enhanced-${pending.taskId}`, name: `runway_seedance25_1080p_${Date.now()}.mp4`, type: 'video', url: outputUrl, source: 'generated', generatedBy: 'Runway Seedance 2.5 Enhanced 1080p', duration: pending.duration, ...(pending.draftTaskId ? { enhancedFromDraftTaskId: pending.draftTaskId } : {}) };
    }
    const model = (isRunwayApiVideoModel(pending.model) ? pending.model : RUNWAY_VIDEO_MODEL) as RunwayVideoModel;
    const slug = runwayItemSlug(model);
    return {
      id: `runway-${slug}-${pending.draft && RUNWAY_VIDEO_SPECS[model].draft ? 'draft-' : ''}${pending.taskId}`,
      name: `runway_${slug}_${Date.now()}.mp4`,
      type: 'video',
      url: outputUrl,
      source: 'generated',
      generatedBy: pending.label,
      duration: pending.duration,
    };
  });

/** Custom voices of the Runway organization (GET /v1/voices, all pages). Presets are not listed by the API. */
export const listRunwayVoices = async (): Promise<RunwayVoiceRecord[]> => {
  const voices: RunwayVoiceRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const query = `limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const data = await runwayFetch(`/voices?${query}`, { method: 'GET' }) as { data?: RunwayVoiceRecord[]; hasMore?: boolean; nextCursor?: string | null };
    voices.push(...(data?.data || []));
    if (!data?.hasMore || !data.nextCursor) break;
    cursor = data.nextCursor;
  }
  return voices;
};

/** A sound the app stopped waiting for (#127), which has no list of its own: paidJobCheck.ts. */
export const collectRunwaySound = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const task = await waitForTask(pending.taskId, { label: pending.label, pollIntervalMs: 1000, maxChecks: 1, collectable: false, usageKind: 'audio', onStatus });
  const url = runwayOutputUrl(task);
  if (!url) throw new Error(`Runway task ${pending.taskId} finished without a sound.`);
  recordRunwayTaskUsage(task, 'audio', pending.label, () => undefined);
  return { id: `runway-speech-${pending.taskId}`, name: 'runway_speech.mp3', type: 'audio', url, source: 'generated', generatedBy: `Runway ${pending.model || ''}`.trim() };
};

/** The same for an HDR file of Ruby (#127): the address says which of its formats it is. */
export const collectRunwayRuby = async (pending: RunwayPendingTask, onStatus?: (message: string) => void): Promise<MediaItem> => {
  const task = await waitForTask(pending.taskId, { label: pending.label, pollIntervalMs: 1000, maxChecks: 1, collectable: false, usageKind: 'edit', onStatus });
  const url = runwayOutputUrl(task);
  if (!url) throw new Error(`Runway task ${pending.taskId} finished without an output file.`);
  recordRunwayTaskUsage(task, 'edit', pending.label, () => undefined);
  const extension = /\.(mp4|mov|zip)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() ?? 'mp4';
  return { id: `runway-ruby-${pending.taskId}`, name: `video_ruby_hdr.${extension}`, type: 'video', url, source: 'generated', generatedBy: 'Runway Ruby' };
};

/** Speak a line with POST /v1/text_to_speech (body from buildRunwaySpeechBody). The output URL expires: keep a copy. */
export const generateSpeechWithRunway = (body: Record<string, unknown>, opts?: { label?: string; onStatus?: (message: string) => void; /** Only to hear a voice: it is of no project. */ isSample?: boolean }): Promise<MediaItem> =>
  trackTask({ label: opts?.label || 'Runway speech', kind: 'audio', provider: 'runway', estimatedMs: 30_000, message: 'Submitting…' }, (tracked) => (opts?.isSample ? alone : forItsProject)(async (atEnd) => {
    const text = String(body.promptText || '');
    const model = String(body.model || 'eleven_v4');
    const taskLabel = `${opts?.label || 'Runway speech'} (Runway text-to-speech, ${model}, ${text.length} characters)`;
    const taskId = await submitRunwayTask(taskLabel, '/text_to_speech', body, { kind: 'audio', model }, false);
    const task = await waitForRunwayTask(taskId, {
      collectable: false,
      atEnd,
      label: taskLabel,
      pollIntervalMs: 2000,
      usageKind: 'audio',
      onStatus: (status) => {
        tracked.update({ message: status });
        opts?.onStatus?.(status);
      },
    });
    const outputUrl = runwayOutputUrl(task);
    if (!outputUrl) throw new Error(`${taskLabel} finished without an audio output (task ${taskId}).`);
    recordRunwayTaskUsage(task, 'audio', `${opts?.label || 'Runway speech'} (${text.length} characters)`, () => recordUsage({ provider: 'runway', model, kind: 'audio', units: 1, unitLabel: 'request', note: `${opts?.label || 'Runway speech'} (${text.length} characters)` }));
    return {
      id: `runway-speech-${taskId}`,
      name: `runway_speech_${Date.now()}.mp3`,
      type: 'audio',
      url: outputUrl,
      source: 'generated',
      generatedBy: `Runway ${model}`,
      prompt: text,
    };
  }));

/** One custom voice (GET /v1/voices/{id}). */
export const getRunwayVoice = async (id: string): Promise<RunwayVoiceRecord> =>
  runwayFetch(`/voices/${encodeURIComponent(id)}`, { method: 'GET' });

/** Hear a voice described in text before creating it (POST /v1/voices/preview; the URL lasts 24 h). */
/** The voice preview request body. Pure. */
export const buildRunwayVoicePreviewBody = (prompt: string, model: string) => ({ prompt, model });

export const previewRunwayVoice = async (prompt: string, model: string): Promise<{ url: string; durationSecs: number }> => {
  assertRunwayCanBeCalled('POST');
  return submitPaid({ provider: 'runway', kind: 'audio', model, label: 'Runway voice preview' }, (sent) => runwayFetch('/voices/preview', { method: 'POST', headers: sent, body: JSON.stringify(buildRunwayVoicePreviewBody(prompt, model)) }));
};

/** The `model` of a voice in the record of paid work: its id is one of a voice, not of a task. */
export const RUNWAY_VOICE = 'voice';

/** Create a custom voice (POST /v1/voices, body from buildRunwayVoiceFromText/Audio); it starts PROCESSING. */
export const createRunwayVoice = async (body: Record<string, unknown>): Promise<string> => {
  assertRunwayCanBeCalled('POST');
  let created: { id?: string };
  try {
    created = await submitPaid({ provider: 'runway', kind: 'other', model: RUNWAY_VOICE, label: 'Runway voice', saysLost: true }, (sent) => runwayFetch('/voices', { method: 'POST', headers: sent, body: JSON.stringify(body) }) as Promise<{ id?: string }>, (answer) => ({ taskId: givenTaskId(answer?.id), isCollectable: false }));
  } catch (error) {
    // A timeout, network error or 5xx may come after Runway created (and charged for) the voice.
    if (isTransientRunwayError(error) || mayHaveStarted(error)) throw new RunwayVoiceOutcomeUnknownError(error instanceof Error ? error.message : String(error));
    throw error;
  }
  return created.id!;
};

/** The create request failed in a way that does not say whether Runway made the voice (review 6, L14). */
export class RunwayVoiceOutcomeUnknownError extends Error {
  constructor(reason: string) {
    super(`Runway did not answer the create request (${reason}), so the voice may exist anyway. Check the voice list before you press Create again.`);
    this.name = 'RunwayVoiceOutcomeUnknownError';
  }
}

/** A voice that exists on Runway but whose status could not be confirmed: never create it again. */
export class RunwayVoiceUnconfirmedError extends Error {
  readonly voiceId: string;

  constructor(voiceId: string, reason: string) {
    super(`The voice was created on Runway (id ${voiceId}), but its status could not be checked (${reason}). It appears in the voice list when Runway finishes; do not create it again.`);
    this.voiceId = voiceId;
    this.name = 'RunwayVoiceUnconfirmedError';
  }
}

/**
 * Poll a new voice until it is READY (or FAILED). Transient errors (network, 5xx, 429) are asked
 * again, as for tasks: the voice already exists, so giving up on one hiccup led to a duplicate
 * when the user pressed Create again (review 4, #14).
 */
export const waitForRunwayVoice = async (id: string, opts?: { intervalMs?: number; maxChecks?: number; onStatus?: (message: string) => void }): Promise<RunwayVoiceRecord> => {
  const maxChecks = opts?.maxChecks ?? 120;
  for (let check = 0; check < maxChecks; check += 1) {
    let voice: RunwayVoiceRecord;
    try {
      voice = await getRunwayVoice(id);
    } catch (error) {
      if (!isTransientRunwayError(error) || check === maxChecks - 1) {
        void paidTaskLeft(id);
        throw new RunwayVoiceUnconfirmedError(id, error instanceof Error ? error.message : String(error));
      }
      opts?.onStatus?.('Runway did not answer; checking the voice again…');
      await sleep(opts?.intervalMs ?? 3000);
      continue;
    }
    if (voice.status === 'READY' || voice.status === 'FAILED') void uncollectableEnded(id);
    if (voice.status === 'READY') return voice;
    if (voice.status === 'FAILED') throw new Error(`Runway could not create the voice: ${voice.failureReason || 'no details'}`);
    opts?.onStatus?.('Runway is processing the voice…');
    await sleep(opts?.intervalMs ?? 3000);
  }
  void paidTaskLeft(id);
  throw new Error('Runway is still processing the voice. Refresh the list later.');
};

export const updateRunwayVoice = async (id: string, patch: { name?: string; description?: string | null }): Promise<RunwayVoiceRecord> =>
  runwayFetch(`/voices/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const deleteRunwayVoice = async (id: string): Promise<void> => {
  await runwayFetch(`/voices/${encodeURIComponent(id)}`, { method: 'DELETE' });
};
