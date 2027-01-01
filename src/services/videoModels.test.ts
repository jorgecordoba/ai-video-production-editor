import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';

/** Two models that do not exist: what a contributor would write in `videoModelSpecs.ts`, and nothing else (#126). */
const NEW_ENTRIES = `
  {
    id: 'lumen-2-fal', label: 'Lumen 2 (FAL)', goodFor: 'Made up for a test', guidance: 'Describe the light.',
    host: 'fal', modes: ['t2v', 'i2v'], end: true, nativeAudio: true,
    durations: [4, 9], defaultDuration: 4, aspectRatios: ['16:9', '9:16'],
    request: {
      paths: { text: 'lumen/v2/text', image: 'lumen/v2/image' },
      higgsfield: { text: 'lumen/v2/text', image: 'lumen/v2/image', fields: { imageField: 'first_url' } },
      imageField: 'image_url', endField: 'last_url', aspectOnlyForText: true, resolutions: ['1080p'], durationAsString: true, audioField: { name: 'sound', kind: 'onoff' },
    },
    price: { usdPerSecond: 0.5 },
  },
  {
    id: 'lumen-2-mini', pageId: 'lumen-mini', label: 'Lumen 2 Mini', goodFor: 'Made up for a test',
    host: 'replicate', modes: ['i2v'], onlyWhenChosen: true,
    durations: [6], defaultDuration: 6, fixedLength: true, aspectRatios: ['1:1'],
    request: { paths: { image: 'lumen/lumen-2-mini' }, imageField: 'first_frame' },
    price: { usdPerSecond: 0.25 },
    burst: { family: 'wan', promptLimit: 900 },
  },
`;
const app = await startHeadlessApp({
  specs: 'services/videoModels.ts', filming: 'hub/models.ts', filmingSettings: 'hub/filmingSettings.ts', shotSettings: 'utils/filmingShotSettings.ts', page: 'workspaces/videoGen/videoPageModels.ts',
  job: 'workspaces/videoGen/videoJob.ts', dispatch: 'services/videoGenerationDispatch.ts', hosts: 'utils/videoModelHosts.ts', env: 'services/modelAvailability.ts', rates: 'app/costRates.ts', effective: 'app/effectiveCostRates.ts', burst: 'services/burstModels.ts', burstRunner: 'services/burstModelRunner.ts',
  checks: 'hub/filmShotChecks.ts', prices: 'utils/providerPrices.ts', live: 'app/connections.ts',
}, { 'services/videoModelSpecs.ts': (text: string) => text.replace(/\n\] as const satisfies/, `${NEW_ENTRIES}] as const satisfies`) });
const IMAGE = { base64: 'AA==', mimeType: 'image/png' };
const OWN = app.specs.VIDEO_MODELS.filter((spec: { id: string }) => !spec.id.startsWith('lumen-'));

