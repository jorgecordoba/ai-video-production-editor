/**
 * What every page sends to a provider, for every model (#113): each case is run over the app without its page, its files
 * go up to nowhere, and the request that would be paid is written down and refused. `generationDispatch.test.ts` compares
 * it with tests/fixtures/provider-requests.json, recorded before the pages shared one dispatch.
 */
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/** One picture per role: the same pixel, told apart by what follows it. */
const picture = (name) => ({ base64: Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from(`<<${name}>>`)]).toString('base64'), mimeType: 'image/png' });
const file = (name, mimeType) => ({ base64: Buffer.from(`<<${name}>>`).toString('base64'), mimeType });
const asUrl = ({ base64, mimeType }) => `data:${mimeType};base64,${base64}`;
const nameIn = (bytes) => /<<([\w-]+)>>/.exec(Buffer.from(bytes).toString('latin1'))?.[1];

/** Files as their names, and nothing that changes from one run to the next. */
const readable = (value, key = '') => {
  if (typeof value === 'string') {
    const [, type, data] = /^data:([\w/+.;=-]+?);base64,(.*)$/s.exec(value) ?? [];
    if (data) return `<${type} ${nameIn(Buffer.from(data, 'base64')) ?? 'file'}>`;
    if (value.length > 60 && /^[A-Za-z0-9+/=]+$/.test(value)) return `<${nameIn(Buffer.from(value, 'base64')) ?? 'file'}>`;
    return value.replace(/^(ai-video-[a-z-]+)-\d+$/, '$1');
  }
  if (Array.isArray(value)) return value.map((entry) => readable(entry, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, entry]) => [name, readable(entry, name)]));
  return /seed$/i.test(key) && typeof value === 'number' ? '<seed>' : value;
};

const KEYS = ['fal_api_key', 'replicate_api_key', 'replicate_api_token', 'gemini_api_key', 'openai_api_key', 'xai_api_key', 'byteplus_api_key', 'machgen_api_key', 'runway_api_key', 'ltx_api_key', 'higgsfield_api_key', 'elevenlabs_api_key', 'sandai_api_key', 'wavespeed_api_key'];

