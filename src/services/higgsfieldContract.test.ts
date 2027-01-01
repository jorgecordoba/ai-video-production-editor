/** What the app sends to Higgsfield, against the schemas its site publishes (#280, #282), and what it says it costs (#281). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { higgsfieldProblems as problems } from '../../tests/support/higgsfield-schema.mjs';
import { buildHiggsfieldVideoInput, resolveCatalogProvider, videoTakeRate } from './higgsfieldVideoModels.ts';
import { higgsfieldRate, higgsfieldUsageModel, schemaVideoPath, VIDEO_MODELS, videoModelRates, videoModelSpec } from './videoModels.ts';
import { burstCost, getBurstModel } from './burstModels.ts';
import { BUILT_IN_RATE_PRICES } from '../utils/providerPrices.ts';
import { removedModel } from '../utils/removedModels.ts';

const hosted = VIDEO_MODELS.filter((spec) => spec.request?.higgsfield && !removedModel(spec.id));

test('every video body the app can send is one the model takes', () => {
  assert.ok(hosted.length > 10);
  for (const spec of hosted) for (const hasStart of [false, true]) {
    if (!spec.modes.includes(hasStart ? 'i2v' : 't2v')) continue;
    const path = schemaVideoPath(spec, spec.request!.higgsfield, hasStart);
    for (const duration of spec.durations) for (const aspectRatio of spec.aspectRatios) for (const audio of [undefined, true, false]) for (const resolution of [undefined, ...(spec.request!.resolutions ?? [])]) {
      const frames = hasStart ? { imageUrl: 'https://example.com/a.png', endImageUrl: spec.end ? 'https://example.com/b.png' : undefined } : {};
      const { input } = buildHiggsfieldVideoInput(spec.id, 'A lamp', { duration, aspectRatio, audio, resolution, negativePrompt: 'blur', ...frames });
      assert.deepEqual(problems(path, input), [], `${spec.id} → ${path}`);
      // What was asked for arrives: the frames, the length and the sound.
      const sent = JSON.stringify(input);
      for (const frame of Object.values(frames)) if (frame) assert.ok(sent.includes(frame), `${spec.id}: ${frame}`);
      assert.equal(input.duration, duration);
      const { audioField } = { ...spec.request!, ...spec.request!.higgsfield!.fields };
      if (audioField && audio === false) assert.ok([false, 'off'].includes(input[audioField.name] as never), `${spec.id}: sound off`);
    }
  }
});

test('models Higgsfield does not list are not sent to it', () => {
  for (const id of ['minimax-h3-fal', 'pixverse-v6-fal']) assert.equal(videoModelSpec(id)?.request?.higgsfield, undefined, id);
  assert.ok(videoModelSpec('higgsfield-dop-lite'), 'a project saved with it keeps its choice, and is told');
  assert.ok(removedModel('higgsfield-dop-lite'));
});

test('the price of a take is the one of the provider that films it', () => {
  const store = new Map<string, string>();
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => store.get(key) ?? null } });
  try {
    const kling = videoModelSpec('kling-v3-std-fal')!;
    const provider = () => videoTakeRate(kling)?.provider;
    assert.equal(provider(), 'fal');
    store.set('higgsfield_api_key', 'id:secret');
    assert.equal(resolveCatalogProvider(kling.id), 'higgsfield');
    assert.deepEqual([provider(), videoTakeRate(kling)?.unitCost, videoTakeRate(kling, { silent: true })?.unitCost], ['higgsfield', 0.1071, 0.0714]);
    assert.equal(burstCost(getBurstModel('kling-v3-std-fal')!, 5)?.usd, 0.36); // without sound
    const hailuo = videoModelSpec('hailuo-2.3-fal')!;
    assert.deepEqual([6, 10].map((seconds) => videoTakeRate(hailuo, { seconds })?.unitCost), [0.0467, 0.056]);
    store.set('fal_api_key', 'key');
    assert.equal(provider(), 'fal');
    assert.equal(burstCost(getBurstModel('kling-v3-std-fal')!, 5)?.usd, 0.42);
    store.set('video_provider_preference_v1', 'higgsfield');
    assert.equal(provider(), 'higgsfield');
    assert.equal(videoTakeRate(videoModelSpec('kling-4.0-hf')!)?.unitCost, 0.1879);
    // A model whose price there is not known has none: not the one of fal.
    const unknown = { ...kling, request: { ...kling.request!, higgsfield: { ...kling.request!.higgsfield!, price: undefined } } };
    assert.equal(videoTakeRate(unknown), undefined);
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('Usage & Cost writes a job down under the row that prices it, and every row has a price that is read again', () => {
  for (const spec of hosted) {
    const { text, image } = spec.request!.higgsfield!;
    const rows = videoModelRates(spec).filter((row) => row.provider === 'higgsfield');
    assert.ok(rows.length, spec.id);
    for (const row of rows) assert.equal(BUILT_IN_RATE_PRICES[row.id], row.unitCost, row.id);
    for (const path of [text, image]) for (const take of [{}, { silent: true }, { seconds: 10 }]) {
      assert.equal(higgsfieldUsageModel(path!, take), higgsfieldRate(spec, take)?.model, path);
    }
  }
  assert.equal(higgsfieldUsageModel('somebody/else'), 'somebody/else');
});