test('a new model needs its entry alone: Filming, the Video page, Auto, hosts, prices and Burst Frame have it', () => {
  const inFilming = app.filming.FILMING_VIDEO_MODEL_OPTIONS.find(({ id }: { id: string }) => id === 'lumen-2-fal');
  assert.equal(inFilming.label, 'Lumen 2 (FAL)');
  assert.equal(inFilming.provider, 'FAL');
  assert.deepEqual(app.filmingSettings.getVideoDurationConfig('lumen-2-fal'), { supported: true, options: [4, 9], fallback: 4 });
  const flags = app.shotSettings.filmingModelFlags('lumen-2-fal');
  assert.equal(flags.usesEndFrame, true);
  assert.equal(flags.startFrameOptional, false);
  assert.equal(app.shotSettings.filmingModelFlags('lumen-2-mini').usesEndFrame, false);

  const onPage = app.page.MODEL_OPTIONS.find(({ id }: { id: string }) => id === 'lumen-mini');
  assert.equal(onPage.requiresImage, true);
  assert.equal(onPage.provider, 'Replicate');
  assert.ok(app.page.VIDEO_ENGINE_OPTIONS.some(({ id }: { id: string }) => id === 'lumen-mini'));
  assert.deepEqual(app.page.MODEL_ASPECT_RATIOS['lumen-mini'], ['1:1']);
  assert.deepEqual(app.page.VIDEO_DURATION_OPTIONS['lumen-mini'], { supported: false, options: [6], fallback: 6 });
  assert.deepEqual(app.page.videoPagePricing('lumen-2-fal', '720p'), { provider: 'fal', kind: 'video', model: 'lumen/v2/image' });
  assert.ok(app.page.AUTO_CANDIDATES.includes('lumen-2-fal'));
  assert.ok(!app.page.AUTO_CANDIDATES.includes('lumen-mini'), 'only when chosen');

  const rate = app.rates.DEFAULT_MODEL_RATES.find(({ model }: { model?: string }) => model === 'lumen/lumen-2-mini');
  assert.equal(rate.provider, 'replicate');
  assert.ok(rate.unitCost >= 0.25);
  const burst = app.burst.getBurstModel('lumen-mini');
  assert.equal(burst.promptLimit, 900);
  assert.equal(burst.provider, 'Replicate');
  assert.deepEqual(app.burst.burstCost(burst, 6), { usd: 1.5 });
  localStorage.setItem('fal_api_key', 'made-up');
  assert.match(app.burstRunner.burstModelKeyStatus(burst).hint, /Replicate API key missing/, 'a key of fal does not run it');
  localStorage.removeItem('fal_api_key');
  localStorage.setItem('replicate_api_key', 'made-up');
  assert.equal(app.burstRunner.burstModelKeyStatus(burst).ready, true);
  localStorage.removeItem('replicate_api_key');
});

test('a new model goes to its provider with the fields of its entry', async () => {
  localStorage.setItem('replicate_api_key', 'made-up');
  assert.equal(app.hosts.resolveVideoModelHost('lumen-mini', app.env.liveModelEnv()).host, 'replicate');
  assert.equal(app.hosts.resolveVideoModelHost('lumen-mini', app.env.liveModelEnv()).available, true);
  assert.equal(app.hosts.resolveVideoModelHost('lumen-2-fal', app.env.liveModelEnv()).available, false, 'no fal key yet');
  localStorage.setItem('fal_api_key', 'made-up');

  const sentBy = async (job: object) => {
    app.requests.length = 0;
    await assert.rejects(app.dispatch.generateVideo({ prompt: 'A lamp', duration: 8, aspectRatio: '9:16', ...job }));
    return app.requests.filter(({ url }: { url: string }) => /lumen/.test(url)).map(({ url, body }: { url: string; body: string }) => ({ url, body: JSON.parse(body) }));
  };
  const [text] = await sentBy({ model: 'lumen-2-fal', endImage: IMAGE });
  assert.match(text.url, /lumen\/v2\/text$/);
  assert.deepEqual(text.body, { prompt: 'A lamp', aspect_ratio: '9:16', resolution: '1080p', duration: '9', sound: 'on' });
  const [image] = await sentBy({ model: 'lumen-2-fal', startImage: IMAGE, endImage: IMAGE, generateAudio: false });
  assert.match(image.url, /lumen\/v2\/image$/);
  assert.deepEqual(Object.keys(image.body).sort(), ['duration', 'image_url', 'last_url', 'prompt', 'resolution', 'sound']);
  assert.equal(image.body.sound, 'off');

  const pageJob = app.job.videoPageJob({ modelId: 'lumen-mini', prompt: 'A lamp', duration: 6, aspectRatio: '16:9', availableAspectRatios: ['1:1'], startImage: IMAGE, startImageSource: 'x', endImage: IMAGE, supportsEndFrame: true, references: [], kling: {}, settings: {} });
  assert.equal(pageJob.model, 'lumen-2-mini');
  assert.equal(pageJob.endImage, undefined, 'it takes no end frame');
  const [mini] = await sentBy({ ...pageJob, duration: 6 });
  assert.match(mini.url, /lumen/);
  assert.deepEqual(Object.keys(mini.body.input ?? mini.body).sort(), ['aspect_ratio', 'first_frame', 'prompt']);

  app.requests.length = 0;
  await assert.rejects(app.dispatch.generateVideo({ model: 'lumen-2-mini', prompt: 'A lamp', duration: 6, aspectRatio: '1:1' }), /Lumen 2 Mini requires a storyboard or start frame\. Nothing was sent/);
  assert.deepEqual(app.requests, []);
});

