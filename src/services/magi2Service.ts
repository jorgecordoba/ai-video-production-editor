
/**
 * MAGI-2 (Sand AI): 1080p video, 4–30 s, start frame or references (images / a motion or clay
 * reference video), optional native audio. Two hosts, both bring-your-own-key:
 *
 * Sand AI (official, https://api.sand.ai, Bearer key from platform.sand.ai)
 *   POST /v1/assets                                     multipart "file" → asset id, used as asset://<id>
 *   POST /compatible/ark/api/v3/contents/generations/tasks
 *        { model: "magi-2", content: [text, image_url(first_frame|last_frame|reference_image), video_url(reference_video)],
 *          duration 4–30, ratio, resolution, generate_audio, enhance_prompt, seed }  → { id }
 *   GET  …/tasks/{id}                                    status queued|running|succeeded|failed|cancelled, content.video_url
 *   A start frame cannot be combined with references. No "watermark" field (HTTP 400).
 *   Docs: https://platform.sand.ai/docs/ark-generations/ · $0.08/s
 *
 * WaveSpeedAI ("MAGI-2 Preview", https://api.wavespeed.ai, Bearer key from wavespeed.ai)
 *   POST /api/v3/media/uploads { filename, size, content_type } → data.upload (signed PUT) + data.download_url
 *   POST /api/v3/sand-ai/magi-2/image-to-video      { image, last_image?, prompt, aspect_ratio?, duration, generate_audio }
 *   POST /api/v3/sand-ai/magi-2/reference-to-video  { prompt, images[], videos[], aspect_ratio, duration, generate_audio }
 *   GET  /api/v3/predictions/{data.id}/result         data.status created|processing|completed|failed, data.outputs[]
 *   Docs: https://wavespeed.ai/models/sand-ai/magi-2/image-to-video · $0.08/s
 *
 * Generation requests are never sent twice: they are not idempotent and every send is billed.
 */

import { isPublicHttpsUrl } from '../utils/publicUrl.ts';
import { providerResult, uploadPlace } from '../utils/providerMedia.ts';
import { httpError } from './providerTasks.ts';
import { givenTaskId, submitPaid } from './paidSubmit.ts';
import type { RunwayPendingTask } from '../types';
import { assertProviderOn } from './modelToggles.ts';
import { errorStatus, isTransientProviderError, MAX_STATUS_CHECK_FAILURES, providerJobs, statusCheckFailed, TaskStillRunningError, waitRanOut } from './providerTasks.ts';

export const SANDAI_API_KEY_STORAGE_KEY = 'sandai_api_key';
export const WAVESPEED_API_KEY_STORAGE_KEY = 'wavespeed_api_key';
export const MAGI2_PROVIDER_STORAGE_KEY = 'magi2_provider';
export const MAGI2_MODEL_ID = 'magi-2';
export const MAGI2_PRICE_PER_SECOND_USD = 0.08;
export const MAGI2_ASPECT_RATIOS: Array<'16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '21:9'> = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];

const SANDAI_BASE = 'https://api.sand.ai';
const SANDAI_TASKS = `${SANDAI_BASE}/compatible/ark/api/v3/contents/generations/tasks`;
const WAVESPEED_BASE = 'https://api.wavespeed.ai/api/v3';

export type Magi2Host = 'sandai' | 'wavespeed';
export type Magi2HostPreference = Magi2Host | 'auto';
export type Magi2Media = { base64: string; mimeType: string } | { url: string; mimeType?: string };

export type Magi2Options = {
  /** Start frame (image-to-video). */
  image?: Magi2Media;
  /** End frame; only together with a start frame. */
  endImage?: Magi2Media;
  /** Motion / clay reference video (e.g. a previs render), 2–30 s. */
  referenceVideo?: Magi2Media;
  /** Extra reference images (characters, props). */
  referenceImages?: Magi2Media[];
  duration?: number;
  aspectRatio?: string;
  audio?: boolean;
  enhancePrompt?: boolean;
  seed?: number;
  host?: Magi2HostPreference;
};

