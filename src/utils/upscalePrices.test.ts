import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { readPrices } from './livePrices.ts';
import { setLivePrices } from './providerPrices.ts';
import { upscalePrice } from './upscalePrices.ts';
import { UPSCALERS, topazFactor, upscaledOutput, upscaleInput } from './upscaleRequest.ts';
import { stepPrice, planPipeline, sanitizeSettings } from '../workspaces/upscale-pro/upscaleOps.ts';
import { UPSCALE_FALLBACK_RATES } from '../workspaces/upscale-pro/upscaleModels.ts';

afterEach(() => setLivePrices(new Map()));
const usd = (model: string, width: number, height: number, fps = 0, seconds = 0) => {
  const price = upscalePrice(model, { width, height, fps, seconds });
  return price && Number(price.usd.toFixed(4));
};
const RATES = [...UPSCALE_FALLBACK_RATES];

test('each model gets the size under the name it knows', () => {
  assert.deepEqual(upscaleInput(UPSCALERS.crystal, { scale: 4 }), { scale_factor: 4 });
  assert.deepEqual(upscaleInput(UPSCALERS.clarity, { scale: 1.5 }), { scale_factor: 1.5 });
  assert.deepEqual(upscaleInput(UPSCALERS.crystalVideo, { scale: 0.5, resolution: '1080p' }), { scale_factor: 1 });
  assert.deepEqual(upscaleInput(UPSCALERS.topaz, { scale: 3 }), { upscale_factor: '4x' });
  assert.deepEqual(upscaleInput(UPSCALERS.topaz, { scale: 1 }), { upscale_factor: 'None' });
  assert.deepEqual(upscaleInput(UPSCALERS.topazVideo, { scale: 2, resolution: '2560x1440', fps: 23.976 }), { target_resolution: '4k', target_fps: 24 });
  assert.deepEqual(upscaleInput(UPSCALERS.topazVideo, { scale: 2, resolution: '1080p' }), { target_resolution: '1080p' });
  assert.deepEqual(upscaleInput(UPSCALERS.topazVideo, { resolution: 'whatever' }), {});
  assert.deepEqual(upscaleInput(UPSCALERS.realEsrgan), { scale: 4, face_enhance: true }); // the editor's "4x"
});

test('the price follows the output', () => {
  assert.equal(usd(UPSCALERS.crystal, 2048, 2048), 0.05);
  assert.equal(usd(UPSCALERS.crystal, 3840, 2160), 0.1);
  assert.equal(usd(UPSCALERS.crystal, 20000, 10000), 3.2);
  assert.equal(usd(UPSCALERS.topaz, 6000, 4000), 0.05);
  assert.equal(usd(UPSCALERS.topaz, 6000, 4001), 0.1);
  assert.equal(usd(UPSCALERS.topaz, 30000, 20000), null); // not in the table
  assert.equal(usd(UPSCALERS.crystalVideo, 1920, 1080, 30, 5), 1.0368);
  assert.equal(usd(UPSCALERS.crystalVideo, 1920, 1080, 60, 5), 2.0736);
  assert.equal(usd(UPSCALERS.topazVideo, 1920, 1080, 24, 5), 0.093);
  assert.equal(usd(UPSCALERS.topazVideo, 2160, 3840, 60, 10), 1.494);
  assert.equal(usd(UPSCALERS.topazVideo, 1920, 1080, 45, 5), 0.14);
  assert.equal(usd('pollinations/rife-video-interpolation', 1920, 1080, 30, 5), null);
});

test('the output is what the model makes, not the size asked for', () => {
  const source = { width: 1280, height: 720 };
  assert.equal(topazFactor(5), 6);
  assert.deepEqual(upscaledOutput(UPSCALERS.topaz, source, { width: 3840, height: 2160, scale: 3 }), { width: 5120, height: 2880 });
  assert.deepEqual(upscaledOutput(UPSCALERS.topazVideo, source, { width: 2560, height: 1440, scale: 2 }), { width: 3840, height: 2160 });
  assert.deepEqual(upscaledOutput(UPSCALERS.crystal, source, { width: 640, height: 360, scale: 0.5 }), source);
});

test('a plan is priced by its output, except where the user typed a rate', () => {
  const settings = sanitizeSettings({ output: { mode: 'scale', scale: 2 }, enhance: { videoModel: 'topaz-video' } });
  const input = { kind: 'video' as const, source: { width: 1280, height: 720 }, fps: 24, rangeSeconds: 5, partialRange: false };
  const plan = planPipeline(settings, input);
  const price = stepPrice(plan.steps[0], RATES);
  assert.equal(price?.usd, 0.373);
  assert.match(price?.title || '', /^Price updated on /);
  assert.ok(plan.warnings.some((text) => text.includes('billed, as 4K (3840×2160)')));
  assert.equal(plan.outputFps, 24);
  assert.equal(planPipeline(settings, { ...input, fpsEstimated: true }).outputFps, 30); // the model's own default is what it gets
  const typed = RATES.map((rate) => (rate.id === 'replicate-video-upscale-topaz' ? { ...rate, unitCost: 1, priceDate: 'user' } : rate));
  assert.equal(stepPrice(plan.steps[0], typed)?.usd, 5);
});

