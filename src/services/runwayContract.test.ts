/**
 * Offline contract tests: every Runway request the editor can build must match Runway's
 * official OpenAPI schema (src/services/__fixtures__/runway-openapi.json, refreshed with
 * `node scripts/update-runway-spec.mjs`). No network, no spend.
 *
 * The combination matrix is built from the editor's own option tables (runwayVideoOptions.ts,
 * filmingShotSettings.ts, characterVoice.ts, voiceCreation.ts), so a new UI option is covered
 * automatically.
 *
 * Cross-field rules that only live in the spec's descriptions, encoded below (spec text quoted):
 * - R1 seedance2_5 outputFormat: "Draft mode only supports `mp4`."
 * - R2 seedance2_5 / hailuo3 / wan3 promptImage: "Use position `first`/`last` for keyframe mode, or omit
 *   position for reference images. The two modes cannot be mixed."
 * - R3 hailuo3 ratio: "Use adaptive only when image or video references are provided; text-only requests
 *   require a concrete ratio."
 * - R4 wan3 / wan3_prime ratio: "Keyframe image-to-video requests must use `auto_480p`, `auto_720p`, or
 *   `auto_1080p` because their aspect ratio follows the first frame."
 * - R5 kling_4 references: "Up to 10 images in total, frames included."
 * - R6 gen4.5 promptImage: "Only a `first` frame is supported."
 * - R7 referenceAudio: "The total combined duration must not exceed 30 seconds" (seedance2_5; 15 s for
 *   hailuo3 / wan3 / seedance2; HappyWan "each 2 to 45 seconds long … must not exceed 45 seconds. Not allowed
 *   in keyframe mode"; Grok Imagine 1.5 "require at least one image reference, and each clip must be between
 *   3 and 15 seconds"). Encoded in RUNWAY_VIDEO_SPECS[].referenceAudio and checked by runwayAudioProblem (#58).
 * - R8 seedance2_5 duration: "`auto` is billed at the variant maximum up front". The editor always sends
 *   a whole number of seconds, never `auto`.
 * - R9 ruby proresProfile: "Only valid when `outputFormat` is `hdr_prores`."
 * - R10 voices: prompt "Must be at least 20 characters"; clone audio "between 10 seconds and 5 minutes
 *   long … at most 5MB as an inline data URI" (checked by voiceDesignProblem / voiceCloneProblem).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import { RUNWAY_VIDEO_SPECS, runwayImageModes, type RunwayImageMode, type RunwayVideoModel } from './runwayVideoRequest.ts';
import {
  buildRunwayGenerateInput,
  RUNWAY_API_MODEL,
  RUNWAY_ASPECT_RATIOS,
  RUNWAY_DURATION_OPTIONS,
  RUNWAY_VIDEO_MODEL_IDS,
  runwayHasAudioToggle,
  runwayHasDraft,
  runwayReferencesBesideFrames,
  runwayResolutionOptions,
  type RunwayVideoModelId,
} from './runwayVideoOptions.ts';
import {
  buildRunwayDraftEnhanceRequest,
  buildRunwayRubyRequest,
  buildRunwayVideoRequestFromInput,
  buildRunwayVoicePreviewBody,
  RUNWAY_RUBY_OUTPUT_FORMATS,
} from './runwayService.ts';
import { buildRunwayImageRequest, estimateRunwayImageCost, RUNWAY_IMAGE_MODEL_IDS, RUNWAY_IMAGE_SPECS, runwayImageSizes } from './runwayImageRequest.ts';
import { filmingModelFlags } from '../utils/filmingShotSettings.ts';
import { buildRunwaySpeechBody, RUNWAY_PRESET_VOICES, RUNWAY_TTS_MODELS } from '../utils/characterVoice.ts';
import { buildRunwayVoiceFromAudio, buildRunwayVoiceFromText, VOICE_DESIGN_MODELS, voiceCloneProblem, voiceDesignProblem } from '../utils/voiceCreation.ts';

const spec = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'runway-openapi.json'), 'utf8'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ajv = new (Ajv2020 as any)({ strict: false, allErrors: true });
(addFormats as unknown as (a: unknown) => void)(ajv);

type Schema = { properties?: Record<string, Schema>; required?: string[]; enum?: unknown[]; const?: unknown; minimum?: number; maximum?: number; anyOf?: Schema[]; oneOf?: Schema[]; [key: string]: unknown };

const requestSchema = (endpoint: string): Schema => {
  const schema = spec.paths[`/v1${endpoint}`]?.post?.requestBody?.content?.['application/json']?.schema;
  assert.ok(schema, `spec has no request body for /v1${endpoint}`);
  return schema;
};

/** The oneOf variant for a model (by its `model` const), or the whole schema when there is no oneOf. */
const variantFor = (endpoint: string, model?: string): Schema => {
  const schema = requestSchema(endpoint);
  if (!schema.oneOf) return schema;
  const variant = schema.oneOf.find((entry) => entry.properties?.model?.const === model);
  assert.ok(variant, `spec has no ${model} variant on /v1${endpoint}`);
  return variant;
};

