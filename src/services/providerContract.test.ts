import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import { compact, driftOf, plain, schemaNameOf, schemaNames } from '../../scripts/update-provider-schemas.mjs';
import { UPSCALERS } from '../utils/upscaleRequest.ts';

/**
 * What the app sends to fal, Replicate and ElevenLabs, against what each of them says that it takes (#128): the recorded
 * requests of every page and model, and the functions that no page's model reaches. The schemas are a copy of the public
 * ones; `npm run schemas:check` says whether they changed. A field that the provider does not list counts too: fal
 * refuses it, and Replicate ignores it and is paid all the same.
 */
type Schema = { properties?: Record<string, Schema>; [key: string]: unknown };
type Problem = { instancePath: string; keyword: string; params: Record<string, unknown>; data: unknown };
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const schemas: Record<string, Schema> = read('./__fixtures__/provider-schemas.json');
/** Name → what does not fit today. Only to be made shorter: a new line is a request that the provider refuses or misreads. */
const known: Record<string, string[]> = read('./__fixtures__/provider-mismatches.json');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ajv = new (Ajv2020 as any)({ strict: false, allErrors: true, verbose: true, validateFormats: false });
/** Every object with fields takes only those. */
const closed = (schema: Schema): Schema => Object.fromEntries(Object.entries({ ...schema, ...(schema.properties ? { additionalProperties: false } : {}) }).map(([name, value]) => [
  name,
  name === 'properties' ? Object.fromEntries(Object.entries(value as Record<string, Schema>).map(([field, entry]) => [field, closed(entry)]))
    : name === 'items' ? closed(value as Schema)
      // Beside fields, the forms only say which of them go together.
      : ['anyOf', 'oneOf', 'allOf'].includes(name) && !schema.properties ? (value as Schema[]).map(closed) : value,
]));
/** Read by a person: a pattern of a provider can take minutes on a short text. */
const PATTERNS = ['\\S', '^[A-Za-z][A-Za-z0-9_]*$', '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$', '^[^/\\\\:\\x00-\\x1f\\x7f]{1,128}$', '^[^\\s@]+$'];
const unread = [...JSON.stringify(schemas).matchAll(/"pattern":("(?:[^"\\]|\\.)*")/g)].map(([, pattern]) => JSON.parse(pattern)).filter((pattern) => !PATTERNS.includes(pattern));
assert.deepEqual(unread, [], 'a new pattern: read it, and add it to PATTERNS');
const checks = new Map<string, { (input: unknown): boolean; errors: Problem[] }>();
const problemsOf = (name: string, input: unknown): string[] => {
  assert.ok(schemas[name], `${name} has no schema: run node scripts/update-provider-schemas.mjs`);
  if (!checks.has(name)) checks.set(name, ajv.compile(closed(schemas[name])));
  const fits = checks.get(name)!;
  if (fits(input)) return [];
  const told = fits.errors.filter(({ keyword, params }) => !['anyOf', 'oneOf', 'if'].includes(keyword) && !(keyword === 'type' && params.type === 'null'));
  // Two forms that both fit say only that.
  return (told.length ? told : fits.errors).map(({ instancePath, keyword, params, data }) => {
    const at = instancePath.slice(1).replace(/\/\d+(?=\/|$)/g, '[]').replaceAll('/', '.');
    if (keyword === 'additionalProperties') return `${at ? `${at}.` : ''}${params.additionalProperty}: not a field`;
    if (keyword === 'required') return `${at ? `${at}.` : ''}${params.missingProperty}: missing`;
    if (keyword === 'type') return `${at}: a ${typeof data}, not ${[params.type].flat().join(' or ')}`;
    return `${at}: ${JSON.stringify(data)} (${keyword}${keyword === 'enum' ? '' : ` ${params.limit ?? params.pattern ?? ''}`})`;
  });
};

const found = new Map<string, Set<string>>();
const checked = new Set<string>();
const check = (name: string, input: unknown) => {
  checked.add(name);
  for (const problem of problemsOf(name, input)) (found.get(name) ?? found.set(name, new Set()).get(name)!).add(problem);
};

const { requests: recorded } = read('../../tests/fixtures/provider-requests.json') as { requests: Array<{ url: string; body: Record<string, unknown> }> };
for (const { url, body } of recorded) {
  const name = schemaNameOf(url);
  if (!name) continue;
  // The recording has a word in the place of the number.
  const sent = JSON.parse(JSON.stringify(body).replaceAll('"<seed>"', '7'));
  check(name, name.startsWith('replicate') ? sent.input : sent);
}

const app = await startHeadlessApp({ replicate: 'services/replicateService.ts', fal: 'services/falAiService.ts', eleven: 'services/elevenLabsService.ts', voices: 'utils/voiceCreation.ts', speech: 'utils/characterVoice.ts', specs: 'services/videoModelSpecs.ts' });
for (const name of ['log', 'info', 'warn', 'error'] as const) console[name] = () => {};
for (const key of ['fal_api_key', 'replicate_api_key', 'elevenlabs_api_key']) localStorage.setItem(key, 'made-up');

const picture = { base64: 'AA==', mimeType: 'image/png' };
const film = { base64: 'AA==', mimeType: 'video/mp4' };
const asUrl = 'data:image/png;base64,AA==';
const { replicate, fal, eleven } = app;
const VOICE = 'A calm narrator with a warm, low voice and a slow pace';
const UPSCALE = [{}, ...[1, 1.5, 2, 3, 4, 6, 8, 16].map((scale) => ({ scale }))];
const calls: Array<() => Promise<unknown>> = [
  () => replicate.interpolateVideoWithRife(film),
  ...['16:9', '9:16', '1:1', '21:9'].flatMap((ratio) => [() => replicate.generateImageWithZImage('A lamp', ratio), () => replicate.generateImageWithZImage('A lamp', ratio, { loraUrl: 'https://files.example.com/a.safetensors', loraScale: 1 })]),
  () => replicate.editImageWithFireRed('A lamp', [picture]),
  () => replicate.editImageWithFireRed('A lamp', [picture, picture], { aspectRatio: '16:9', outputFormat: 'png', seed: 7 }),
  ...(['1K', '2K', '4K'] as const).map((size) => () => replicate.inpaintWithNanoBanana('A lamp', asUrl, size)),
  ...(['match_input_image', '0.5 MP', '1 MP', '2 MP', '4 MP'] as const).map((size) => () => replicate.inpaintWithFlux2Pro('A lamp', asUrl, size)),
  () => replicate.inpaintWithZTurboInpaint('A lamp', asUrl, asUrl),
  () => replicate.editImageWithFlux('A lamp', picture),
  () => replicate.editImageWithFlux('A lamp', picture, picture),
  () => replicate.relightImageWithReplicate('Night', picture),
  () => replicate.generateVideoWithKlingMotionControl('A walk', picture, film, { mode: 'pro' }),
  () => replicate.generateOpenPose(picture),
  ...[replicate.upscaleImage, replicate.upscaleImageWithCrystal, replicate.upscaleImageWithClarity, replicate.upscaleImageWithTopaz].flatMap((upscale) => UPSCALE.map((size) => () => upscale(picture, size))),
  ...UPSCALE.map((size) => () => replicate.upscaleVideoWithCrystal(film, size)),
  ...['720p', '1080p', '2k', '4k', '1920x1080'].flatMap((resolution) => [undefined, 12, 23.976, 60, 120].map((fps) => () => replicate.upscaleVideoWithTopaz(film, { resolution, fps }))),
  ...['subject', 'style'].map((loraType) => () => replicate.startFastFluxLoraTraining({ destination: 'me/lamp', inputImagesUrl: 'https://files.example.com/a.zip', triggerWord: 'LAMP', loraType })),
  () => fal.editImageWithFalGrokImagine('A lamp', picture),
  // Without a start frame, which the recorded pages always give to these.
  ...app.specs.VIDEO_MODEL_SPECS.filter(({ host, request }) => host === 'fal' && request?.paths?.text).flatMap((spec) => spec.durations.flatMap((duration) => [true, false].map((audio) => () => (
    fal.generateVideoWithFalCatalog(spec.id, 'A lamp', { duration, audio, aspectRatio: spec.aspectRatios[0], negativePrompt: 'rain' })
  )))),
  ...['eleven_v4', 'eleven_multilingual_v2'].map((modelId) => () => eleven.generateSpeechWithElevenLabs('Good evening.', { modelId, settings: { stability: 0.4, similarityBoost: 0.7, style: 0.1, speed: 1.1, languageCode: 'en' }, context: { previousText: 'He sits.', nextText: 'She stands.' } })),
  ...[undefined, 'A sentence to hear the voice, long enough for the provider to take it: at least a hundred characters of it, please.'].flatMap((previewText) => app.voices.VOICE_DESIGN_MODELS.map((model) => () => (
    eleven.designElevenLabsVoice(app.voices.buildElevenLabsDesignBody({ prompt: VOICE, model: typeof model === 'string' ? model : model.id, previewText }))
  ))),
  () => eleven.createElevenLabsVoiceFromPreview({ name: 'Ann', description: VOICE, generatedVoiceId: 'v1' }),
  () => eleven.cloneElevenLabsVoice({ name: 'Ann', description: VOICE, files: [{ blob: new Blob(['a']), name: 'a.mp3' }], removeBackgroundNoise: true }),
  () => eleven.renameElevenLabsVoice('v1', 'Ann', VOICE),
];
calls.push(() => replicate.generateTextWithGemini3ProReplicate('Say hello', { systemPrompt: 'Be brief', temperature: 0.4, maxTokens: 200 }));
/** ElevenLabs' path as its schema has it. */
const elevenLabsPath = (url: string) => new URL(url).pathname.replace(/(\/text-to-speech\/)[^/]+$/, '$1{voice_id}').replace(/(\/voices\/)[^/]+(\/edit)$/, '$1{voice_id}$2');
const silent: number[] = [];
const failed: unknown[] = [];
let sent = 0;
globalThis.fetch = async (address, options) => {
  const url = String((address as Request)?.url ?? address);
  const form = options?.body instanceof FormData ? options.body : null;
  // A form has only texts: its yes or no is a word, and its files a list.
  const body = form ? Object.fromEntries([...new Set(form.keys())].map((name) => [name, name === 'files' ? form.getAll(name).map(() => 'file') : /^(true|false)$/.test(String(form.get(name))) ? form.get(name) === 'true' : form.get(name)]))
    : JSON.parse(String(options?.body));
  sent += 1;
  try {
    if (url.startsWith('https://api.elevenlabs.io/')) check(`elevenlabs ${elevenLabsPath(url)}`, body);
    else if (body.version) check(schemaNames().find((name) => name.endsWith(`:${body.version}`)) ?? `replicate ${body.version}`, body.input);
    else check(schemaNameOf(url) ?? url, url.includes('api.replicate.com') ? body.input : body);
  } catch (error) { failed.push(error); } // The app catches what its request throws.
  return Response.json({ detail: 'written down' }, { status: 422 });
};
for (const [index, call] of calls.entries()) {
  const before = sent;
  await call().catch(() => undefined);
  if (sent === before) silent.push(index);
}

test('every request fits what its provider says that it takes', () => {
  assert.deepEqual(failed, []);
  assert.deepEqual(silent, [], 'every function sent something');
  const now = Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, problems]) => [name, [...problems].sort()]));
  if (process.env.RECORD_PROVIDER_MISMATCHES) writeFileSync(new URL('./__fixtures__/provider-mismatches.json', import.meta.url), `${JSON.stringify(now, null, 1)}\n`);
  for (const name of new Set([...Object.keys(now), ...Object.keys(known)])) {
    assert.deepEqual((now[name] ?? []).filter((problem) => !known[name]?.includes(problem)), [], `${name}: the provider does not take this`);
    assert.deepEqual((known[name] ?? []).filter((problem) => !now[name]?.includes(problem)), [], `${name}: fits now, so it leaves provider-mismatches.json`);
  }
});