test('a price is never lower than what will be charged (#74 review)', () => {
  // The clip's frame rate is unknown: the highest price, and it says so.
  const video = { kind: 'video' as const, source: { width: 1920, height: 1080 }, fps: 24, rangeSeconds: 10, partialRange: false };
  const crystal = sanitizeSettings({ output: { mode: 'scale', scale: 2 }, enhance: { videoModel: 'crystal-video' } });
  const guessed = planPipeline(crystal, { ...video, fpsEstimated: true });
  assert.equal(stepPrice(guessed.steps[0], RATES)?.usd, stepPrice(planPipeline(crystal, { ...video, fps: 120 }).steps[0], RATES)?.usd);
  assert.ok(guessed.warnings.some((text) => text.includes('not known yet')));
  assert.equal(guessed.outputFps, 24);
  // Topaz Image returns more than its table has: no price, and it is not sent.
  const topaz = sanitizeSettings({ output: { mode: 'scale', scale: 4 }, enhance: { imageModel: 'topaz' } });
  const image = { kind: 'image' as const, fps: 0, rangeSeconds: 0, partialRange: false };
  const huge = planPipeline(topaz, { ...image, source: { width: 6000, height: 6000 } });
  assert.equal(stepPrice(huge.steps[0], RATES), null);
  assert.ok(huge.errors.some((text) => text.includes('24000×24000')));
  const rounded = planPipeline(sanitizeSettings({ output: { mode: 'scale', scale: 3 }, enhance: { imageModel: 'topaz' } }), { ...image, source: { width: 1000, height: 1000 } });
  assert.deepEqual(rounded.errors, []);
  assert.ok(rounded.warnings.some((text) => text.includes('4000×4000')));
  // A node graph can ask for any number.
  assert.equal(upscaleInput(UPSCALERS.crystal, { scale: 1000 }).scale_factor, 8);
});

test('Replicate\'s ranges and tables are read again on start', () => {
  const range = (low: number | null, high: number | null, price: string, title: string) => ({ criteria: [{ type: 'range', value: [low, high] }], prices: [{ price, title }] });
  const page = (config: unknown) => `"billingConfig": ${JSON.stringify(config)}`;
  const video = (last: number) => page({ current_tiers: [range(60, null, '$0.33', 'per output video megapixel per second'), range(null, 30, '$0.11', 'per output video megapixel per second'), range(30, last, '$0.22', 'per output video megapixel per second')] });
  const read = (pages: Record<string, string>) => readPrices(pages, '2027-01-02').prices;
  assert.deepEqual(read({ 'replicate:philz1337x/crystal-video-upscaler': video(60) }).get('replicate:crystal-video-upscaler')?.values, [0.11, 0.22, 0.33]);
  assert.equal(read({ 'replicate:philz1337x/crystal-video-upscaler': video(50) }).size, 0); // other limits: the last known prices stay
  const row = (...cells: string[]) => `<tr>\n${cells.map((cell) => `<td>${cell}</td>`).join('\n')}\n</tr>`;
  const table = [['720p/30', '0.028'], ['720p/60', '0.054'], ['1080p/30', '0.094'], ['1080p/60', '0.188'], ['4K/30', '0.374'], ['4K/60', '0.748']];
  const prices = read({
    'replicate:topazlabs/video-upscale': page({ current_description: `<table>${table.map(([size, price]) => row(`720p → ${size}fps`, `$${price} per 5 seconds`)).join('')}</table>` }),
    'replicate:topazlabs/image-upscale': page({ current_description: `<table>${[[12, 1, 0.06], [24, 1, 0.06], [36, 2, 0.12], [48, 2, 0.12], [60, 3, 0.18], [96, 4, 0.24], [132, 5, 0.3], [168, 6, 0.36], [336, 11, 0.66], [512, 17, 1.02]].map(([size, units, price]) => row(String(size), String(units), `$${price}`)).join('')}</table>` }),
  });
  assert.deepEqual(prices.get('replicate:topaz-video-upscale')?.values, [0.028, 0.054, 0.094, 0.188, 0.374, 0.748]);
  assert.deepEqual(prices.get('replicate:topaz-image-upscale')?.values, [0.06, 0.06, 0.12, 0.12, 0.18, 0.24, 0.3, 0.36, 0.66, 1.02]);
  setLivePrices(prices);
  assert.equal(usd(UPSCALERS.topazVideo, 1920, 1080, 30, 5), 0.094);
});