type Deps = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; onStatus?: (message: string) => void; pollMs?: number; timeoutMs?: number };

const readKey = (storageKey: string) => {
  try { return (localStorage.getItem(storageKey) || '').trim(); } catch { return ''; }
};
export const getSandAiApiKey = () => readKey(SANDAI_API_KEY_STORAGE_KEY);
export const getWaveSpeedApiKey = () => readKey(WAVESPEED_API_KEY_STORAGE_KEY);
export const hasMagi2Key = () => Boolean(getSandAiApiKey() || getWaveSpeedApiKey());

export const getMagi2HostPreference = (): Magi2HostPreference => {
  const value = readKey(MAGI2_PROVIDER_STORAGE_KEY);
  return value === 'sandai' || value === 'wavespeed' ? value : 'auto';
};
export const setMagi2HostPreference = (value: Magi2HostPreference) => {
  try { localStorage.setItem(MAGI2_PROVIDER_STORAGE_KEY, value); } catch { /* ignore */ }
};

/** Which host runs the job: the preference if its key exists, otherwise the official API first. */
export const resolveMagi2Host = (preference: Magi2HostPreference = getMagi2HostPreference(), keys = { sandai: getSandAiApiKey(), wavespeed: getWaveSpeedApiKey() }): Magi2Host => {
  if (preference !== 'auto') {
    if (!keys[preference]) throw new Error(`MAGI-2 via ${preference === 'sandai' ? 'Sand AI' : 'WaveSpeedAI'} needs its API key (Settings → AI providers).`);
    return preference;
  }
  if (keys.sandai) return 'sandai';
  if (keys.wavespeed) return 'wavespeed';
  throw new Error('MAGI-2 needs a Sand AI or WaveSpeedAI API key. Add one in Settings → AI providers.');
};

export const clampMagi2Duration = (seconds?: number) => Math.min(30, Math.max(4, Math.round(Number.isFinite(seconds) ? Number(seconds) : 5)));

/** Price before generating: both hosts bill $0.08 per second of output. */
export const estimateMagi2CostUsd = (seconds?: number) => Math.round(clampMagi2Duration(seconds) * MAGI2_PRICE_PER_SECOND_USD * 100) / 100;
export const describeMagi2Cost = (seconds?: number) => `${clampMagi2Duration(seconds)} s × $${MAGI2_PRICE_PER_SECOND_USD.toFixed(2)} = $${estimateMagi2CostUsd(seconds).toFixed(2)}`;

const pickRatio = (ratio: string | undefined, allowed: readonly string[], fallback?: string) => (ratio && (allowed as string[]).includes(ratio) ? ratio : fallback);

// ---------------------------------------------------------------------------
// Request bodies (pure, tested)
// ---------------------------------------------------------------------------

export type Magi2Uploaded = { image?: string; endImage?: string; referenceVideo?: string; referenceImages?: string[] };

/** Mode: a reference video (or reference images without a start frame) means reference-to-video. */
export const magi2Mode = (opts: Pick<Magi2Options, 'image' | 'referenceVideo' | 'referenceImages'>) =>
  opts.referenceVideo || (!opts.image && opts.referenceImages?.length) ? 'reference' : opts.image ? 'image' : 'text';