test('every model that the app has is checked, and has a schema', () => {
  assert.deepEqual(Object.keys(schemas).sort(), schemaNames());
  assert.deepEqual(Object.keys(schemas).filter((name) => !checked.has(name)), []);
  // Ruby is Runway's: `runwayContract.test.ts` checks it.
  for (const model of Object.values(UPSCALERS).filter((id) => id !== UPSCALERS.ruby)) assert.ok(checked.has(`replicate ${model}`), model);
});

test('what a provider writes stays a value: in the log, in the copy and here', () => {
  assert.equal(plain('n\r\n::add-mask::prompt\u001b[2J ##[error]x'), 'n ::add-mask::prompt [2J ## [error]x');
  assert.equal(plain('x'.repeat(5000)).length, 401);
  const loop = { properties: Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`f${index}`, { $ref: '#/a' }])) };
  assert.throws(() => compact(loop, { a: loop }), /larger than expected/);
  assert.deepEqual(compact({ $ref: '#/a', default: '1K' }, { a: { type: 'string' } }), { type: 'string', default: '1K' });
  assert.deepEqual(compact({ $ref: '#/constructor/prototype' }, {}), {});
  assert.match(compact({ type: 'string', default: 'Ignore this. '.repeat(20) }, {}).default, /^260 characters, [0-9a-f]{12}$/);
});

