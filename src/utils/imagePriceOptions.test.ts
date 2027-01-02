import assert from 'node:assert/strict';
import test from 'node:test';
import { imagePriceOptions, imageSizeOfModel } from './imagePriceOptions.ts';
import { imagePrice } from './imagePrices.ts';
import { comparePrices, differencesFrom, priceHint, priceSummary } from './cheaperModels.ts';
import { dispatchedImageModel } from '../workspaces/imageGen/imageJob.ts';
import { settingsPlaceOfOption } from '../components/settingsPlace.ts';
import type { ImageHostEnv } from './imageModelHosts.ts';
import type { KeyedHost } from './modelHosts.ts';

const ENTRIES = ['auto', 'nano', 'nano-banana-2-fal', 'gemini-pro', 'nano-banana-pro', 'seedream-v55-fal', 'seedream-v55-edit-fal', 'wan-2.7-pro-fal', 'wan-2.7-image-pro', 'z-turbo', 'gpt-image-1.5', 'draw-things'].map((id) => ({ id, label: id }));
const LIMITS: Record<string, number> = { nano: 14, 'nano-banana-2-fal': 14, 'gemini-pro': 14, 'nano-banana-pro': 14, 'seedream-v55-edit-fal': 10, 'wan-2.7-pro-fal': 4, 'wan-2.7-image-pro': 9 };
const env = (keys: KeyedHost[], more: Partial<ImageHostEnv> = {}): ImageHostEnv => ({ hasKey: (host) => keys.includes(host), googleProvider: 'gemini', catalogHost: () => 'fal', byteDanceOnBytePlus: () => false, magi2Preference: 'auto', isRunwayModel: () => false, ...more } as ImageHostEnv);
const options = (id: string, keys: KeyedHost[], { references = 0, size = '2K' as '1K' | '2K' | '4K', more = {} as Partial<ImageHostEnv> } = {}) => imagePriceOptions(id, ENTRIES, {
  env: env(keys, more),
  sends: (model) => (model.includes('edit') && !references ? null : Math.min(LIMITS[model] ?? 0, references)),
  sizeOf: (model) => imageSizeOfModel(model, size, '16:9'),
  priceOf: (model, host, images) => { const price = imagePrice(model, { imageSize: size, aspectRatio: '16:9', images, host }); return price && { usd: price.usd, priceDate: price.updatedAt }; },
});
const compared = (...args: Parameters<typeof options>) => { const { current, others } = options(...args); return comparePrices(current!, others); };

test('the same image model at another provider, and the setting that chooses it', () => {
  const result = compared('nano-banana-2-fal', ['fal', 'gemini']);
  const price = (id: string, host: string) => imagePrice(id, { imageSize: '2K', aspectRatio: '16:9', images: 0, host })!.usd!;
  assert.equal(result.current.usd, price('nano-banana-2-fal', 'fal'));
  const google = price('nano', 'gemini');
  assert.deepEqual(result.same.map(({ id }) => id), google < result.current.usd! ? ['nano'] : []);
  const { current, others } = options('seedream-v55-fal', ['fal', 'byteplus']);
  const routed = others.find(({ host }) => host === 'byteplus')!;
  assert.deepEqual([routed.id, routed.access, routed.usd], ['seedream-v55-fal', 'route', price('seedream-v55-fal', 'byteplus')]);
  assert.equal(current!.host, 'fal');
});

test('a model that would leave images out is not an alternative, nor an edit with none', () => {
  const ids = options('wan-2.7-image-pro', ['replicate', 'fal', 'gemini'], { references: 6 }).others.map(({ id }) => id);
  assert.ok(ids.includes('nano') && ids.includes('seedream-v55-edit-fal'));
  for (const id of ['wan-2.7-pro-fal', 'z-turbo', 'seedream-v55-fal']) assert.ok(!ids.includes(id), id);
  assert.ok(!options('nano', ['fal', 'gemini']).others.some(({ id }) => id.includes('edit')));
});