test('every entry agrees with itself', () => {
  const names = OWN.flatMap((spec: { id: string; pageId?: string }) => [spec.id, ...(spec.pageId ? [spec.pageId] : [])]);
  assert.equal(new Set(names).size, names.length, 'no two models share a name');
  for (const spec of OWN) {
    const { id, modes, request, durations } = spec;
    assert.ok(durations.includes(spec.defaultDuration), `${id}: its usual length is one it makes`);
    assert.ok(spec.aspectRatios.length > 0 && modes.length > 0, id);
    assert.ok(!spec.end || modes.includes('i2v'), `${id}: an end frame goes with a start frame`);
    assert.equal(modes.includes('reference'), Boolean(spec.references), `${id}: how many references it follows`);
    assert.ok(spec.host === 'local' || spec.price || (spec.host === 'higgsfield' && request?.higgsfield?.price), `${id}: a paid model has a price`);
    if (request) {
      for (const paths of [request.paths, request.higgsfield].filter(Boolean)) {
        assert.equal(Boolean(paths.text), modes.includes('t2v'), `${id}: where it films from text`);
        assert.equal(Boolean(paths.image), modes.includes('i2v'), `${id}: where it films from a start frame`);
      }
      assert.equal(Boolean(spec.end), Boolean(request.endField), `${id}: its end frame has a field`);
      assert.ok(spec.host !== 'fal' || request.paths, `${id}: where fal has it`);
      assert.ok(!request.defaultResolution || request.resolutions?.includes(request.defaultResolution), id);
    }
    if (spec.burst) assert.ok(modes.includes('i2v') && (request || spec.machgen || ['seedance-2.5-i2v-fal', 'seedance-2.0-fal'].includes(id)), `${id}: Burst Frame films it from a start frame`);
  }
});

test('no two rows of Usage & Cost share an id', () => {
  const ids = app.rates.DEFAULT_MODEL_RATES.map(({ id }: { id: string }) => id);
  assert.deepEqual(ids.filter((id: string, index: number) => ids.indexOf(id) !== index), []);
});

test('no model is offered that cannot be sent', async () => {
  for (const spec of OWN) {
    await assert.rejects(app.dispatch.generateVideo({
      model: spec.id, prompt: 'A lamp', duration: spec.defaultDuration, aspectRatio: spec.aspectRatios[0], startImage: IMAGE, references: [IMAGE], audios: [{ base64: 'AA==', mimeType: 'audio/mpeg' }], videos: [{ base64: 'AA==', mimeType: 'video/mp4' }],
    }), (error: Error) => !/Unknown video model|is not a function/.test(error.message), spec.id);
  }
});

test('a price read after the start reaches the estimates', () => {
  const priceNow = () => app.effective.getEffectiveCostRates().find(({ id }: { id: string }) => id === 'fal-seedance-25-i2v').unitCost;
  const before = priceNow();
  app.prices.setLivePrices(new Map([['rate:fal-seedance-25-i2v', { values: [0.95], date: '2026-12-28' }]]));
  assert.notEqual(priceNow(), before);
});

test('Filming refuses a name it does not have before any paid step', () => {
  assert.throws(() => app.checks.assertVideoModelRuns('higgsfield-dop-lite'), /Higgsfield removed .*Nothing was sent/);
  for (const id of ['seedance-2-fal', 'nope', 'toString', '__proto__']) assert.throws(() => app.checks.assertVideoModelRuns(id), /Filming has no video model .*Nothing was sent/, id);
  assert.equal(app.shotSettings.filmingModelFlags('toString').referenceImageLimit, 0);
});
