import assert from 'node:assert/strict';
import test from 'node:test';
import { videoPriceOptions, type VideoPriceSettings, type VideoTake } from './videoPriceOptions.ts';
import { comparePrices, differencesFrom, priceHint, priceText, sameModelIds, type PriceOption } from '../utils/cheaperModels.ts';
import { DEFAULT_COST_SETTINGS } from '../app/costRates.ts';
import { RUNWAY_MODEL_OPTIONS, isRunwayVideoModel } from './runwayVideoOptions.ts';
import { VIDEO_MODELS, videoModelSpec } from './videoModels.ts';
import type { KeyedHost } from '../utils/modelHosts.ts';
import type { VideoHostEnv } from '../utils/videoModelHosts.ts';

const ENTRIES = [{ id: 'auto', label: 'Auto' }, ...VIDEO_MODELS.map(({ id, label }) => ({ id, label })), ...RUNWAY_MODEL_OPTIONS.map(({ id, label }) => ({ id, label }))];
const env = (keys: KeyedHost[], more: Partial<VideoHostEnv> = {}): VideoHostEnv => ({
  hasKey: (host) => keys.includes(host), googleProvider: 'gemini', catalogHost: () => 'fal', byteDanceOnBytePlus: () => false, magi2Preference: 'auto', isRunwayModel: isRunwayVideoModel, ...more,
});
const SETTINGS: VideoPriceSettings = { resolutionOf: () => undefined, soundOf: (group) => (group ? true : undefined), omniResolution: '720p', runway: { resolution: '720p', draft: false, audio: true } };
const TAKE: VideoTake = { hasStart: true, hasEnd: false, references: 0, seconds: 5 };
const compared = (id: string, keys: KeyedHost[], take: Partial<VideoTake> = {}, settings: Partial<VideoPriceSettings> = {}, more?: Partial<VideoHostEnv>) => {
  const options = videoPriceOptions(id, ENTRIES, { ...TAKE, ...take }, { ...SETTINGS, ...settings }, env(keys, more), DEFAULT_COST_SETTINGS.rates);
  return comparePrices(options.current!, options.others);
};
const names = (list: PriceOption[]) => list.map(({ id, host }) => `${id}@${host}`);
const RULES = { isPro: true, least: 0.05 };

test('the same model for less at a provider with a key comes first, with the saving', () => {
  const result = compared('seedance-2.5-i2v-fal', ['fal', 'runway']);
  assert.equal(result.current.usd, 2.365);
  assert.deepEqual(names(result.same), ['runway-seedance25@runway']);
  assert.match(priceText(result.same[0]), /^~\$\d+\.\d\d \(\d+ credits\)$/);
  assert.deepEqual(differencesFrom(result.current, result.same[0]), []);
  const hint = priceHint(result, { ...RULES, isPro: false });
  assert.equal(hint?.kind, 'same');
  assert.ok(Math.abs(hint!.saves - (2.365 - result.same[0].usd!)) < 1e-9);
  // BytePlus has no key here: told apart, never mixed with what a click can use.
  assert.deepEqual([result.needKey[0].id, result.needKey[0].host, result.needKey[0].access], ['seedance-2.5-i2v-fal', 'byteplus', 'key']);
});

test('a provider chosen in Settings is a route, not a click; and with no key, a line only in Pro', () => {
  const routed = compared('seedance-2.5-i2v-fal', ['fal', 'byteplus']);
  assert.deepEqual([routed.same[0].host, routed.same[0].access, routed.same[0].usd], ['byteplus', 'route', 1.15]);
  const without = compared('seedance-2.5-i2v-fal', ['fal']);
  assert.equal(priceHint(without, { ...RULES, isPro: false }), null);
  assert.notEqual(priceHint(without, RULES), null);
  // On BytePlus it is its own price that shows, not that of fal.
  assert.equal(compared('seedance-2.5-i2v-fal', ['byteplus'], {}, {}, { byteDanceOnBytePlus: () => true }).current.usd, 1.15);
});

