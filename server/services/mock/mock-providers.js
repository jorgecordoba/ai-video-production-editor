/**
 * What the providers would answer, made here (#124). Nothing is kept: a job is all in its id (mock-media.js), so one that
 * was waiting when the app closed is collected afterwards, as with a real provider.
 *
 * In a prompt: `[[mock:ambiguous]]` the connection is lost and nobody knows whether the work began, `[[mock:slow]]` it
 * takes a minute, or the seconds of `[[mock:slow=20]]`, `[[mock:fail=moderation]]`, `[[mock:fail=quota]]` and `[[mock:fail=server]]` it is refused.
 */
const { createHash } = require('node:crypto');
const { MOCK_HOST, routeOf } = require('./provider-mode');
const { MARK, readId, writeId } = require('./mock-media');

const QUICK_MS = 1500;
const SLOW_MS = 60_000;
const EXTENSIONS = { video: 'mp4', image: 'png', audio: 'mp3' };
const REASONS = {
  moderation: 'Mock: the prompt was refused by moderation.',
  quota: 'Mock: the account has no credit left.',
  server: 'Mock: the provider had an internal error.',
};
const STATUS = { moderation: 422, quota: 402, server: 500 };

const json = (body, status = 200) => ({ status, type: 'application/json', body: JSON.stringify(body) });
/** The connection is lost after the request went out. */
const LOST = { lost: true };

const tagsIn = (text) => [...text.matchAll(/\[\[mock:([a-z]+)(?:=([a-z]+|\d{1,3}))?\]\]/gi)].map(([, name, value]) => [name.toLowerCase(), value?.toLowerCase()]);

/** Every value of a request with one of these names, however deep it is. */
const find = (value, names, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 8) return undefined;
  for (const name of names) if (value[name] !== undefined && value[name] !== null) return value[name];
  for (const child of Object.values(value)) {
    const found = find(child, names, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
};

const NAMED = { square: [1, 1], landscape: [16, 9], portrait: [9, 16] };
const LINES = { '360p': 360, '480p': 480, '540p': 540, '580p': 580, '720p': 720, '768p': 768, '1080p': 1080, '2k': 1440, '1440p': 1440, '4k': 2160, '2160p': 2160 };
/** The size of an image sent inside the request: a video "as its image" has its shape. */
const sizeOfPicture = (text) => {
  const data = /(?:data:image\/[\w.+-]+;base64,|"(?:imageBytes|bytesBase64Encoded|data)":")([A-Za-z0-9+/=]{40,})/.exec(text)?.[1];
  if (!data) return null;
  const bytes = Buffer.from(data.slice(0, 200_000), 'base64');
  if (bytes.length < 24) return null;
  if (bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2)) {
    if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xc3) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
  }
  return null;
};
/** Even, and no larger than is quick to make: 4K is asked of a mock only to see its shape. */
const sized = (width, height, longest) => {
  const scale = Math.min(1, longest / Math.max(width, height));
  const even = (value) => Math.max(64, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
};
const sizeOf = (body, text, kind) => {
  const longest = kind === 'image' ? 2560 : 1920;
  const asked = find(body, ['image_size', 'size', 'aspect_ratio', 'aspectRatio', 'ratio']);
  if (asked && typeof asked === 'object' && asked.width > 0 && asked.height > 0) return sized(Number(asked.width), Number(asked.height), longest);
  const [, a, b] = /^(\d+(?:\.\d+)?)\s*[:x*]\s*(\d+(?:\.\d+)?)$/i.exec(String(asked ?? '')) ?? [];
  if (Number(a) >= 64 && Number(b) >= 64) return sized(Number(a), Number(b), longest);
  const [, name, left, right] = /^([a-z]+)(?:_hd)?(?:_(\d+)_(\d+))?$/i.exec(String(asked ?? '')) ?? [];
  let shape = Number(a) && Number(b) ? [Number(a), Number(b)] : NAMED[name] && left ? (name === 'portrait' ? [Math.min(left, right), Math.max(left, right)] : [Math.max(left, right), Math.min(left, right)]) : NAMED[name];
  shape ??= sizeOfPicture(text) ?? [16, 9];
  if (!(shape[0] > 0 && shape[1] > 0)) shape = [16, 9];
  const short = LINES[String(find(body, ['resolution', 'imageSize', 'image_resolution']) ?? '').toLowerCase()] ?? (kind === 'image' ? 1024 : 720);
  const ratio = Math.min(4, Math.max(0.25, shape[0] / shape[1]));
  return ratio >= 1 ? sized(short * ratio, short, longest) : sized(short, short / ratio, longest);
};
const secondsOf = (body) => {
  const seconds = Number.parseFloat(find(body, ['duration', 'durationSeconds', 'duration_seconds', 'seconds', 'music_length_ms']));
  return seconds > 0 ? Math.max(0.5, seconds > 1000 ? seconds / 1000 : seconds) : 5;
};
const countOf = (body) => Math.min(8, Math.max(1, Math.round(Number(find(body, ['num_images', 'numberOfImages', 'sampleCount', 'max_images', 'numberOfVideos', 'num_outputs', 'num_samples', 'n', 'outputCount'])) || 1)));

const kindOf = (model, body) => {
  if (/3d|trellis|rodin|meshy|world|train|lora-fast/i.test(model)) return null;
  if (/image-to-image|text-to-image|\/edit\b/i.test(model)) return 'image';
  if (/video|veo|kling|seedance|reframe|aurora|omni|lipsync|avatar|animate|i2v|t2v|ray-/i.test(model)) return 'video';
  if (/audio|music|speech|tts|sfx|voice|sound|foley/i.test(model)) return 'audio';
  return find(body, ['duration', 'video_url', 'video']) !== undefined ? 'video' : 'image';
};

/** Text for a schema: the first allowed value, one or two entries, the name of the field. */
const fillSchema = (schema, name = 'text', depth = 0, budget = { left: 10_000 }) => {
  budget.left -= 1;
  if (!schema || typeof schema !== 'object' || depth > 12 || budget.left < 0) return null;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  const type = String(Array.isArray(schema.type) ? schema.type[0] : schema.type ?? (schema.properties ? 'object' : 'string')).toLowerCase();
  if (type === 'object') return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, child]) => [key, fillSchema(child, key, depth + 1, budget)]));
  if (type === 'array') return Array.from({ length: Math.min(8, Math.max(1, Number(schema.minItems) || 1)) }, () => fillSchema(schema.items, name, depth + 1, budget));
  if (type === 'number' || type === 'integer') return Number(schema.minimum) || 1;
  if (type === 'boolean') return false;
  return `Mock ${name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`;
};