export const buildSandAiBody = (prompt: string, opts: Magi2Options, uploaded: Magi2Uploaded) => {
  const mode = magi2Mode(opts);
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  if (mode === 'image' && uploaded.image) {
    content.push({ type: 'image_url', role: 'first_frame', image_url: { url: uploaded.image } });
    if (uploaded.endImage) content.push({ type: 'image_url', role: 'last_frame', image_url: { url: uploaded.endImage } });
  } else if (mode === 'reference') {
    // A start frame cannot be combined with references: it goes in as the first reference image.
    for (const url of [uploaded.image, ...(uploaded.referenceImages || [])].filter(Boolean) as string[]) {
      content.push({ type: 'image_url', role: 'reference_image', image_url: { url } });
    }
    if (uploaded.referenceVideo) content.push({ type: 'video_url', role: 'reference_video', video_url: { url: uploaded.referenceVideo } });
  }
  return {
    model: MAGI2_MODEL_ID,
    content,
    duration: clampMagi2Duration(opts.duration),
    ratio: pickRatio(opts.aspectRatio, MAGI2_ASPECT_RATIOS, '16:9'),
    resolution: '1080p',
    generate_audio: opts.audio !== false,
    enhance_prompt: opts.enhancePrompt !== false,
    ...(Number.isFinite(opts.seed) ? { seed: Math.round(Number(opts.seed)) } : {}),
  };
};

export const buildWaveSpeedRequest = (prompt: string, opts: Magi2Options, uploaded: Magi2Uploaded) => {
  const mode = magi2Mode(opts);
  const duration = clampMagi2Duration(opts.duration);
  const generate_audio = opts.audio !== false;
  if (mode === 'reference') {
    return {
      path: 'sand-ai/magi-2/reference-to-video',
      body: {
        prompt,
        images: ([uploaded.image, ...(uploaded.referenceImages || [])].filter(Boolean) as string[]).slice(0, 10),
        videos: uploaded.referenceVideo ? [uploaded.referenceVideo] : [],
        aspect_ratio: pickRatio(opts.aspectRatio, MAGI2_ASPECT_RATIOS, '16:9'),
        duration,
        generate_audio,
      },
    };
  }
  if (mode === 'image' && uploaded.image) {
    const ratio = pickRatio(opts.aspectRatio, ['16:9', '9:16', '1:1', '4:3', '3:4']);
    return {
      path: 'sand-ai/magi-2/image-to-video',
      body: { prompt, image: uploaded.image, ...(uploaded.endImage ? { last_image: uploaded.endImage } : {}), ...(ratio ? { aspect_ratio: ratio } : {}), duration, generate_audio },
    };
  }
  return { path: 'sand-ai/magi-2/text-to-video', body: { prompt, aspect_ratio: pickRatio(opts.aspectRatio, ['16:9', '9:16', '1:1', '4:3', '3:4'], '16:9'), duration, generate_audio } };
};

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

const toBlob = async (media: Magi2Media, f: typeof fetch) => {
  if ('base64' in media) return new Blob([Uint8Array.from(atob(media.base64), (c) => c.charCodeAt(0))], { type: media.mimeType || 'application/octet-stream' });
  const response = await f(media.url);
  if (!response.ok) throw new Error(`Could not read ${media.url} (${response.status}).`);
  return response.blob();
};

const extOf = (mime: string) => (mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('quicktime') ? 'mov' : mime.includes('webm') ? 'webm' : mime.startsWith('video') ? 'mp4' : 'bin');

const readError = async (response: Response) => {
  const text = await response.text().catch(() => '');
  try {
    const json = JSON.parse(text);
    const message = json?.error?.message || json?.message || json?.detail || json?.error;
    if (message) return typeof message === 'string' ? message : JSON.stringify(message);
  } catch { /* not JSON */ }
  return text || response.statusText;
};

const isPublicUrl = (media: Magi2Media) => 'url' in media && /^https:\/\//i.test(media.url);

const uploadSandAi = async (media: Magi2Media, name: string, key: string, f: typeof fetch) => {
  if (isPublicUrl(media)) return (media as { url: string }).url;
  const blob = await toBlob(media, f);
  const form = new FormData();
  form.append('file', blob, `${name}.${extOf(blob.type)}`);
  const response = await f(`${SANDAI_BASE}/v1/assets`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!response.ok) throw new Error(`Sand AI upload failed (${response.status}): ${await readError(response)}`);
  const json = (await response.json()) as { id?: string; assetId?: string; data?: { id?: string; assetId?: string } };
  const id = json.id || json.assetId || json.data?.id || json.data?.assetId;
  if (!id) throw new Error('Sand AI upload returned no asset id.');
  return `asset://${id}`;
};