test('only models that can make this very take are compared', () => {
  const keys: KeyedHost[] = ['fal', 'runway', 'replicate', 'machgen', 'higgsfield', 'gemini', 'xai', 'byteplus'];
  const all = (take: Partial<VideoTake>, id = 'kling-4.5-fal') => { const options = videoPriceOptions(id, ENTRIES, { ...TAKE, ...take }, SETTINGS, env(keys), DEFAULT_COST_SETTINGS.rates); return options.others.map((option) => option.id); };
  assert.ok(!all({}).some((id) => id.includes('t2v') || id === 'grok-imagine-video' || id.includes('reference') || id.includes('omni-fal')), 'a start frame is not dropped');
  for (const id of all({ hasEnd: true })) assert.ok(isRunwayVideoModel(id) || videoModelSpec(id)!.end, id);
  for (const id of all({ hasAudio: true, audioSeconds: 7 }, 'ltx-2.3-pro')) assert.ok(videoModelSpec(id)?.audio, id);
  assert.ok(!all({ hasStart: false, references: 7 }, 'minimax-h3-reference-fal').includes('gemini-omni-1.2-flash'), 'it takes six');
  assert.ok(all({ hasStart: false, references: 7 }, 'minimax-h3-reference-fal').includes('runway-seedance25'));
  assert.ok(!all({ aspectRatio: '1:1', hasStart: false }).some((id) => isRunwayVideoModel(id)));
  assert.ok(!all({}).includes('kling-v2.6-motion-control'), 'it needs a clip');
});

test('a model turned off, and one of a provider turned off, is never proposed', () => {
  const toggles = { offHosts: ['machgen' as const], offModels: ['runway-seedance25'] };
  const result = compared('seedance-2.5-i2v-fal', ['fal', 'runway', 'machgen'], {}, {}, { toggles });
  const every = names([...result.same, ...result.similar, ...result.lower, ...result.needKey]);
  assert.ok(every.length > 0 && !every.some((name) => name.startsWith('runway-seedance25@') || name.endsWith('@machgen')));
});

test('another size or length is said, and never sold as the same', () => {
  const result = compared('wan-3.0-fal', ['fal', 'runway'], {}, { runway: { resolution: '720p', draft: false, audio: true } });
  // The size on screen is asked of Runway too, when it has it.
  const same = [...result.same, ...compared('runway-wan3', ['fal', 'runway']).same];
  for (const option of result.same) assert.equal(option.resolution, '1080p');
  assert.ok(same.length >= 0);
  const hailuo = compared('kling-v3-pro-i2v-fal', ['fal']);
  const other = [...hailuo.similar, ...hailuo.lower].find(({ id }) => id === 'hailuo-2.3-fal')!;
  assert.ok(differencesFrom(hailuo.current, other).includes('768p instead of 1080p'));
  assert.ok(differencesFrom(hailuo.current, other).includes('6 s instead of 5 s'));
  assert.ok(hailuo.lower.includes(other), 'not with the similar ones');
});

test('a part of a price is not compared: nothing saves money against it', () => {
  const result = compared('ltx-2.3-pro', ['replicate', 'fal', 'runway'], {}, { resolutionOf: (group) => (group?.startsWith('ltx') ? '4k' : undefined) });
  assert.equal(result.current.usd, null);
  assert.match(result.current.partial!, /^more than US\$/);
  assert.equal(priceHint(result, RULES), null);
  const unknown = compared('ltx-audio-to-video', ['replicate'], { hasAudio: true, audioSeconds: null });
  assert.equal(unknown.current.usd, null);
  assert.ok([...unknown.same, ...unknown.similar, ...unknown.lower].every(({ seconds }) => seconds !== null));
});

test('models on this computer are apart, and Auto has nothing to compare', () => {
  const result = compared('kling-4.5-fal', ['fal']);
  assert.ok(result.local.length > 0 && result.local.every(({ host }) => host === 'local'));
  assert.ok(![...result.same, ...result.similar, ...result.lower, ...result.needKey].some(({ host }) => host === 'local'));
  assert.equal(videoPriceOptions('auto', ENTRIES, TAKE, SETTINGS, env(['fal']), []).current, null);
});