const mediaUrl = (id, kind, index = 0) => `https://${MOCK_HOST}/${id}/${index}.${EXTENSIONS[kind]}?alt=media`;
const urlsOf = (job) => Array.from({ length: job.count }, (_, index) => mediaUrl(job.id, job.kind, index));

const readBody = (text) => { try { return JSON.parse(text) ?? {}; } catch { return {}; } };

/**
 * The answer to a request, or null when the mock does not know it. `media(job, index)` gives the bytes of a file, for the
 * providers that send it inside the answer.
 */
const answerFor = async ({ url: address, method = 'GET', body: text = '' }, { now = Date.now(), media }) => {
  const url = new URL(address);
  const path = decodeURIComponent(url.pathname);
  const body = readBody(text);
  const isNew = method === 'POST';
  const { provider, model: named } = routeOf(address);
  const known = readId(path);
  const tags = tagsIn(text);
  if (isNew && tags.some(([tag]) => tag === 'ambiguous')) return LOST;
  const outcome = tags.find(([tag, value]) => tag === 'fail' && REASONS[value])?.[1] ?? 'ok';

  const slow = tags.find(([tag]) => tag === 'slow');
  const waitMs = slow ? (Number(slow[1]) * 1000 || SLOW_MS) : QUICK_MS;

  /** Writes down new work. */
  const start = (kind, model) => {
    const { width, height } = kind === 'audio' ? { width: 64, height: 64 } : sizeOf(body, text, kind);
    const seconds = Math.min(kind === 'audio' ? 600 : 120, secondsOf(body));
    const id = writeId({
      kind, seconds: kind === 'image' ? 0 : seconds, width, height, count: kind === 'video' ? 1 : countOf(body), outcome,
      readyAt: now + waitMs, seed: createHash('sha256').update(text).digest('hex').slice(0, 4), model,
    });
    return readId(id);
  };
  const isReady = known && now >= known.readyAt;
  /** Some answers wait for the work instead of naming a job. */
  const waited = async (job) => { await new Promise((done) => { setTimeout(done, Math.max(0, job.readyAt - now)); }); return job; };
  const refused = (shape) => json(shape(REASONS[outcome]), STATUS[outcome]);

  if (provider === 'fal') {
    if (/storage/.test(path) || url.hostname.startsWith('rest.')) return isNew ? json({ upload_url: `https://${MOCK_HOST}/upload`, file_url: `https://${MOCK_HOST}/upload` }) : null;
    const result = (job) => {
      if (job.outcome !== 'ok') return json({ detail: [{ msg: REASONS[job.outcome], type: job.outcome === 'moderation' ? 'content_policy_violation' : job.outcome }] }, STATUS[job.outcome]);
      const files = urlsOf(job).map((file) => (job.kind === 'audio' ? { url: file } : { url: file, width: job.width, height: job.height }));
      return json({ [job.kind === 'image' ? 'images' : job.kind]: job.kind === 'image' || files.length > 1 ? files : files[0] });
    };
    if (known) {
      if (/\/cancel$/.test(path)) return json({ status: 'CANCELLATION_REQUESTED' });
      const base = `https://queue.fal.run/${named}/requests/${known.id}`;
      if (/\/status$/.test(path)) return json({ status: isReady ? 'COMPLETED' : 'IN_PROGRESS', request_id: known.id, response_url: base, status_url: `${base}/status` });
      return isReady ? result(known) : json({ detail: 'Request is still in progress' }, 400);
    }
    const kind = isNew && named ? kindOf(named, body) : null;
    if (!kind) return null;
    if (outcome === 'quota') return json({ detail: REASONS.quota }, 403);
    const job = start(kind, named);
    if (url.hostname === 'fal.run') return result(await waited(job));
    const base = `https://queue.fal.run/${named}/requests/${job.id}`;
    return json({ status: 'IN_QUEUE', request_id: job.id, response_url: base, status_url: `${base}/status`, cancel_url: `${base}/cancel` });
  }

  if (provider === 'runway') {
    // Voices: nothing is kept, so each one is ready as soon as it is asked for.
    if (/\/voices\/preview$/.test(path) && isNew) return outcome === 'ok' ? json({ url: urlsOf(await waited(start('audio', 'voice')))[0], durationSecs: 5 }) : json({ error: REASONS[outcome] }, STATUS[outcome]);
    if (/\/voices\/[^/]+$/.test(path) && known) return method === 'DELETE' ? { status: 204, type: 'application/json', body: '' } : json(known.outcome === 'ok' ? { id: known.id, name: 'Mock voice', status: 'READY' } : { id: known.id, name: 'Mock voice', status: 'FAILED', failureReason: REASONS[known.outcome] });
    if (known && method === 'DELETE') return { status: 204, type: 'application/json', body: '' };
    if (known) {
      const task = { id: known.id, createdAt: new Date(known.readyAt - QUICK_MS).toISOString(), cost: { credits: 0 } };
      if (!isReady) return json({ ...task, status: 'RUNNING', progress: 0.5 });
      return json(known.outcome === 'ok' ? { ...task, status: 'SUCCEEDED', output: urlsOf(known) } : { ...task, status: 'FAILED', failure: REASONS[known.outcome], failureCode: known.outcome === 'moderation' ? 'SAFETY.INPUT.TEXT' : 'INTERNAL' });
    }
    if (/\/organization$/.test(path)) return json({ creditBalance: 0, tier: { maxMonthlyCreditSpend: 0, models: {} } });
    if (/\/voices$/.test(path) && !isNew) return json({ data: [], hasMore: false, nextCursor: null });
    const endpoint = /^\/v1\/([a-z_]+)$/.exec(path)?.[1];
    if (isNew && endpoint === 'uploads') return json({ uploadUrl: `https://${MOCK_HOST}/upload`, fields: {}, runwayUri: 'runway://mock-upload' });
    if (!isNew || !endpoint) return null;
    const kind = /speech|sound|voice/.test(endpoint) ? 'audio' : /to_image$/.test(endpoint) ? 'image' : 'video';
    if (outcome === 'quota') return json({ error: REASONS.quota }, 402);
    return json({ id: start(kind, body.model ?? endpoint).id });
  }

  if (provider === 'gemini') {
    const shape = (message) => ({ error: { code: STATUS[outcome], status: outcome === 'quota' ? 'RESOURCE_EXHAUSTED' : outcome === 'server' ? 'INTERNAL' : 'INVALID_ARGUMENT', message } });
    if (/\/operations\//.test(path) && known) {
      const name = path.replace(/^\/v1(beta|alpha)?\//, '');
      if (!isReady) return json({ name });
      if (known.outcome !== 'ok') return json({ name, done: true, error: { code: 3, message: REASONS[known.outcome] } });
      return json({ name, done: true, response: { generateVideoResponse: { generatedSamples: urlsOf(known).map((uri) => ({ video: { uri } })) } } });
    }
    if (/\/interactions$/.test(path) && isNew) {
      if (outcome !== 'ok') return refused(shape);
      const job = await waited(start('video', body.model ?? 'gemini-omni'));
      return json({ id: job.id, status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: (await media(job, 0)).body.toString('base64') }] }] });
    }
    if (/^\/upload\/.*\/files$/.test(path) && isNew) return { ...json({}), headers: { 'x-goog-upload-url': `https://${MOCK_HOST}/upload`, 'x-goog-upload-status': 'active' } };
    if (/\/models$/.test(path) && !isNew) return json({ models: [] });
    const [, model, action] = /\/models\/([^/:]+):(\w+)$/.exec(path) ?? [];
    if (!isNew || !model) return null;
    if (action === 'predictLongRunning') return json({ name: `models/${model}/operations/${start('video', model).id}` });
    if (outcome === 'quota' || outcome === 'server') return refused(shape);
    if (/embedcontents?$/i.test(action)) {
      const values = () => ({ values: Array.from({ length: Math.min(4096, Math.max(1, Math.round(Number(find(body, ['outputDimensionality']))) || 768)) }, (_, index) => Math.sin(index + text.length)) });
      return json(action === 'embedContent' ? { embedding: values() } : { embeddings: (body.requests ?? [{}]).map(values) });
    }
    if (action === 'predict') {
      const job = await waited(start('image', model));
      return json({ predictions: outcome === 'ok' ? await Promise.all(Array.from({ length: job.count }, async (_, index) => ({ mimeType: 'image/png', bytesBase64Encoded: (await media(job, index)).body.toString('base64') }))) : [] });
    }
    if (action !== 'generateContent' && action !== 'streamGenerateContent') return null;
    let parts;
    const config = body.generationConfig ?? {};
    const wants = (config.responseModalities ?? []).map((name) => String(name).toUpperCase());
    if (outcome === 'moderation') return json({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT', blockReasonMessage: REASONS.moderation }, candidates: [] });
    if (wants.includes('AUDIO') || /tts/.test(model)) {
      const sound = Buffer.alloc(24_000 * 2 * 2);
      for (let at = 0; at < sound.length / 2; at += 1) sound.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 330 * at) / 24_000)), at * 2);
      // The app puts the samples in a file of its own: the mark is a click at their end.
      sound.write(MARK, sound.length - MARK.length - (MARK.length % 2), 'latin1');
      parts = [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: sound.toString('base64') } }];
    } else if (wants.includes('IMAGE') || /image|banana/.test(model)) {
      const job = await waited(start('image', model));
      parts = [{ inlineData: { mimeType: 'image/png', data: (await media(job, 0)).body.toString('base64') } }];
    } else {
      const schema = config.responseSchema ?? config.responseJsonSchema;
      parts = [{ text: schema ? JSON.stringify(fillSchema(schema)) : /json/.test(config.responseMimeType ?? '') ? '{}' : 'Mock answer: no model was asked.' }];
    }
    const answer = { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 }, modelVersion: 'mock' };
    return action === 'streamGenerateContent' ? { status: 200, type: 'text/event-stream', body: `data: ${JSON.stringify(answer)}\r\n\r\n` } : json(answer);
  }

  if (provider === 'replicate') {
    const prediction = (job, status, more = {}) => json({ id: job.id, status, output: null, error: null, urls: { get: `https://api.replicate.com/v1/predictions/${job.id}`, cancel: `https://api.replicate.com/v1/predictions/${job.id}/cancel` }, ...more }, status === 'starting' ? 201 : 200);
    if (known) {
      if (/\/cancel$/.test(path)) return prediction(known, 'canceled');
      if (!isReady) return prediction(known, 'processing');
      return known.outcome === 'ok' ? prediction(known, 'succeeded', { output: known.count > 1 ? urlsOf(known) : urlsOf(known)[0] }) : prediction(known, 'failed', { error: REASONS[known.outcome] });
    }
    if (!isNew || !/\/predictions$/.test(path)) return null;
    const model = named ?? String(body.version ?? '').split(':')[0];
    // A version alone says nothing of its model: what goes in tells what comes out.
    const isVersion = /^[0-9a-f]{32,64}$/.test(model);
    const kind = isVersion ? (find(body, ['audio']) !== undefined ? null : find(body, ['video', 'mp4']) !== undefined ? 'video' : 'image') : model.includes('/') && !/gpt-\d(?!.*image)|claude|llama|gemini-\d(?!.*image)|whisper/.test(model) ? kindOf(model, body) : null;
    if (!kind) return null;
    return outcome === 'quota' ? json({ title: 'Insufficient credit', detail: REASONS.quota, status: 402 }, 402) : prediction(start(kind, isVersion ? 'replicate-model' : model), 'starting');
  }

  if (provider === 'byteplus') {
    const shape = (message) => ({ error: { code: outcome === 'moderation' ? 'InputTextSensitiveContentDetected' : outcome, message } });
    if (known) return json(!isReady ? { id: known.id, status: 'running' } : known.outcome === 'ok'
      ? { id: known.id, status: 'succeeded', duration: known.seconds, content: { video_url: urlsOf(known)[0] } }
      : { id: known.id, status: 'failed', error: { code: known.outcome, message: REASONS[known.outcome] } });
    if (isNew && /\/images\/generations$/.test(path)) return outcome === 'ok' ? json({ data: urlsOf(await waited(start('image', body.model ?? 'seedream'))).map((file) => ({ url: file })) }) : refused(shape);
    if (isNew && /\/contents\/generations\/tasks$/.test(path)) return json({ id: start('video', body.model ?? 'seedance').id });
    return null;
  }

  if (provider === 'xai') {
    const shape = (error) => ({ code: outcome, error });
    if (known) return json(!isReady ? { status: 'pending' } : known.outcome === 'ok' ? { status: 'done', video: { url: urlsOf(known)[0], duration: known.seconds } } : { status: 'failed', error: REASONS[known.outcome] });
    if (!isNew) return null;
    if (/\/images\/(generations|edits)$/.test(path)) return outcome === 'ok' ? json({ data: urlsOf(await waited(start('image', body.model ?? 'grok-image'))).map((file) => ({ url: file })) }) : refused(shape);
    if (/\/videos\/(generations|edits)$/.test(path)) return json({ request_id: start('video', body.model ?? 'grok-video').id });
    return null;
  }

  if (provider === 'elevenlabs') {
    if (/\/voices$/.test(path) && !isNew) return json({ voices: [{ voice_id: 'mock', name: 'Mock voice', category: 'premade', labels: {}, preview_url: null }] });
    if (/\/models$/.test(path) && !isNew) return json([]);
    const isVoice = /\/(text-to-voice(\/design)?|voices\/add)$/.test(path);
    if (!isNew || !(isVoice || /\/(text-to-speech|sound-generation|music)(\/|$)/.test(path))) return null;
    if (outcome !== 'ok') return refused((message) => ({ detail: { status: outcome, message } }));
    if (isVoice && !path.endsWith('/design')) return json({ voice_id: 'mock', requires_verification: false });
    if (isVoice) {
      const job = await waited(start('audio', 'voice-design'));
      return json({ text: 'This is a mock voice. '.repeat(6).trim(), previews: [{ audio_base_64: (await media(job, 0)).body.toString('base64'), generated_voice_id: 'mock', media_type: 'audio/mpeg', duration_secs: job.seconds, language: 'en' }] });
    }
    const { type, body: sound } = await media(await waited(start('audio', body.model_id ?? 'elevenlabs')), 0);
    return { status: 200, type, body: sound };
  }
  return null;
};

module.exports = { answerFor, fillSchema };