const uploadWaveSpeed = async (media: Magi2Media, name: string, key: string, f: typeof fetch) => {
  if (isPublicUrl(media)) return (media as { url: string }).url;
  const blob = await toBlob(media, f);
  const ticket = await f(`${WAVESPEED_BASE}/media/uploads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: `${name}.${extOf(blob.type)}`, size: blob.size, content_type: blob.type || undefined }),
  });
  if (!ticket.ok) throw new Error(`WaveSpeed upload failed (${ticket.status}): ${await readError(ticket)}`);
  const data = ((await ticket.json()) as { data?: { download_url?: string; upload?: { method?: string; url?: string; headers?: Record<string, string> } } }).data;
  if (!data?.download_url || !data.upload?.url) throw new Error('WaveSpeed upload returned no upload URL.');
  const place = uploadPlace(data.upload as { url: string }, 'WaveSpeed');
  const put = await f(place.url, { method: 'PUT', headers: place.headers, body: blob });
  if (!put.ok) throw new Error(`WaveSpeed upload failed (${put.status}).`);
  return data.download_url;
};

const uploadAll = async (opts: Magi2Options, upload: (media: Magi2Media, name: string) => Promise<string>): Promise<Magi2Uploaded> => {
  const mode = magi2Mode(opts);
  const out: Magi2Uploaded = {};
  if (opts.image) out.image = await upload(opts.image, 'start');
  if (opts.endImage && mode === 'image') out.endImage = await upload(opts.endImage, 'end');
  if (opts.referenceVideo) out.referenceVideo = await upload(opts.referenceVideo, 'motion-reference');
  if (opts.referenceImages?.length && mode === 'reference') {
    out.referenceImages = [];
    for (const [i, ref] of opts.referenceImages.slice(0, 9).entries()) out.referenceImages.push(await upload(ref, `ref${i + 1}`));
  }
  return out;
};

/** Submit once; if the request itself fails in transit it is not resent (it may already be billed). */
const submitOnce = <T,>(f: typeof fetch, url: string, init: RequestInit, host: Magi2Host, duration: number, scope: number | undefined, shot: number | undefined, idOf: (answer: T) => string | undefined): Promise<T> => {
  const label = `MAGI-2 (${hostName(host)})`;
  return submitPaid({ provider: 'magi2', kind: 'video', model: MAGI2_MODEL_ID, label, duration, scope, shot }, async (sent) => {
    const response = await f(url, { ...init, headers: { ...init.headers as Record<string, string>, ...sent } });
    if (!response.ok) throw httpError(`${label} (${response.status}): ${await readError(response)}`, response.status);
    return await response.json() as T;
  }, (answer) => {
    const taskId = givenTaskId(idOf(answer));
    return { taskId, statusUrl: magi2StatusUrl(host, taskId) };
  });
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type Magi2Result = { url: string; host: Magi2Host; taskId: string; duration: number; mode: string };

/** Run one MAGI-2 generation and return the remote video URL. */
export const runMagi2 = async (prompt: string, opts: Magi2Options = {}, deps: Deps = {}): Promise<Magi2Result> => {
  if (!prompt.trim()) throw new Error('MAGI-2 needs a prompt.');
  if (opts.endImage && !opts.image) throw new Error('MAGI-2: an end frame needs a start frame.');
  const f = deps.fetch || fetch;
  const sleep = deps.sleep || defaultSleep;
  const pollMs = deps.pollMs ?? 4000;
  const timeoutMs = deps.timeoutMs ?? 30 * 60 * 1000;
  const host = resolveMagi2Host(opts.host);
  const [scope, shot] = [providerJobs.scope(), providerJobs.shot()]; // before the uploads
  const mode = magi2Mode(opts);
  const duration = clampMagi2Duration(opts.duration);
  const status = (message: string) => deps.onStatus?.(message);
  if (mode === 'reference' && opts.image) status('MAGI-2: start frame and references cannot be combined; the start frame is sent as a reference image.');

  if (host === 'sandai') {
    const key = getSandAiApiKey();
    assertProviderOn('sandai'); // Settings → Models
    status('MAGI-2 (Sand AI): uploading references…');
    const uploaded = await uploadAll(opts, (media, name) => uploadSandAi(media, name, key, f));
    status(`MAGI-2 (Sand AI): submitting (${describeMagi2Cost(duration)})…`);
    const created = await submitOnce<{ id?: string }>(f, SANDAI_TASKS, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(buildSandAiBody(prompt, opts, uploaded)) }, 'sandai', duration, scope, shot, (answer) => answer.id);
    if (!created.id) throw new Error('Sand AI returned no task id.');
    const url = await waitForMagi2Job({ host, id: created.id, key, duration, f, sleep, pollMs, timeoutMs, status, scope });
    return { url, host, taskId: created.id, duration, mode };
  }

  const key = getWaveSpeedApiKey();
  assertProviderOn('wavespeed'); // Settings → Models
  status('MAGI-2 (WaveSpeed): uploading references…');
  const uploaded = await uploadAll(opts, (media, name) => uploadWaveSpeed(media, name, key, f));
  const request = buildWaveSpeedRequest(prompt, opts, uploaded);
  status(`MAGI-2 (WaveSpeed): submitting (${describeMagi2Cost(duration)})…`);
  const created = await submitOnce<{ data?: { id?: string } }>(f, `${WAVESPEED_BASE}/${request.path}`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(request.body) }, 'wavespeed', duration, scope, shot, (answer) => answer.data?.id);
  const id = created.data?.id;
  if (!id) throw new Error('WaveSpeed returned no prediction id.');
  const url = await waitForMagi2Job({ host: 'wavespeed', id, key, duration, f, sleep, pollMs, timeoutMs, status, scope });
  return { url, host: 'wavespeed', taskId: id, duration, mode };
};

const hostName = (host: Magi2Host) => (host === 'sandai' ? 'Sand AI' : 'WaveSpeed');
const magi2StatusUrl = (host: Magi2Host, id: string) => (host === 'sandai'
  ? `${SANDAI_TASKS}/${encodeURIComponent(id)}`
  : `${WAVESPEED_BASE}/predictions/${encodeURIComponent(id)}/result`);
const hostOfStatusUrl = (url: string): Magi2Host => (url.startsWith(WAVESPEED_BASE) ? 'wavespeed' : 'sandai');

/** One status read: the video URL once done, an error once it failed, else the running status. */
const readMagi2Job = async (f: typeof fetch, statusUrl: string, key: string): Promise<{ url?: string; failed?: string; status?: string }> => {
  const host = hostOfStatusUrl(statusUrl);
  const poll = await f(statusUrl, { headers: { Authorization: `Bearer ${key}` } });
  if (!poll.ok) throw new Error(`${hostName(host)} status (${poll.status}): ${await readError(poll)}`);
  if (host === 'sandai') {
    const state = (await poll.json()) as { status?: string; content?: { video_url?: string }; error?: { message?: string } | string };
    if (state.status === 'succeeded') return state.content?.video_url ? { url: state.content.video_url } : { failed: 'Sand AI finished without a video URL' };
    if (state.status === 'failed' || state.status === 'cancelled' || state.status === 'canceled' || state.status === 'expired') {
      return { failed: `${state.status}: ${typeof state.error === 'string' ? state.error : state.error?.message || 'no reason given'}` };
    }
    return { status: state.status };
  }
  const data = ((await poll.json()) as { data?: { status?: string; outputs?: Array<string | { url?: string }>; error?: string } }).data || {};
  if (data.status === 'completed') {
    const first = data.outputs?.[0];
    const url = typeof first === 'string' ? first : first?.url;
    return url ? { url } : { failed: 'WaveSpeed finished without a video URL' };
  }
  if (['failed', 'cancelled', 'timeout', 'deleted'].includes(String(data.status))) return { failed: `${data.status}: ${data.error || 'no reason given'}` };
  return { status: data.status };
};

/**
 * Wait for an accepted (billed) job. It is listed as soon as it is accepted; a failed status check
 * is asked again, and a wait that ends without an answer throws TaskStillRunningError with the id,
 * so it stays to be collected later (review 4, #15).
 */
const waitForMagi2Job = async (job: { host: Magi2Host; id: string; key: string; duration: number; f: typeof fetch; sleep: (ms: number) => Promise<void>; pollMs: number; timeoutMs: number; status: (message: string) => void; scope: number | undefined }): Promise<string> => {
  const { host, id, key, f, sleep, status, scope } = job;
  const statusUrl = magi2StatusUrl(host, id);
  const label = `MAGI-2 (${hostName(host)})`;
  providerJobs.emit({ scope, type: 'started', task: { taskId: id, provider: 'magi2', model: MAGI2_MODEL_ID, statusUrl, kind: 'video', label: `MAGI-2 · ${hostName(host)}`, duration: job.duration, startedAt: new Date().toISOString() } });
  let kept = false;
  try {
    const started = Date.now();
    let failedChecks = 0;
    for (;;) {
      await sleep(job.pollMs);
      let state: { url?: string; failed?: string; status?: string };
      try {
        state = await readMagi2Job(f, statusUrl, key);
        failedChecks = 0;
      } catch (statusError) {
        failedChecks += 1;
        if (!isTransientProviderError(statusError) || failedChecks > MAX_STATUS_CHECK_FAILURES) throw statusCheckFailed('magi2', label, id, statusError);
        continue;
      }
      if (state.url) return providerResult(state.url, hostName(host));
      if (state.failed) throw new Error(`${label} ${state.failed}`);
      const rendering = state.status === 'running' || state.status === 'processing';
      status(`${label}: ${rendering ? 'rendering…' : 'waiting in queue…'}`);
      if (Date.now() - started > job.timeoutMs) throw waitRanOut('magi2', label, id, state.status);
    }
  } catch (error) {
    kept = error instanceof TaskStillRunningError;
    throw error;
  } finally {
    providerJobs.emit({ scope, type: 'ended', taskId: id, kept });
  }
};

/**
 * Ask for a MAGI-2 job the app stopped waiting for (review 4, #15) and return its video URL.
 * WaveSpeed keeps results for about 7 days; Sand AI does not say. Throws TaskStillRunningError
 * (kept) while it runs or cannot be asked; a plain error when it failed or is gone (404/410).
 */
export const checkMagi2Job = async (pending: RunwayPendingTask, deps: Pick<Deps, 'fetch'> = {}): Promise<string> => {
  // The saved address only says which of the two hosts has it: the key goes to the address made here.
  const host = hostOfStatusUrl(pending.statusUrl || '');
  const statusUrl = magi2StatusUrl(host, pending.taskId);
  const label = `MAGI-2 (${hostName(host)})`;
  const key = host === 'sandai' ? getSandAiApiKey() : getWaveSpeedApiKey();
  let state: { url?: string; failed?: string; status?: string };
  try {
    if (!key) throw new Error(`no ${hostName(host)} API key; add it in Settings`);
    state = await readMagi2Job(deps.fetch || fetch, statusUrl, key);
  } catch (error) {
    const code = errorStatus(error);
    if (code === 404 || code === 410) throw new Error(`${hostName(host)} no longer has MAGI-2 job ${pending.taskId} (${code}).`);
    throw statusCheckFailed('magi2', label, pending.taskId, error);
  }
  if (state.failed) throw new Error(`${label} job ${pending.taskId} ended without a result (${state.failed}).`);
  if (!state.url) throw waitRanOut('magi2', label, pending.taskId, state.status);
  return providerResult(state.url, hostName(host));
};