test('no size, length or frame rate means no price, never $0 (#74 review)', () => {
  const output = { width: 1920, height: 1080, fps: 30, seconds: 5 };
  for (const wrong of [{ width: -1920, height: -1080 }, { width: Infinity }, { height: 0 }, { seconds: 0 }, { seconds: NaN }, { seconds: -1 }, { fps: 0 }, { fps: NaN }]) {
    for (const model of [UPSCALERS.crystalVideo, UPSCALERS.topazVideo]) assert.equal(upscalePrice(model, { ...output, ...wrong }), null, `${model} ${JSON.stringify(wrong)}`);
  }
  assert.ok(upscalePrice(UPSCALERS.crystal, { ...output, fps: 0, seconds: 0 }), 'an image has neither');
  for (const fps of [-5, Infinity, NaN]) assert.ok(!('target_fps' in upscaleInput(UPSCALERS.topazVideo, { fps })), String(fps));
});

test('a size that could not be read has no price, and each model has its largest factor (#74 review)', () => {
  const settings = sanitizeSettings({ enhance: { enabled: true, imageModel: 'crystal', videoModel: 'topaz-video' } } as never);
  for (const kind of ['image', 'video'] as const) {
    const plan = planPipeline(settings, { kind, source: { width: 0, height: 0 }, fps: 30, rangeSeconds: 5, partialRange: false });
    const step = plan.steps.find((entry) => entry.id === 'enhance');
    assert.ok(step && stepPrice(step, UPSCALE_FALLBACK_RATES as never) === null, kind);
    assert.ok(plan.warnings.some((text) => /could not be read/.test(text)) && !plan.warnings.some((text) => /NaN|Infinity/.test(text)), kind);
  }
  assert.equal(upscalePrice(UPSCALERS.crystal, { width: 1e200, height: 1e200, fps: 0, seconds: 0 }), null);
  assert.deepEqual(upscaleInput(UPSCALERS.crystalVideo, { scale: 50 }), { scale_factor: 4 });
  assert.deepEqual(upscaleInput(UPSCALERS.clarity, { scale: 50 }), { scale_factor: 4 });
  assert.deepEqual(upscaleInput(UPSCALERS.crystal, { scale: 50 }), { scale_factor: 8 });
});

test('a frame rate that makes no sense counts as not known (#74 review)', () => {
  const settings = sanitizeSettings({ enhance: { enabled: true, videoModel: 'crystal-video' } } as never);
  const plan = (fps: number, fpsEstimated = false) => planPipeline(settings, { kind: 'video', source: { width: 1280, height: 720 }, fps, fpsEstimated, rangeSeconds: 5, partialRange: false });
  const price = (p: ReturnType<typeof plan>) => stepPrice(p.steps.find((step) => step.id === 'enhance')!, UPSCALE_FALLBACK_RATES as never)?.usd;
  const highest = price(plan(24, true));
  assert.ok(highest && highest > (price(plan(24)) ?? 0));
  for (const fps of [0, -5, NaN]) assert.equal(price(plan(fps)), highest, String(fps));
  assert.deepEqual(upscaleInput(UPSCALERS.realEsrgan, { scale: 50 }), { scale: 4, face_enhance: true });
});

test('Ruby is billed by the second, and twice as much above 4 megapixels (#284)', () => {
  assert.equal(usd(UPSCALERS.ruby, 1920, 1080, 24, 5), 1);
  assert.equal(usd(UPSCALERS.ruby, 3840, 2160, 24, 5), 2);
  const plan = (enhance: boolean) => planPipeline(
    sanitizeSettings({ output: { mode: 'preset', preset: '4k' }, enhance: { enabled: enhance, videoModel: 'topaz-video' }, hdr: { enabled: true, engine: 'runway-ruby' } }),
    { kind: 'video', source: { width: 1920, height: 1080 }, fps: 24, rangeSeconds: 10, partialRange: false },
  ).steps.find((step) => step.id === 'hdr')!;
  assert.equal(stepPrice(plan(false), RATES)?.usd, 2);
  assert.equal(stepPrice(plan(true), RATES)?.usd, 4, 'it gets the enlarged video');
  const page = '| `ruby` | 25 credits per second; 50 credits per second when the source is larger than 4 megapixels (roughly 4K) |';
  setLivePrices(readPrices({ runway: page }, '2027-01-01').prices);
  assert.equal(stepPrice(plan(false), RATES)?.usd, 2.5);
  assert.equal(stepPrice(plan(true), RATES)?.usd, 5);
});