/** Every node of the app's own ComfyUI workflows. */
const NODES = [...new Set(globSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/**/*.{ts,tsx,json}')).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/class_type['"]?\s*:\s*['"]([^'"]+)/g)].map(([, name]) => name)))];

/** One no provider's client tries again. */
const refusal = () => {
  const said = 'written down: PERMISSION_DENIED';
  return Response.json({ detail: said, error: { message: said }, message: said }, { status: 422 });
};

/** Runs `run` and gives what it asked for: the paid request, or that it was refused before one. */
const recorder = (app) => {
  let uploads = [];
  let paid = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (address, options) => {
    const url = String(address?.url ?? address);
    if (/^(data|blob):/.test(url)) return realFetch(address, options);
    const method = (options?.method ?? address?.method ?? 'GET').toUpperCase();
    const raw = options?.body ?? (address instanceof Request && method !== 'GET' ? await address.clone().arrayBuffer() : undefined);
    if (url.startsWith('https://files.example.com/up/')) {
      const bytes = raw instanceof Blob ? Buffer.from(await raw.arrayBuffer()) : raw instanceof FormData ? Buffer.concat(await Promise.all([...raw.values()].map(async (part) => (typeof part === 'string' ? Buffer.alloc(0) : Buffer.from(await part.arrayBuffer()))))) : Buffer.from(raw ?? '');
      uploads[Number(url.split('/').pop())] = nameIn(bytes) ?? 'file';
      return Response.json({ file: { uri: url, name: 'files/1', state: 'ACTIVE' } });
    }
    if (/\/storage\/|\/upload|\/files$/.test(url)) {
      const at = `https://files.example.com/up/${uploads.push('file') - 1}`;
      if (raw instanceof FormData) { const [content] = [...raw.values()].filter((part) => typeof part !== 'string'); uploads[uploads.length - 1] = content ? nameIn(Buffer.from(await content.arrayBuffer())) ?? 'file' : 'file'; }
      return Response.json({ upload_url: at, file_url: at, uploadUrl: at, runwayUri: at, fields: {}, url: at, artifact_path: at, name: at, urls: { get: at }, id: 'f' }, { headers: { 'x-goog-upload-url': at } });
    }
    // A ComfyUI that has every node.
    if (url.endsWith('/object_info')) return Response.json(Object.fromEntries(NODES.map((name) => [name, {}])));
    if (method === 'GET') return Response.json({ detail: 'not here' }, { status: 404 });
    if (raw instanceof FormData) {
      const parts = await Promise.all([...raw].map(async ([name, part]) => [name, typeof part === 'string' ? part : `<${nameIn(Buffer.from(await part.arrayBuffer())) ?? 'file'}>`]));
      paid.push({ url, body: Object.fromEntries(parts) });
      return refusal();
    }
    const text = typeof raw === 'string' ? raw : raw ? Buffer.from(raw instanceof ArrayBuffer ? raw : await new Response(raw).arrayBuffer()).toString('utf8') : '';
    let body = text;
    try { body = JSON.parse(text); } catch { /* as it is */ }
    // A whole ComfyUI graph is long: its names say what went in, its print whether anything else changed.
    if (body?.prompt && url.endsWith('/prompt')) {
      const graph = JSON.stringify(readable(body.prompt)).replace(/https:\/\/files\.example\.com\/up\/(\d+)/g, (_, at) => `<uploaded ${uploads[at]}>`);
      body = { graph: createHash('sha256').update(graph).digest('hex').slice(0, 16), pictures: [...new Set(graph.match(/<uploaded [\w-]+>/g))] };
    }
    paid.push({ url: url.replace(/([?&]key=)[^&]+/, '$1…'), body });
    return refusal();
  };
  return async (run) => {
    uploads = [];
    paid = [];
    try { await run(); } catch { /* every request is refused */ }
    const named = (value) => JSON.parse(JSON.stringify(readable(value)).replace(/https:\/\/files\.example\.com\/up\/(\d+)/g, (_, at) => `<uploaded ${uploads[at]}>`));
    return paid.length ? paid.map(named) : 'refused';
  };
};

/** Each request once, and the cases that send it: what the fixture keeps. */
export const packed = (written) => {
  const requests = [];
  const at = new Map();
  const cases = Object.fromEntries(Object.entries(written).map(([name, sent]) => [name, sent === 'refused' ? sent : sent.map((request) => {
    const text = JSON.stringify(request);
    if (!at.has(text)) at.set(text, requests.push(text) - 1);
    return at.get(text);
  }).join(' ')]));
  return `{\n"requests": [\n${requests.join(',\n')}\n],\n"cases": ${JSON.stringify(cases, null, 0).replace(/","/g, '",\n"')}\n}\n`;
};
export const unpacked = ({ requests, cases }) => Object.fromEntries(Object.entries(cases).map(([name, sent]) => [name, sent === 'refused' ? sent : String(sent).split(' ').map((index) => requests[index])]));

export const MODULES = {
  session: 'project/session.ts', writers: 'project/lifecycle/sessionWriters.ts', state: 'hub/state.ts', models: 'hub/models.ts', shotImage: 'hub/shotImage.ts', references: 'hub/referenceRender.ts',
  marketing: 'hub/marketing.ts', marketingInputs: 'utils/marketingImageInputs.ts', edits: 'hub/editModels.ts', film: 'hub/filmShot.ts',
};

/** How the Images and Video pages ask for a model: `{ models, request }` each, and the Images page's `limits` and `ratios`. */
export const recordRequests = async (app, { images, videos }) => {
  for (const key of KEYS) localStorage.setItem(key, 'made-up');
  localStorage.setItem('higgsfield_api_key', 'made-up:made-up'); // Its key and its secret.
  // Runway only takes calls from the desktop app.
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 Electron/42.0.0', language: 'en-US', onLine: true } });
  const written = {};
  const record = recorder(app);
  const note = async (name, run) => { written[name] = await record(run); };
  const { state } = app;
  state.setUseGeminiContextMemory(false);
  state.setUseStoryboardContinuityAutoRefine(false);
  state.setUseFilmingContinuityAutoRefine(false);
  const [base, one, two, mood, start, end, sketch] = ['base', 'one', 'two', 'mood', 'start', 'end', 'sketch'].map(picture);
  const many = Array.from({ length: 11 }, (_, index) => picture(`ref-${index + 1}`));
  const video = file('motion', 'video/mp4');
  const sound = file('sound', 'audio/mpeg');
  const PROMPT = 'A lamp by the window';

  const person = (id, name, image) => ({ id, type: 'character', name, prompt: name, description: name, imageUrl: asUrl(image) });
  const crowd = many.map((image, index) => person(`p${index}`, `Person ${index + 1}`, image));
  const place = { id: 'e1', type: 'environment', name: 'Harbour', prompt: 'Harbour', description: 'Harbour', imageUrl: asUrl(picture('place')) };
  const shot = (more) => ({ shot: 1, sceneNumber: 1, prompt: PROMPT, description: PROMPT, motionPrompt: 'The camera moves', characters: [], environment: null, usePreviousShotContext: false, ...more });
  const open = (shots, references = []) => {
    app.writers.startProjectSession('/p');
    app.session.resetReferences(references);
    app.session.resetShotPrompts(shots);
    app.session.setStoryBible({ ...app.session.INITIAL_BIBLE, title: 'P' });
  };
  const settings = ({ size, ratio, lora }) => {
    state.setImageSize(size);
    state.setReferenceAspectRatio(ratio);
    state.setReferenceLoraUrl(lora ? 'https://files.example.com/style.safetensors' : '');
  };
  const LOOKS = [{ size: '1K', ratio: '16:9' }, { size: '4K', ratio: '3:4', lora: true }, { size: '2K', ratio: '235:100', wide: true }];
  const imageModels = app.models.REFERENCE_MODEL_OPTIONS.map(({ id }) => id);

  for (const look of LOOKS) {
    const label = `${look.size} ${look.ratio}`;
    for (const model of imageModels) {
      settings(look);
      state.setReferenceImageModel(model);
      for (const [what, more, references] of [
        ['text', {}, []],
        ['cast', { characters: ['Marta', 'Teo'], environment: 'Harbour' }, [person('c1', 'Marta', one), person('c2', 'Teo', two), place]],
        ['cast and sketch', { characters: ['Marta'], sketchUrl: asUrl(sketch) }, [person('c1', 'Marta', one)]],
        ['crowd', { characters: crowd.map(({ name }) => name) }, crowd],
        ['pose and sketch', { characters: ['Marta'], sketchUrl: asUrl(sketch), openPoseReferenceUrl: asUrl(picture('pose')) }, [person('c1', 'Marta', one)]],
      ].slice(0, look.wide ? 2 : 5)) {
        open([shot(more)], references);
        await note(`storyboard | ${model} | ${label} | ${what}`, () => app.shotImage.handleGenerateShotImage(1));
      }
      open([]);
      for (const [what, image, moods] of [['text', undefined, []], ['base and moodboard', asUrl(base), [asUrl(mood)]], ['many', asUrl(base), many.map(asUrl)]]) {
        await note(`concept | ${model} | ${label} | ${what}`, () => app.references.generateReferenceImage(PROMPT, look.ratio, image, undefined, { moodboardUrls: moods }));
      }
    }
    for (const { id: model } of app.models.MARKETING_PICKER_OPTIONS) {
      settings(look);
      const canEdit = ['draw-things', 'flux-3-klein-local', 'flux-2-klein-4b-local', 'qwen-image-21-local', 'qwen-image-21-turbo-local'].includes(model);
      for (const [what, image, references] of [['text', undefined, []], ['base', base, []], ['base and many', base, many]]) {
        // As the page does: the asset's image and the project's references, cut by what the review shows.
        const named = references.map((reference, index) => ({ role: 'character', name: `${index}`, url: asUrl(reference) }));
        const { base: sentBase, refs } = app.marketingInputs.marketingInputs(model, image && asUrl(image), named, { localCanEdit: canEdit }).pick([]);
        const sentRefs = refs.map(({ name }) => references[Number(name)]);
        await note(`marketing | ${model} | ${label} | ${what}`, () => app.marketing.renderMarketingImage(model, PROMPT, app.marketingInputs.marketingAspect(model, look.ratio).sent, sentBase && image, sentRefs));
      }
    }
    for (const { id: model } of app.models.ANGLE_MODEL_OPTIONS) {
      settings(look);
      for (const [what, references] of [['one', [one]], ['many', many]]) await note(`edit | ${model} | ${label} | ${what}`, () => app.edits.renderWithEditModel(model, PROMPT, references, look.ratio));
    }
    // Only what the page can ask: the model's formats (or Auto's, when it picks the model) and as many references as it takes.
    for (const modelId of images.models.filter((id) => [...images.ratios[id], ...images.ratios.auto].includes(look.ratio))) {
      const loraOptions = look.lora ? { loraUrl: 'https://files.example.com/style.safetensors', loraScale: 0.75 } : undefined;
      for (const [what, references] of [['text', []], ['two', [one, two]], ['many', many]]) {
        await note(`images page | ${modelId} | ${label} | ${what}`, () => images.request({ modelId, label: modelId, prompt: PROMPT, references: references.slice(0, images.limits[modelId]), aspectRatio: look.ratio, imageSize: look.size, loraOptions, negativePrompt: look.lora ? ' blur ' : '', geminiFallsBackToReplicate: false }));
      }
      if (modelId === 'gemini-pro') await note(`images page | ${modelId} | ${label} | no Gemini key`, () => images.request({ modelId, label: modelId, prompt: PROMPT, references: [one], aspectRatio: look.ratio, imageSize: look.size, negativePrompt: '', geminiFallsBackToReplicate: true }));
    }
  }

  // Video: with nothing, a start frame, and all there is.
  const usual = {
    ltxResolution: '1080p', ltxFps: 24, ltxCameraMotion: 'none', ltxGenerateAudio: true, pVideoResolution: '720p', omniResolution: '720p', pVideoFps: 24, pVideoDraftMode: false, pVideoPromptUpsampling: true,
    seedanceGenerateAudio: true, seedanceResolution: '720p', seedanceOmniGenerateAudio: true, pixverseGenerateAudio: false, klingGenerateAudio: true,
  };
  const chosen = {
    ltxResolution: '4k', ltxFps: 50, ltxCameraMotion: 'dolly_in', ltxGenerateAudio: false, pVideoResolution: '1080p', omniResolution: '1080p', pVideoFps: 48, pVideoDraftMode: true, pVideoPromptUpsampling: false,
    seedanceGenerateAudio: false, seedanceResolution: '1080p', seedanceOmniGenerateAudio: false, pixverseGenerateAudio: true, klingGenerateAudio: false,
  };
  const noKling = { negativePrompt: '', cfgScale: 0.5, multiPrompt: [], shotType: 'customize', useReferenceVideo: false };
  const allKling = { negativePrompt: 'blur', cfgScale: 0.8, multiPrompt: [], shotType: 'intelligent', useReferenceVideo: true };
  const none = { prompt: PROMPT, availableAspectRatios: ['16:9', '9:16', '1:1'], startImageSource: '', supportsEndFrame: true, references: [], kling: noKling, settings: usual };
  const first = { url: asUrl(start), name: 'Start frame', payload: start };
  const withStart = { startImage: start, startImageSource: first.url, references: [first] };
  const everything = { ...withStart, startImageUrl: first.url, endImage: end, references: [first, ...many.map((image, index) => ({ url: asUrl(image), name: `Image ${index + 1}`, payload: image }))].slice(0, 6), motionVideo: video, audio: sound };
  for (const modelId of videos.models.filter((id) => !id.startsWith('runway-') && id !== 'auto')) { // Runway builds its own (runwayContract.test.ts).
    for (const [what, values] of [
      ['text', { duration: 5, aspectRatio: '16:9' }],
      ['start frame', { ...withStart, startImageUrl: 'https://files.example.com/start.png', duration: 8, aspectRatio: '9:16' }],
      ['everything', { ...everything, kling: allKling, settings: chosen, duration: 10, aspectRatio: '1:1' }],
      ['multi-shot', { ...withStart, kling: { ...allKling, multiPrompt: [{ prompt: 'First', duration: 3 }, { prompt: 'Second' }] }, motionVideo: video, duration: 10, aspectRatio: '16:9' }],
      ['everything, no end frame, burst', { ...everything, supportsEndFrame: false, burstMode: true, duration: 5, aspectRatio: '16:9' }],
    ]) await note(`video page | ${modelId} | ${what}`, () => videos.request({ ...none, modelId, ...values }));
  }

  settings(LOOKS[1]);
  const cast = [person('c1', 'Marta', one), place];
  const still = { imageUrl: asUrl(start), characters: ['Marta'], environment: 'Harbour' };
  const clip = { id: 'a1', url: asUrl(file('clip', 'audio/mpeg')), label: 'Voice', durationSecs: 5, source: 'upload' };
  const own = {
    ltxAspectRatio: '9:16', ltxResolution: '4k', ltxFps: 50, ltxCameraMotion: 'dolly_in', ltxGenerateAudio: false, pVideoAspectRatio: '2:3', pVideoResolution: '1080p', pVideoFps: 48, pVideoDraftMode: true, pVideoPromptUpsampling: false,
    klingAspectRatio: '1:1', klingGenerateAudio: false, klingShotType: 'intelligent', klingNegativePrompt: 'blur', klingCfgScale: 0.8, klingMultiPromptText: '', klingBindConceptElements: true, klingUseReferenceVideoForO3: true,
    veoElementsText: 'lamp', veoBindConceptElements: true, runwayImageMode: 'references', runwayAudio: false, runwayAspectRatio: '9:16', runwayDraft: true, geminiOmniResolution: '1080p', geminiOmniAspectRatio: '9:16',
  };
  for (const { id: model } of app.models.FILMING_VIDEO_MODEL_OPTIONS) {
    state.setVideoModel(model);
    for (const [what, more] of [
      ['text', {}],
      ['start frame and cast', still],
      ['everything', { ...still, endFrameUrl: asUrl(end), voiceoverUrl: asUrl(sound), motionReferenceUrl: asUrl(video), durationSeconds: 8 }],
      ['a shot of ten seconds with its video and no voice', { ...still, motionReferenceUrl: asUrl(video), durationSeconds: 10 }],
      ['its own settings', { ...still, endFrameUrl: asUrl(end), motionReferenceUrl: asUrl(video), voiceoverUrl: asUrl(sound), filmingAudioReferences: [clip], motionControlMode: 'pro', motionControlOrientation: 'video', motionControlKeepSound: true, filmingOverride: own }],
      ['its own settings, no video', { ...still, filmingOverride: { ...own, klingUseReferenceVideoForO3: false } }],
      ['multi-shot, no end frame', { ...still, motionReferenceUrl: asUrl(video), filmingOverride: { ...own, klingMultiPromptText: '3| First\nSecond' } }],
      ['burst', { ...still, burstFrame: { prompt: 'Shot 1: a gull. Shot 2: a mast.', aspectRatio: '9:16' } }],
    ]) {
      open([shot(more)], cast);
      await note(`filming | ${model} | ${what}`, () => app.film.handleGenerateShotVideo(1));
    }
  }

  // Google models on Replicate's bill.
  localStorage.setItem('google_model_provider_v1', 'replicate');
  settings(LOOKS[1]);
  for (const model of imageModels.filter((id) => /gemini|nano|imagen/.test(id))) {
    state.setReferenceImageModel(model);
    open([shot({ characters: ['Marta'] })], [person('c1', 'Marta', one)]);
    await note(`storyboard | ${model} | on Replicate`, () => app.shotImage.handleGenerateShotImage(1));
    await note(`concept | ${model} | on Replicate`, () => app.references.generateReferenceImage(PROMPT, '3:4', asUrl(base), undefined, { moodboardUrls: [asUrl(mood)] }));
    await note(`marketing | ${model} | on Replicate`, () => app.marketing.renderMarketingImage(model, PROMPT, '3:4', undefined, [base, one]));
    await note(`edit | ${model} | on Replicate`, () => app.edits.renderWithEditModel(model, PROMPT, [base, one], '3:4'));
  }
  for (const { id: model } of app.models.FILMING_VIDEO_MODEL_OPTIONS.filter(({ id }) => /veo|omni-flash/.test(id))) {
    state.setVideoModel(model);
    open([shot({ ...still, endFrameUrl: asUrl(end) })], cast);
    await note(`filming | ${model} | on Replicate`, () => app.film.handleGenerateShotVideo(1));
  }
  localStorage.removeItem('google_model_provider_v1');
  return written;
};