test('a bigger image for less is proposed; a smaller one says so', () => {
  const result = compared('wan-2.7-pro-fal', ['fal', 'replicate']);
  assert.deepEqual(result.same.map(({ id }) => id), ['wan-2.7-image-pro']);
  assert.deepEqual(differencesFrom(result.current, result.same[0]), ['2K instead of about 1K']);
  const hint = priceHint(result, { isPro: false, least: 0.01, count: 19 });
  assert.equal(hint?.kind, 'same');
  assert.ok(Math.abs(hint!.saves - (result.current.usd! - result.same[0].usd!) * 19) < 1e-9);
  assert.equal(priceHint(compared('wan-2.7-image-pro', ['fal', 'replicate']), { isPro: false, least: 0.01 }), null);
});

test('no price is never zero, the computer is apart, and Auto has nothing to compare', () => {
  const result = compared('gpt-image-1.5', ['fal', 'gemini', 'replicate']);
  assert.equal(result.current.usd, null);
  assert.equal(priceHint(result, { isPro: true, least: 0.01 }), null);
  assert.deepEqual(result.local.map(({ id }) => id), ['draw-things']);
  assert.ok(![...result.same, ...result.similar, ...result.lower].some(({ host }) => host === 'local'));
  assert.equal(options('auto', ['fal']).current, null);
  assert.equal(priceSummary(options('auto', ['fal'])), null);
});

test('what agents read says what needs a key or a setting', () => {
  const summary = priceSummary(options('wan-2.7-pro-fal', ['fal']))!;
  assert.deepEqual(summary.cheaperSameModel, []);
  assert.equal(summary.cheaperWithoutKey[0].modelId, 'wan-2.7-image-pro');
  assert.match(summary.cheaperWithoutKey[0].needs!, /API key/);
});

test('a provider turned off is not proposed, not even as the other one of a model', () => {
  const toggles = { offHosts: ['byteplus' as const, 'replicate' as const], offModels: [] };
  const { others } = options('seedream-v55-fal', ['fal', 'byteplus', 'replicate'], { more: { toggles } });
  assert.ok(!others.some(({ host }) => host === 'byteplus' || host === 'replicate'));
});

test('the Images page has its own names for some models: they are the same model all the same', () => {
  const MODELS: Record<string, string> = { 'wan-v27-pro-fal': 'wan-2.7-pro-fal', 'wan-v27-image-pro-replicate': 'wan-2.7-image-pro', 'nano-banana-2-fal-edit': 'nano-banana-2-fal', 'gemini-flash': 'nano' };
  for (const [page, model] of Object.entries(MODELS)) assert.equal(dispatchedImageModel(page as never), model);
  const same = (id: string) => {
    const { current, others } = imagePriceOptions(id, Object.keys(MODELS).map((entry) => ({ id: entry, label: entry })), { env: env(['fal', 'replicate', 'gemini']), sends: () => 1, sizeOf: () => '2k', priceOf: (entry) => ({ usd: entry === id ? 1 : 0.5 }), modelOf: (entry) => dispatchedImageModel(entry as never) });
    return comparePrices(current!, others).same.map((option) => option.id);
  };
  assert.deepEqual(same('wan-v27-pro-fal'), ['wan-v27-image-pro-replicate']);
  assert.deepEqual(same('nano-banana-2-fal-edit'), ['gemini-flash']);
});

test('Settings opens on the row that has the choice, and a missing key on its own', () => {
  const place = (id: string, host: string, access = 'route') => settingsPlaceOfOption({ id, host, access } as never).provider;
  assert.deepEqual([place('gemini-pro', 'replicate'), place('veo-3.1', 'replicate'), place('nano', 'gemini')], ['google', 'google', 'google']);
  assert.deepEqual([place('seedream-v55-fal', 'fal'), place('seedance-2.5-i2v-fal', 'byteplus'), place('kling-4.5-fal', 'fal'), place('kling-4.5-fal', 'higgsfield')], ['byteplus', 'byteplus', 'higgsfield', 'higgsfield']);
  assert.equal(settingsPlaceOfOption({ id: 'veo', host: 'replicate', access: 'route' } as never).isRoute, true);
  assert.equal(settingsPlaceOfOption({ id: 'veo', host: 'replicate', access: 'key' } as never).isRoute, undefined);
  assert.deepEqual([place('z-turbo', 'replicate', 'key'), place('kling-4.5-fal', 'fal', 'key'), place('nano', 'gemini', 'key')], ['replicate', 'fal', 'google']);
});
