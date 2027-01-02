/** What a take costs with other models (#285), on the real hub: the numbers are those of the review, and taking one can be undone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';

const app = await startHeadlessApp({ state: 'hub/state.ts', prices: 'hub/filmingPrices.ts', settings: 'hub/filmingSettings.ts', images: 'hub/imagePricesOfModels.ts', models: 'hub/models.ts', reference: 'hub/referenceModels.ts', cheaper: 'utils/cheaperModels.ts', session: 'project/session.ts', writers: 'project/lifecycle/sessionWriters.ts', batch: 'hub/filmBatch.ts', film: 'hub/filmShot.ts', specs: 'services/videoModels.ts' });
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const { hub } = app.state;
for (const key of ['fal_api_key', 'runway_api_key', 'gemini_api_key', 'replicate_api_key']) localStorage.setItem(key, 'fake');

const take = (model: string, more: object = {}) => ({ model, filming: app.settings.getGlobalFilmingSettings(), seconds: 5, images: [{ kind: 'start', url: 'blob:a' }], files: {}, hasClip: false, isBurst: false, audioUrls: [] as string[], aspectRatio: '16:9', ...more });

test('every model is compared at the price that its own review shows', () => {
  const { current, others } = app.prices.pricesOfTake(take('seedance-2.5-i2v-fal'));
  assert.equal(current!.usd, app.settings.filmingTakeUsd('seedance-2.5-i2v-fal', app.settings.getGlobalFilmingSettings(), 5, {}, 1));
  let compared = 0;
  let onRunway = 0;
  for (const option of others.filter(({ access, usd, seconds, host }) => access === 'ready' && usd !== null && seconds !== null && host !== 'local')) {
    const settings = { ...app.settings.getGlobalFilmingSettings(), ...(option.runway ? { runwayResolution: option.runway.resolution, runwayImageMode: option.runway.imageMode } : {}) };
    const shown = option.runway ? app.settings.filmingTakeCredits(option.id, settings, option.seconds!, 1, false)! * 0.01 : app.settings.filmingTakeUsd(option.id, settings, option.seconds!, {}, 1);
    if (shown === null) continue;
    assert.ok(Math.abs(option.usd! - shown) < 1e-6, `${option.id}: ${option.usd} here, ${shown} in its review`);
    compared += 1;
    onRunway += Number(Boolean(option.runway));
  }
  assert.ok(compared >= 20, `only ${compared}`);
  assert.ok(onRunway >= 5, `only ${onRunway} of Runway`);
});

test('a take of 21:9 is compared only with models that film it so', () => {
  const wide = app.prices.pricesOfTake(take('seedance-2.5-i2v-fal', { aspectRatio: '21:9' })).others.map(({ id }) => id);
  assert.ok(wide.length > 0);
  for (const id of wide) assert.ok(app.specs.videoModelSpec(id)?.aspectRatios.includes('21:9'), id);
  // One that has no 21:9 films it in 16:9, which the others make too.
  assert.ok(app.prices.pricesOfTake(take('kling-v3-pro-i2v-fal', { aspectRatio: '21:9' })).others.some(({ id }) => id.startsWith('runway-')));
});

test('a model taken for every shot, and Undo', () => {
  hub.patch({ videoModel: 'seedance-2.5-i2v-fal' });
  const before = app.settings.getGlobalFilmingSettings();
  const option = app.prices.getBarPrices().others.find(({ id }) => id === 'runway-seedance25')!;
  assert.equal(option.access, 'ready');
  const undo = app.prices.takeModelForAll(option);
  assert.equal(hub.now().videoModel, 'runway-seedance25');
  assert.equal(app.settings.getGlobalFilmingSettings().runwayResolution, option.runway!.resolution);
  assert.ok(Math.abs(app.prices.getBarPrices().current!.usd! - option.usd!) < 1e-9, 'it costs what it said');
  undo();
  assert.deepEqual([hub.now().videoModel, app.settings.getGlobalFilmingSettings()], ['seedance-2.5-i2v-fal', before]);
});

test('with Auto there is nothing to compare until it picks', () => {
  hub.patch({ videoModel: 'auto' });
  assert.equal(app.prices.getBarPrices().current, null);
});

test('images of Concept: the price of the bar, the size that goes with the model, and Undo', () => {
  hub.patch({ referenceImageModel: 'nano', imageSize: '4K', referenceAspectRatio: '16:9' });
  const prices = app.images.getImagePricesOfBar();
  assert.equal(prices.current!.usd, app.reference.projectImagePrice('nano', '16:9', 0)!.usd);
  for (const { id, usd, access } of prices.others) {
    assert.ok(!['qwen', 'firered', 'qwen-multiangle', 'gpt-image-2-fal', 'gen4-image-turbo-runway'].includes(id), `${id} needs an image`);
    if (usd !== null) assert.ok(usd >= 0 && Number.isFinite(usd), `${id} ${access}`);
  }
  const option = prices.others.find(({ id }) => id === 'seedream-v55-fal')!;
  assert.equal(option.resolution, '2k');
  const undo = app.images.takeImageModel(option);
  assert.deepEqual([hub.now().referenceImageModel, hub.now().imageSize], ['seedream-v55-fal', '2K']);
  assert.equal(app.images.getImagePricesOfBar().current!.usd, option.usd, 'it costs what it said');
  undo();
  assert.deepEqual([hub.now().referenceImageModel, hub.now().imageSize], ['nano', '4K']);
});

test('Batch: no reference loses an image that it has now', () => {
  const item = (id: string, imageUrl: string | null) => ({ id, type: 'environment', name: id, description: id, prompt: id, imageUrl, tags: [] }) as never;
  hub.patch({ referenceImageModel: 'nano', imageSize: '1K' });
  const ids = (list: never[]) => app.images.pricesOfReferences(list).others.map(({ id }) => id);
  assert.ok(ids([item('a', null)]).includes('seedream-v55-fal'));
  const sent = app.images.pricesOfReferences([item('a', PIXEL), item('b', null)]);
  assert.equal(sent.current!.id, 'nano');
  assert.ok(sent.others.length > 0);
});

const shotOf = (more: object = {}) => ({ shot: 1, scene: 1, prompt: 'A walk', motionPrompt: 'Walks to the door.', imageUrl: PIXEL, characters: [], ...more }) as never;
const until = async (done: () => unknown, what: string) => { for (let tries = 0; tries < 400; tries += 1) { if (done()) return; await new Promise((resolve) => setTimeout(resolve, 5)); } assert.fail(what); };

test('Use in a review asks again with the other model, also when the project asks no more: nothing is paid without it', async () => {
  const open = () => hub.now().openReview as unknown as { kind: string; request: { take: { model: string } }; resolve: (answer: object) => void } | null;
  app.writers.startProjectSession('/p');
  app.session.resetShotPrompts([shotOf()]);
  hub.patch({ videoModel: 'seedance-2.5-i2v-fal', useGeminiContextMemory: false, skipFilmingReview: true });
  app.answers.fetch = () => new Response('{}', { status: 422 }) as never;
  app.requests.length = 0;
  const option = app.prices.pricesOfTake(take('seedance-2.5-i2v-fal')).others.find(({ id }) => id === 'runway-seedance25')!;
  const asked = app.prices.reviewWithModel(1, option);
  await until(() => open() || hub.now().error, 'no review opened');
  assert.equal(hub.now().error, null);
  assert.equal(open()!.request.take.model, 'runway-seedance25');
  assert.deepEqual(app.requests.map(({ url }) => url), []);
  open()!.resolve({ approved: false });
  await asked;
  assert.deepEqual(app.requests.map(({ url }) => url), [], 'a no pays nothing');
  hub.patch({ skipFilmingReview: false });
});

test('Seedance 2.5 that hears a clip goes to fal, and has its price, also when BytePlus is chosen', () => {
  const clip = { id: 'v', label: 'Teo.mp3', url: 'https://cdn.example.com/teo.mp3', durationSecs: 4, source: 'upload' };
  localStorage.setItem('byteplus_api_key', 'fake');
  localStorage.setItem('bytedance_provider_preference_v1', 'byteplus');
  try {
    const line = (more: object) => app.batch.filmingLine(shotOf(more), 'seedance-2.5-omni-fal').usd!;
    assert.equal(line({}), 1.15);
    assert.equal(line({ filmingAudioReferences: [clip] }), 2.365);
    const prices = (audioUrls: string[], excluded: string[] = []) => app.prices.pricesOfTake(take('seedance-2.5-omni-fal', { images: [{ kind: 'reference', url: 'blob:r' }], audioUrls }), excluded).current!;
    assert.deepEqual([prices([]).usd, prices([]).host], [1.15, 'byteplus']);
    assert.deepEqual([prices([clip.url]).usd, prices([clip.url]).host], [2.365, 'fal']);
    assert.equal(prices([clip.url], [clip.url]).host, 'byteplus', 'left out in the review');
  } finally {
    localStorage.removeItem('byteplus_api_key');
    localStorage.removeItem('bytedance_provider_preference_v1');
  }
});

test('the review that Use closes does not say that the filming was cancelled', async () => {
  const open = () => hub.now().openReview as unknown as { key: number; request: { take: { model: string } }; resolve: (answer: object) => void } | null;
  const statuses = () => String((hub.now() as { notice?: string | null }).notice ?? '');
  hub.patch({ notice: null } as never);
  app.session.resetShotPrompts([shotOf()]);
  hub.patch({ videoModel: 'seedance-2.5-i2v-fal', error: null });
  const first = app.film.handleGenerateShotVideo(1, { confirmUncollected: true, review: true });
  await until(open, 'no review opened');
  const option = app.prices.pricesOfTake(take('seedance-2.5-i2v-fal')).others.find(({ id }) => id === 'runway-seedance25')!;
  const key = open()!.key;
  open()!.resolve({ approved: false });
  const again = app.prices.reviewWithModel(1, option);
  await first;
  await until(() => open() && open()!.key !== key, 'not asked again');
  assert.equal(open()!.request.take.model, 'runway-seedance25');
  assert.ok(!statuses().includes('cancelled'), statuses());
  open()!.resolve({ approved: false });
  await again;
  assert.match(statuses(), /filming cancelled/, 'a real no says it');
});