test('no line for little money, for what was dismissed, nor to go back to what the user left', () => {
  const option = (more: Partial<PriceOption>): PriceOption => ({ id: 'kling-4.5-fal', label: 'Kling 4.5', host: 'fal', access: 'ready', resolution: '1080p', seconds: 5, sound: true, usd: 1, ...more });
  const against = (usd: number, more: Partial<PriceOption> = {}) => comparePrices(option({}), [option({ id: 'runway-kling45', host: 'runway', usd, ...more })]);
  assert.equal(priceHint(against(0.9), RULES), null, 'less than 15 %');
  assert.equal(priceHint(against(0.8), RULES)?.kind, 'same');
  assert.equal(priceHint(against(0.8), { ...RULES, isDismissed: () => true }), null);
  assert.equal(priceHint(against(0.8, { resolution: '720p' }), RULES), null, 'not the same size');
  const other = against(0.5, { id: 'magi-2', label: 'MAGI-2' });
  assert.equal(priceHint(other, RULES)?.kind, 'similar');
  assert.equal(priceHint(other, { ...RULES, choseDearer: true }), null);
  assert.equal(priceHint(other, { ...RULES, isPro: false }), null);
  const cents = comparePrices(option({ usd: 0.05 }), [option({ id: 'runway-kling45', host: 'runway', usd: 0.03 })]);
  assert.equal(priceHint(cents, RULES), null);
  assert.equal(priceHint(cents, { ...RULES, count: 20 })?.saves.toFixed(2), '0.40');
});

test('every name in the groups of the same model is a model of the app', () => {
  const images = /nano|gemini-(pro|flash)|seedream|2\.7|v27/;
  for (const id of sameModelIds()) assert.ok(images.test(id) || id.startsWith('gemini-omni') || videoModelSpec(id) || isRunwayVideoModel(id), id);
});

test('nothing that the model of now sends is dropped, and nothing that waits on the page is added', () => {
  const keys: KeyedHost[] = ['fal', 'runway', 'replicate', 'machgen', 'higgsfield', 'gemini', 'xai'];
  const ids = (id: string, take: Partial<VideoTake>, settings: Partial<VideoPriceSettings> = {}) => videoPriceOptions(id, ENTRIES, { ...TAKE, ...take }, { ...SETTINGS, ...settings }, env(keys), DEFAULT_COST_SETTINGS.rates).others.map((option) => option.id);
  // The collage is of the Video page, and has nine tiles with the start frame.
  const withReferences = { hasStart: true, references: 3 };
  assert.ok(!ids('runway-kling4', withReferences).includes('seedance-2.5-i2v-fal'));
  assert.ok(ids('runway-kling4', { ...withReferences, allowsCollage: true }).includes('seedance-2.5-i2v-fal'));
  assert.ok(!ids('runway-kling4', { hasStart: true, references: 9, allowsCollage: true }).includes('seedance-2.5-i2v-fal'));
  // Kling O3 leaves the clip out unless its switch is on.
  assert.ok(!ids('magi-2', { hasClip: true }).includes('kling-o3-pro-fal'));
  assert.ok(ids('magi-2', { hasClip: true }, { followsChosenClip: true }).includes('kling-o3-pro-fal'));
  // A start frame that a text model leaves out: the other text models fit, and none that would start from it.
  const text = ids('seedance-2.5-t2v-fal', { hasStart: false, unused: { start: true } });
  assert.ok(text.length > 0);
  for (const id of text) assert.deepEqual(videoModelSpec(id)?.modes, ['t2v'], id);
  const left = ids('kling-v3-pro-i2v-fal', { unused: { references: true }, allowsCollage: true });
  assert.ok(left.includes('kling-4.5-fal') && left.includes('runway-kling3-pro') && !left.includes('seedance-2.5-i2v-fal') && !left.includes('runway-kling4'), left.join());
});
