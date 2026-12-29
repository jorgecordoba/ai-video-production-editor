import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Path2D, createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
Object.assign(globalThis, { Path2D });

const { SPLASH_VARIANTS, renderSplashFrame, splashDuration } = await import('./renderSplashFrame.ts');
const { END_AFTER, LOGO_AT, OPEN_AFTER } = await import('./splashTimeline.ts');
const { encodeWav, measureLoudness, synthStartSound, START_SOUND } = await import('./startSound.ts');
const { logoSvg, markSvg, monoLogoSvg, tinyMarkSvg } = await import('../brand/appLogo.ts');
const { APP_NAME, LOGO_PALETTES } = await import('../brand/brandTokens.ts');
type Options = Parameters<typeof renderSplashFrame>[2];

const VARIANTS = SPLASH_VARIANTS.map(({ id }) => id);
const draw = (t: number, options: Pick<Options, 'variant'> & Partial<Options>) => {
  const { width = 320, height = 180 } = options;
  const ctx = createCanvas(width, height).getContext('2d');
  const isOver = renderSplashFrame(ctx as unknown as CanvasRenderingContext2D, t, { width, height, ...options });
  return { isOver, pixels: ctx.getImageData(0, 0, width, height).data };
};
/** The largest difference of a channel between two pictures. */
const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((most, value, index) => Math.max(most, Math.abs(value - b[index])), 0);
/** Mean light of a picture, from 0 to 1. */
const light = (pixels: Uint8ClampedArray) => {
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  return sum / (pixels.length / 4) / 255;
};

test('the same moment gives the same picture', () => {
  for (const variant of VARIANTS) assert.equal(difference(draw(1.2, { variant }).pixels, draw(1.2, { variant }).pixels), 0, variant);
});

test('all four become the same logo, without a jump', () => {
  for (const background of ['dark', 'light'] as const) {
    const finished = draw(LOGO_AT.rec + 0.1, { variant: 'rec', background }).pixels;
    for (const variant of VARIANTS) {
      assert.ok(difference(draw(LOGO_AT[variant] + 0.1, { variant, background }).pixels, finished) <= 1, `${variant} ${background}`);
      assert.ok(difference(draw(LOGO_AT[variant] - 0.001, { variant, background }).pixels, finished) <= 8, `${variant} ${background}, right before`);
      assert.ok(difference(draw(LOGO_AT[variant] - 1.2, { variant, background }).pixels, finished) > 60, `${variant} ${background} starts as something else`);
    }
  }
});

test('it opens on the application and ends', () => {
  for (const variant of VARIANTS) {
    const end = splashDuration(variant);
    assert.ok(end >= 2.5 && end <= 3.5, `${variant} takes ${end} s`);
    const alpha = (t: number) => draw(t, { variant }).pixels[3];
    assert.equal(alpha(LOGO_AT[variant] + OPEN_AFTER - 0.01), 255);
    assert.ok(alpha(LOGO_AT[variant] + (OPEN_AFTER + END_AFTER) / 2) < 200);
    const over = draw(end, { variant });
    assert.equal(over.isOver, true);
    assert.ok(over.pixels.every((value) => value === 0));
    assert.equal(draw(end - 0.01, { variant }).isOver, false);
  }
});

test('with reduced motion the finished logo comes and goes in its place', () => {
  assert.ok(splashDuration('cut', true) <= 0.6);
  assert.ok(difference(draw(0.3, { variant: 'rec', reducedMotion: true }).pixels, draw(0.3, { variant: 'gels', reducedMotion: true }).pixels) === 0);
  assert.equal(draw(0.6, { variant: 'rec', reducedMotion: true }).isOver, true);
});

test('nothing flashes: the light of the picture changes slowly', () => {
  for (const background of ['dark', 'light'] as const) for (const variant of VARIANTS) {
    let before = light(draw(0, { variant, background, width: 160, height: 90 }).pixels);
    for (let t = 1 / 30; t < LOGO_AT[variant] + OPEN_AFTER; t += 1 / 30) {
      const now = light(draw(t, { variant, background, width: 160, height: 90 }).pixels);
      assert.ok(Math.abs(now - before) < 0.05, `${variant} ${background} at ${t.toFixed(2)}: ${before.toFixed(3)} to ${now.toFixed(3)}`);
      before = now;
    }
  }
});

test('any shape of window works, also none', () => {
  for (const [width, height] of [[200, 600], [900, 120], [1, 1], [0, 0]]) for (const variant of VARIANTS) {
    for (const t of [0, 0.9, LOGO_AT[variant] + 0.7]) assert.doesNotThrow(() => renderSplashFrame(createCanvas(Math.max(1, width), Math.max(1, height)).getContext('2d') as unknown as CanvasRenderingContext2D, t, { width, height, variant }));
  }
});

test('in a tiny window the corners open to its edges, not inside out', () => {
  const drawn: string[] = [];
  const Real = globalThis.Path2D;
  Object.assign(globalThis, { Path2D: class { constructor(d = '') { drawn.push(d); return new Real(d); } } });
  try {
    for (const side of [20, 0]) renderSplashFrame(createCanvas(20, 20).getContext('2d') as unknown as CanvasRenderingContext2D, LOGO_AT.rec + 0.9, { width: side, height: side, variant: 'rec' });
  } finally {
    Object.assign(globalThis, { Path2D: Real });
  }
  assert.ok(drawn.every((d) => !/NaN|Infinity/.test(d)));
});

test('the sound of each one: loudness, peak, silent edges, over before the picture', () => {
  for (const variant of VARIANTS) for (const rate of [44100, 48000]) {
    const sound = synthStartSound(variant, rate);
    assert.ok(sound.every(Number.isFinite), `${variant} at ${rate} has a hole`);
    assert.deepEqual(sound.subarray(0, 2000), synthStartSound(variant, rate).subarray(0, 2000));
    assert.ok(sound.length / 2 / rate < splashDuration(variant));
    const { lufs, peakDb } = measureLoudness(sound, rate);
    assert.ok(Math.abs(lufs - START_SOUND.targetLufs) < 0.5, `${variant} ${lufs} LUFS`);
    assert.ok(peakDb <= -3, `${variant} ${peakDb} dB`);
    for (const sample of [sound[0], sound[1], sound[sound.length - 2], sound[sound.length - 1]]) assert.ok(Math.abs(sample) < 1e-4);
  }
  const wav = encodeWav(synthStartSound('rec', 48000), 48000, 16);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF');
});

test('the files of the logo are the ones of the code, only shapes', () => {
  const root = new URL('../../', import.meta.url);
  const files: Record<string, string> = {
    'docs/assets/logo/logo-dark.svg': logoSvg(LOGO_PALETTES.dark),
    'docs/assets/logo/logo-light.svg': logoSvg(LOGO_PALETTES.light),
    'docs/assets/logo/logo-mono.svg': monoLogoSvg('#1F2937'),
    'docs/assets/logo/mark.svg': markSvg(),
    'public/favicon.svg': tinyMarkSvg(),
  };
  for (const [file, svg] of Object.entries(files)) {
    assert.equal(readFileSync(new URL(file, root), 'utf8'), svg, `${file}: run node scripts/brand/build-icons.mjs`);
    assert.doesNotMatch(svg, /<image|<text|base64|NaN|undefined/);
    assert.ok(svg.includes(`aria-label="${APP_NAME}"`));
  }
  for (const gone of ['src/brand/logoLockup.svg', 'src/brand/logoMark.svg']) assert.ok(!existsSync(new URL(gone, root)), gone);
});