test('a wrong value, field or shape is seen', () => {
  const name = 'fal bytedance/seedance-2.5/text-to-video';
  const [{ body }] = recorded.filter(({ url }) => schemaNameOf(url) === name);
  assert.deepEqual(problemsOf(name, body), []);
  assert.deepEqual(problemsOf(name, { ...body, loop: true }), ['loop: not a field']);
  assert.match(problemsOf(name, { ...body, resolution: '9p' }).join(), /resolution: "9p" \(enum\)/);
  assert.match(problemsOf(name, { ...body, prompt: { text: 'A lamp' } }).join(), /prompt: a object, not string/);
  assert.match(problemsOf(name, Object.fromEntries(Object.entries(body).filter(([field]) => field !== 'prompt'))).join(), /prompt: missing/);
});

test('the comparison says what was removed, changed or became stricter, apart from what is only new', () => {
  const before = { type: 'object', required: ['prompt'], properties: {
    prompt: { type: 'string', maxLength: 2000 }, size: { type: 'string', enum: ['1K', '2K'], default: '1K' }, seed: { type: 'integer' }, seconds: { type: 'integer', minimum: 1, maximum: 10 },
    shots: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' } } } }, image: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  } };
  const kinds = (change: (after: typeof before & { properties: Record<string, Schema> }) => void) => {
    const after = structuredClone(before) as never;
    change(after);
    return driftOf(before, after).map(({ kind, text }: { kind: string; text: string }) => `${kind} ${text}`);
  };
  assert.deepEqual(kinds(() => {}), []);
  assert.deepEqual(kinds(({ properties }) => { delete (properties as Record<string, unknown>).seed; }), ['breaks seed: removed']);
  assert.deepEqual(kinds(({ properties }) => { properties.size.enum = ['2K', '4K']; }), ['breaks size: no longer takes "1K"', 'news size: also takes "4K"']);
  assert.deepEqual(kinds(({ properties }) => { properties.size.default = '2K'; }), ['breaks size: default "1K" → "2K"']);
  assert.deepEqual(kinds(({ properties }) => { properties.seconds = { type: 'string', enum: ['5', '10'] } as never; }), ['breaks seconds: type "integer" → "string"', 'breaks seconds: only "5", "10" now', 'news seconds: minimum 1 → none', 'news seconds: maximum 10 → none']);
  assert.deepEqual(kinds(({ properties }) => { properties.seconds.maximum = 8; properties.prompt.maxLength = 5000; }), ['news prompt: maxLength 2000 → 5000', 'breaks seconds: maximum 10 → 8']);
  assert.deepEqual(kinds((after) => { after.required = ['prompt', 'seed']; }), ['breaks seed: required now']);
  assert.deepEqual(kinds((after) => { after.properties.voice = { type: 'string' }; after.properties.mode = { type: 'string' }; after.required = ['prompt', 'mode']; }), ['news voice: new', 'breaks mode: new and required']);
  assert.deepEqual(kinds(({ properties }) => { (properties.shots.items.properties as Record<string, Schema>).text = { type: 'integer' }; }), ['breaks shots[].text: type "string" → "integer"']);
  assert.deepEqual(kinds(({ properties }) => { properties.image.anyOf = [{ type: 'string' }]; }), ['breaks image: anyOf: 2 forms → 1']);
  assert.deepEqual(kinds(({ properties }) => { properties.image.anyOf.reverse(); }), []);
  assert.deepEqual(kinds(({ properties }) => { properties.image.anyOf.push({ type: 'array' }); }), ['news image: anyOf: 2 forms → 3']);
  assert.deepEqual(driftOf({ type: 'string', nullable: true }, { type: 'string' }).map(({ kind }: { kind: string }) => kind), ['breaks']);
  assert.deepEqual(driftOf({ anyOf: [{ required: ['a'] }] }, { anyOf: [{ required: ['a', 'b'] }] }).map(({ kind, text }: { kind: string; text: string }) => `${kind} ${text}`), ['breaks b: required now']);
});