const validators = new Map<string, (data: unknown) => boolean>();
const validate = (endpoint: string, body: Record<string, unknown>) => {
  const key = `${endpoint}#${String(body.model ?? '')}`;
  let fn = validators.get(key);
  if (!fn) {
    const { $schema: _ignored, ...variant } = variantFor(endpoint, body.model as string | undefined) as Schema & { $schema?: string };
    fn = ajv.compile(variant) as (data: unknown) => boolean;
    validators.set(key, fn);
  }
  const ok = fn(body);
  const errors = ok ? [] : ((fn as unknown as { errors?: Array<{ instancePath: string; message?: string; params?: unknown }> }).errors || []);
  return { ok, errors: errors.map((error) => `${error.instancePath || '/'} ${error.message} ${JSON.stringify(error.params)}`) };
};

const START = { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', mimeType: 'image/png' };
const END = 'https://example.com/end-frame.png';
const ref = (index: number) => `https://example.com/reference-${index + 1}.png`;

type Combo = {
  modelId: RunwayVideoModelId; aspect: string; duration: number; resolution: string; draft: boolean; audio: boolean;
  mode: RunwayImageMode; start: boolean; end: boolean; refs: number; prompt: 'text' | 'empty' | 'max';
  /** Lengths of the reference audio clips sent (#58). */
  audioClips: number[];
};

/** No audio, one clip, and the most clips the model takes at its total length limit. */
const audioVariants = (model: RunwayVideoModel): number[][] => {
  const rules = RUNWAY_VIDEO_SPECS[model].referenceAudio;
  if (!rules) return [[]];
  const total = rules.totalExclusive ? rules.maxTotalSeconds - 0.5 : rules.maxTotalSeconds;
  const each = Math.min(rules.clipSeconds?.max ?? Infinity, total / rules.maxItems);
  const one = Math.max(rules.clipSeconds?.min ?? 1, 5);
  return [[], [one], Array.from({ length: rules.maxItems }, () => each)];
};
const audioUri = (index: number) => (index % 2 === 0 ? `https://example.com/voice-${index + 1}.mp3` : 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4');

/** Every combination the Video workspace and Filming can send, from the editor's own option tables. */
const uiCombinations = (): Combo[] => {
  const combos: Combo[] = [];
  for (const modelId of RUNWAY_VIDEO_MODEL_IDS) {
    const model = RUNWAY_API_MODEL[modelId];
    const modes: RunwayImageMode[] = runwayImageModes(model) === 'choose' ? ['keyframes', 'references'] : ['keyframes'];
    for (const aspect of RUNWAY_ASPECT_RATIOS[modelId]) {
      for (const duration of RUNWAY_DURATION_OPTIONS[modelId].options) {
        for (const resolution of runwayResolutionOptions(modelId)) {
          for (const draft of runwayHasDraft(modelId) ? [false, true] : [false]) {
            for (const audio of runwayHasAudioToggle(modelId) ? [true, false] : [true]) {
              for (const mode of modes) {
                const limit = filmingModelFlags(modelId, { runwayImageMode: mode }).referenceImageLimit;
                for (const start of [false, true]) {
                  // An end frame alone too: models that allow it build a "last"-only body, the others refuse.
                  for (const end of [false, true]) {
                    const frames = (start ? 1 : 0) + (end ? 1 : 0);
                    // Filming caps: Kling 4.0 counts frames against 10 (ProjectHub selectShotFilmingImages);
                    // in references mode the start frame is one of the `limit` images.
                    const besideFrames = runwayReferencesBesideFrames(modelId, frames, start);
                    const cap = besideFrames !== null ? Math.min(limit, besideFrames) : mode === 'references' && start ? limit - 1 : limit;
                    for (const refs of [...new Set([0, Math.min(1, cap), cap])].filter((n) => n >= 0)) {
                      for (const prompt of start || end ? ['text', 'empty', 'max'] as const : ['text', 'max'] as const) {
                        for (const audioClips of audioVariants(model)) {
                          combos.push({ modelId, aspect, duration, resolution, draft, audio, mode, start, end, refs, prompt, audioClips });
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return combos;
};

const buildCombo = (combo: Combo) => {
  const spec = RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[combo.modelId]];
  const prompt = combo.prompt === 'text' ? 'A lighthouse keeper climbs the stairs at dusk, slow push in.' : combo.prompt === 'max' ? 'x'.repeat(spec.promptMax) : '';
  const input = buildRunwayGenerateInput(combo.modelId, {
    prompt,
    image: combo.start ? START : undefined,
    endImage: combo.end ? END : undefined,
    referenceImages: Array.from({ length: combo.refs }, (_, index) => ref(index)),
    imageMode: combo.mode,
    aspectRatio: combo.aspect,
    duration: combo.duration,
    settings: { resolution: combo.resolution as never, draft: combo.draft, audio: combo.audio },
    referenceAudio: combo.audioClips.map((durationSecs, index) => ({ audio: audioUri(index), durationSecs })),
    onStatus: () => undefined,
  });
  return buildRunwayVideoRequestFromInput(input);
};

const describeCombo = (combo: Combo) =>
  `${combo.modelId} ${combo.aspect} ${combo.duration}s ${combo.resolution}${combo.draft ? ' draft' : ''}${combo.audio ? '' : ' audio:off'} mode:${combo.mode}`
  + ` start:${combo.start} end:${combo.end} refs:${combo.refs} prompt:${combo.prompt} audio clips:${combo.audioClips.length}`;

test('every video request the UI can build matches the Runway schema', () => {
  const perModel = new Map<string, { combos: number; bodies: Set<string>; rejected: Map<string, number> }>();
  const invalid: string[] = [];
  for (const combo of uiCombinations()) {
    const stats = perModel.get(combo.modelId) || { combos: 0, bodies: new Set<string>(), rejected: new Map<string, number>() };
    perModel.set(combo.modelId, stats);
    stats.combos += 1;
    let request;
    try {
      request = buildCombo(combo);
    } catch (error) {
      // The builder refused before any network call: the UI shows this message instead of sending.
      const message = error instanceof Error ? error.message : String(error);
      stats.rejected.set(message, (stats.rejected.get(message) || 0) + 1);
      continue;
    }
    const key = `${request.endpoint} ${JSON.stringify(request.body)}`;
    if (stats.bodies.has(key)) continue;
    stats.bodies.add(key);
    const result = validate(request.endpoint, request.body);
    if (!result.ok) invalid.push(`${request.endpoint} ${describeCombo(combo)}\n    ${result.errors.join('\n    ')}`);
  }
  for (const [modelId, stats] of perModel) {
    const rejected = [...stats.rejected].map(([message, count]) => `${count}× "${message}"`).join('; ');
    console.log(`[runway-contract] ${modelId}: ${stats.combos} UI combinations, ${stats.bodies.size} distinct bodies validated${rejected ? `; refused by the builder: ${rejected}` : ''}`);
  }
  assert.equal(invalid.length, 0, `Requests Runway would reject:\n  ${invalid.slice(0, 40).join('\n  ')}${invalid.length > 40 ? `\n  … and ${invalid.length - 40} more` : ''}`);
});

/** Bodies the UI builds, with their combinations, for the cross-field rules. */
const builtBodies = () => uiCombinations().flatMap((combo) => {
  try {
    return [{ combo, ...buildCombo(combo) }];
  } catch {
    return [];
  }
});

test('cross-field rules from the spec descriptions hold for every UI request', () => {
  const problems: string[] = [];
  const check = (ok: boolean, rule: string, combo: Combo) => { if (!ok) problems.push(`${rule}: ${describeCombo(combo)}`); };
  for (const { combo, endpoint, body } of builtBodies()) {
    const promptImages = Array.isArray(body.promptImage) ? body.promptImage as Array<{ position?: string }> : [];
    const references = Array.isArray(body.references) ? body.references as unknown[] : [];
    if (body.model === 'seedance2_5' && body.draft) check(body.outputFormat === undefined || body.outputFormat === 'mp4', 'R1 draft only supports mp4', combo);
    if (runwayImageModes(body.model as RunwayVideoModel) === 'choose') {
      const positioned = promptImages.filter((image) => image.position).length;
      check(positioned === 0 || positioned === promptImages.length, 'R2 keyframes and references mixed in promptImage', combo);
      check(!(body.promptImage && references.length > 0), 'R2 keyframes sent together with references', combo);
    }
    if (body.model === 'hailuo3') {
      const hasImages = Boolean(body.promptImage) || references.length > 0;
      check(hasImages || body.ratio !== 'adaptive', 'R3 adaptive ratio on a text-only request', combo);
    }
    if ((body.model === 'wan3' || body.model === 'wan3_prime') && endpoint === '/image_to_video') {
      check(String(body.ratio).startsWith('auto_'), 'R4 keyframe request without auto_* ratio', combo);
    }
    if (body.model === 'kling_4' || body.model === 'kling_4_flash') {
      const frames = body.promptImage ? (Array.isArray(body.promptImage) ? promptImages.length : 1) : 0;
      check(frames + references.length <= 10, 'R5 more than 10 images, frames included', combo);
    }
    if (String(body.model).startsWith('klingO3_')) check(references.length === 0 || Boolean(body.promptImage), 'R11 Kling O3 references without a start frame', combo);
    if (body.model === 'gen4.5' && Array.isArray(body.promptImage)) {
      check(promptImages.length === 1 && promptImages[0].position === 'first', 'R6 gen4.5 takes only a first frame', combo);
    }
    if (body.model === 'grok_imagine_1_5' && references.length > 0) check(body.resolution !== '1080p', 'R12 Grok Imagine 1.5 references above 720p', combo);
    if (String(body.model).startsWith('kling') && body.promptText !== undefined) check(String(body.promptText).length >= 2, 'R13 Kling prompt shorter than 2 characters', combo);
    if (promptImages.some((image) => image.position === 'last') && !promptImages.some((image) => image.position === 'first')) {
      // The spec's text: Kling 3.0/O3/2.5, H3 Max and Gemini Omni take "a first frame and optionally a last frame".
      check(Boolean(RUNWAY_VIDEO_SPECS[body.model as RunwayVideoModel].endOnly), 'R14 last frame without a first frame on a model that needs one', combo);
      check(references.length === 0, 'R14 end frame alone mixed with references', combo);
    }
    const audio = Array.isArray(body.referenceAudio) ? body.referenceAudio as unknown[] : [];
    const audioRules = RUNWAY_VIDEO_SPECS[body.model as RunwayVideoModel].referenceAudio;
    if (body.referenceAudio !== undefined) {
      check(Boolean(audioRules), 'R7 reference audio on a model without it', combo);
      check(!body.promptImage, 'R7 reference audio with keyframes', combo);
      check(audio.length === combo.audioClips.length && audio.length <= (audioRules?.maxItems ?? 0), 'R7 reference audio count', combo);
      const total = combo.audioClips.reduce((sum, value) => sum + value, 0);
      check(audioRules ? (audioRules.totalExclusive ? total < audioRules.maxTotalSeconds : total <= audioRules.maxTotalSeconds) : false, 'R7 reference audio total length', combo);
      if (audioRules?.needsImageReference) check(references.length > 0, 'R7 reference audio without a reference image', combo);
    } else {
      check(combo.audioClips.length === 0, 'R7 reference audio dropped silently', combo);
    }
    check(Number.isInteger(body.duration), 'R8 duration is not a whole number of seconds', combo);
  }
  assert.deepEqual(problems.slice(0, 30), []);
});

test('UI options are inside the schema ranges (and schema options the UI does not offer)', () => {
  const problems: string[] = [];
  for (const modelId of RUNWAY_VIDEO_MODEL_IDS) {
    const model = RUNWAY_API_MODEL[modelId];
    for (const endpoint of ['/image_to_video', '/text_to_video']) {
      const duration = variantFor(endpoint, model).properties?.duration as Schema | undefined;
      const range = duration?.anyOf?.find((entry) => entry.type === 'integer') || duration;
      const min = range?.minimum ?? -Infinity;
      const max = range?.maximum ?? Infinity;
      for (const seconds of RUNWAY_DURATION_OPTIONS[modelId].options) {
        if (seconds < min || seconds > max) problems.push(`${modelId} ${endpoint}: duration ${seconds}s outside ${min}–${max}`);
      }
      const offered = new Set(RUNWAY_DURATION_OPTIONS[modelId].options);
      const missing = Number.isFinite(min) && Number.isFinite(max) ? Array.from({ length: max - min + 1 }, (_, i) => min + i).filter((s) => !offered.has(s)) : [];
      if (missing.length) console.log(`[runway-contract] info ${modelId} ${endpoint}: schema durations not offered in the UI: ${missing.join(', ')}`);
      const resolution = variantFor(endpoint, model).properties?.resolution as Schema | undefined;
      if (resolution?.enum) {
        for (const value of runwayResolutionOptions(modelId)) if (!resolution.enum.includes(value)) problems.push(`${modelId} ${endpoint}: resolution ${value} not in ${JSON.stringify(resolution.enum)}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('Seedance draft enhancement request matches the schema', () => {
  const { endpoint, body } = buildRunwayDraftEnhanceRequest('2b8f0a52-1111-4222-8333-444455556666');
  const result = validate(endpoint, body);
  assert.ok(result.ok, result.errors.join('\n'));
  assert.throws(() => buildRunwayDraftEnhanceRequest('../tasks'), /Invalid Runway draft task id/);
});

test('Ruby HDR requests match the schema for every output format the UI offers (R9)', () => {
  const failures: string[] = [];
  for (const format of RUNWAY_RUBY_OUTPUT_FORMATS) {
    for (const profile of format.id === 'hdr_prores' ? ['422', '422 HQ', '4444'] as const : [undefined]) {
      for (const videoUri of ['https://example.com/clip.mp4', 'data:video/mp4;base64,AAAAIGZ0eXBpc29t']) {
        const { endpoint, body } = buildRunwayRubyRequest({ videoUri, outputFormat: format.id, proresProfile: profile });
        if (body.proresProfile !== undefined && body.outputFormat !== 'hdr_prores') failures.push(`R9 proresProfile without hdr_prores: ${format.id}`);
        const result = validate(endpoint, body);
        if (!result.ok) failures.push(`${format.id} ${profile ?? ''} ${videoUri.slice(0, 12)}: ${result.errors.join('; ')}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('text-to-speech requests match the schema for every model, preset and custom voice', () => {
  const failures: string[] = [];
  const settings = { stability: 0.4, similarityBoost: 0.8, style: 0.2, speed: 1.1, languageCode: 'en' };
  let count = 0;
  for (const model of RUNWAY_TTS_MODELS) {
    const voices = [
      ...RUNWAY_PRESET_VOICES.map((id) => ({ id, kind: 'preset' as const })),
      { id: '11111111-2222-4333-8444-555555555555', kind: 'custom' as const },
    ];
    for (const voice of voices) {
      for (const withSettings of [false, true]) {
        for (const text of ['Hello there.', 'x'.repeat(model.maxChars || 5000)]) {
          // With settings, also the lines around a directed script line (#64): previousText / nextText where the model takes them.
          const body = buildRunwaySpeechBody(text, { ...voice, modelId: model.id, settings: withSettings ? settings : undefined },
            withSettings ? { previousText: 'Before.', nextText: 'After.' } : undefined);
          count += 1;
          const result = validate('/text_to_speech', body);
          if (!result.ok) failures.push(`${model.id} ${voice.kind}:${voice.id} settings:${withSettings} ${text.length}ch: ${result.errors.join('; ')}`);
        }
      }
    }
  }
  console.log(`[runway-contract] text_to_speech: ${count} bodies validated`);
  assert.deepEqual(failures.slice(0, 20), []);
});

test('voice creation and preview requests match the schema (R10)', () => {
  const prompt = 'A warm, low female voice with a slight Scottish accent.';
  for (const model of VOICE_DESIGN_MODELS) {
    const fromText = buildRunwayVoiceFromText({ name: 'Mara', description: 'Lead', prompt, model: model.id });
    let result = validate('/voices', fromText);
    assert.ok(result.ok, `voices from text ${model.id}: ${result.errors.join('; ')}`);
    result = validate('/voices/preview', buildRunwayVoicePreviewBody(prompt, model.id));
    assert.ok(result.ok, `voices/preview ${model.id}: ${result.errors.join('; ')}`);
  }
  for (const audio of ['https://example.com/sample.mp3', 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4']) {
    const result = validate('/voices', buildRunwayVoiceFromAudio({ name: 'Mara', audio }));
    assert.ok(result.ok, `voices from audio: ${result.errors.join('; ')}`);
  }
  // The spec's description-only limits are enforced before sending.
  assert.match(voiceDesignProblem({ provider: 'runway', name: 'Mara', prompt: 'x'.repeat(19) }) || '', /at least 20/);
  const sample = { name: 's.mp3', bytes: 1_000_000, durationSecs: 40, mimeType: 'audio/mpeg' };
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...sample, durationSecs: 9 }], consent: true }) || '', /at least 10 seconds/);
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...sample, durationSecs: 301 }], consent: true }) || '', /5 min/);
  assert.match(voiceCloneProblem({ provider: 'runway', name: 'Mara', samples: [{ ...sample, bytes: 6 * 1024 * 1024 }], consent: true }) || '', /about 3\.9 MB/);
});

test('the validator really rejects bodies Runway would refuse (sanity check)', () => {
  const bad: Array<[string, Record<string, unknown>, RegExp]> = [
    ['/image_to_video', { model: 'gen4.5', promptText: 'x', promptImage: 'https://example.com/a.png', ratio: '1:1', duration: 5 }, /ratio/],
    ['/image_to_video', { model: 'gen4.5', promptText: 'x', promptImage: 'https://example.com/a.png', ratio: '1280:720', duration: 11 }, /duration/],
    ['/image_to_video', { model: 'seedance2_5', promptImage: 'https://example.com/a.png', references: [{ uri: 'https://example.com/b.png' }] }, /additional/],
    ['/text_to_video', { model: 'kling_4', promptText: 'x'.repeat(26001) }, /promptText/],
    ['/text_to_video', { model: 'hailuo3', promptText: 'x', resolution: '1080p' }, /resolution/],
    ['/text_to_speech', { model: 'eleven_v4', promptText: 'Hi', voice: { type: 'runway-preset', presetId: 'Nobody' } }, /presetId|voice/],
  ];
  for (const [endpoint, body, field] of bad) {
    const result = validate(endpoint, body);
    assert.equal(result.ok, false, `${endpoint} ${JSON.stringify(body).slice(0, 80)} should be rejected`);
    assert.match(result.errors.join(' '), field);
  }
});

test('no Runway model is marked endOnly until a live call accepts a lone end frame (#28)', () => {
  // Seedance 2.5 was refused live ("You must specify a frame in position `first`"); the schema is not enough.
  assert.deepEqual(Object.entries(RUNWAY_VIDEO_SPECS).filter(([, spec]) => spec.endOnly).map(([model]) => model), []);
});

// ---- Image models on /v1/text_to_image (#34) ----

const IMAGE_ASPECTS = ['16:9', '9:16', '4:3', '3:4', '1:1', '21:9', '2.39:1', '235:100'];

test('every Runway image model, size, aspect and reference count builds a body the spec accepts (#34)', () => {
  let checked = 0;
  for (const model of RUNWAY_IMAGE_MODEL_IDS) {
    const spec = RUNWAY_IMAGE_SPECS[model];
    for (const size of ['1K', '2K', '4K']) {
      for (const aspect of IMAGE_ASPECTS) {
        for (const refs of [...new Set([spec.minReferences, 1, spec.maxReferences, spec.maxReferences + 2])]) {
          if (refs < spec.minReferences) continue;
          const request = buildRunwayImageRequest({
            model, prompt: 'A lighthouse keeper on a wet pier at night.', aspectRatio: aspect, size,
            references: Array.from({ length: refs }, (_, index) => ref(index)),
          });
          const result = validate(request.endpoint, request.body);
          assert.ok(result.ok, `${model} ${size} ${aspect} refs=${refs}: ${result.errors.join('; ')}`);
          checked += 1;
        }
      }
    }
  }
  assert.ok(checked > 300);
});

test('Runway image ratios are in the spec enum, each size is priced, and limits match the spec (#34)', () => {
  for (const model of RUNWAY_IMAGE_MODEL_IDS) {
    const spec = RUNWAY_IMAGE_SPECS[model];
    const variant = variantFor('/text_to_image', spec.apiModel);
    const ratioEnum = (variant.properties?.ratio?.enum || []) as string[];
    for (const size of runwayImageSizes(model)) {
      for (const ratio of spec.ratios[size]!) assert.ok(ratioEnum.includes(ratio), `${model} ${size}: ${ratio} not in the spec`);
      assert.ok(estimateRunwayImageCost(model, size, '16:9', 0).credits > 0);
    }
    const refs = variant.properties?.referenceImages as Schema & { maxItems?: number; minItems?: number };
    // R11 gemini_image3_pro / gemini_image3.1_flash referenceImages: "Up to five of those images can pass
    // `subject: \"human\"` … and up to nine … `subject: \"object\"`"; subject defaults to object and the editor
    // sends none, so nine is the limit.
    const objectOnly = /up to nine of those images can pass `subject: "object"`/.test(String(refs.description || ''));
    assert.equal(spec.maxReferences, objectOnly ? 9 : refs.maxItems, `${model} maxReferences`);
    assert.equal(spec.minReferences, refs.minItems ?? 0, `${model} minReferences`);
    const promptMax = (variant.properties?.promptText as Schema & { maxLength?: number }).maxLength;
    assert.equal(spec.promptMax, promptMax, `${model} promptMax`);
  }
});

test('Runway image requests refuse what Runway would refuse, before sending (#34)', () => {
  assert.throws(() => buildRunwayImageRequest({ model: 'gen4-image-turbo-runway', prompt: 'x', aspectRatio: '16:9', size: '1K' }), /at least 1 reference.*Nothing was sent/);
  assert.throws(() => buildRunwayImageRequest({ model: 'gen4-image-runway', prompt: 'x'.repeat(1001), aspectRatio: '16:9', size: '1K' }), /up to 1000 characters/);
  assert.throws(() => buildRunwayImageRequest({ model: 'seedream-v55-runway', prompt: '  ', aspectRatio: '16:9', size: '1K' }), /needs a prompt/);
});

test('reference audio: every audio model sends it in References mode and refuses it with keyframes (#58)', () => {
  const audioModels = (Object.keys(RUNWAY_VIDEO_SPECS) as RunwayVideoModel[]).filter((model) => RUNWAY_VIDEO_SPECS[model].referenceAudio);
  assert.deepEqual(audioModels.sort(), ['grok_imagine_1_5', 'hailuo3', 'happywan', 'happywan_prime', 'seedance2', 'seedance2_5', 'seedance2_5_flash', 'seedance2_6', 'seedance2_fast', 'seedance2_mini', 'wan3', 'wan3_prime']);
  const sent = new Set<string>();
  for (const { combo, body } of builtBodies()) if (Array.isArray(body.referenceAudio)) sent.add(String(body.model));
  assert.deepEqual([...sent].sort(), audioModels.sort(), 'every audio model has a valid UI combination with audio');
  // The schema's maxItems agrees with the table.
  for (const model of audioModels) {
    const property = variantFor('/text_to_video', model).properties?.referenceAudio as Schema & { maxItems?: number };
    assert.equal(RUNWAY_VIDEO_SPECS[model].referenceAudio!.maxItems, property.maxItems, `${model} maxItems`);
  }
});
