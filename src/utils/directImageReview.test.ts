import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cleanReviewText, directImageBatchSummary, directImageRequest, editSentInputs } from './directImageReview.ts';
import type { ImagePrice } from './imagePrices.ts';

const price = (usd: number): ImagePrice => ({ usd, label: `$${usd.toFixed(2)}`, source: 'fal', updatedAt: '2026-12-26' });
const many = Array.from({ length: 20 }, (_, index) => `u${index}`);

test('editSentInputs follows each edit model\'s limit (#38)', () => {
  assert.deepEqual(editSentInputs('qwen-multiangle', many), ['u0']);
  assert.equal(editSentInputs('wan-2.7-pro-fal', many).length, 4);
  assert.equal(editSentInputs('seedream-v55-edit-fal', many).length, 10);
  assert.equal(editSentInputs('seedream', many).length, 20);
  assert.equal(editSentInputs('qwen-image-21-local', many, 3).length, 3);
});

const request = (model = 'seedream-v55-edit-fal') => directImageRequest({
  subject: 'Character · Marta · Raincoat', requestedModel: model, model, modelLabel: 'Model', aspectRatio: '16:9', imageSize: '2K',
  images: [{ url: 'base', label: 'Marta', purpose: 'Identity', kind: 'reference' }, { url: 'coat', label: 'Coat', purpose: 'Clothing', kind: 'reference' }],
  sentFor: (excluded) => ['base', 'coat'].filter((url) => !excluded.includes(url)),
  textFor: (excluded) => (excluded.includes('coat') ? 'no coat' : 'with coat'),
  priceFor: (count) => price(0.05 * count),
  ownText: 'The outfit\'s own prompt',
});

test('one image: text, sent images and price follow the ticks', () => {
  const built = request();
  assert.equal(built.variant, 'image');
  assert.equal(built.prompt, 'with coat');
  assert.equal(built.promptFor!(['coat']), 'no coat');
  assert.deepEqual(built.sentFor!(['coat']), ['base']);
  assert.equal(built.costPerTake, '$0.10');
  assert.equal(built.costFor!(['coat']), '$0.05');
  assert.match(built.costTitle || '', /Price updated on/);
  assert.match(built.editNote || '', /The outfit's own prompt is not changed/);
});

test('one image: a Qwen angle sends no size, Gemini adds a label', () => {
  assert.match(request('qwen-multiangle').output || '', /no size is sent/);
  assert.ok(request('nano-3').notes.some((note) => /fixed label/.test(note)));
  assert.equal(request().notes.length, 0);
});

test('several images: count, total, one unknown price means no total', () => {
  const batch = (prices: Array<ImagePrice | null>) => directImageBatchSummary({ what: 'angle', modelLabel: 'M', note: 'n', lines: prices.map((entry, index) => ({ label: `A${index}`, price: entry, text: `t${index}` })) });
  const same = batch([price(0.1), price(0.1)]);
  assert.equal(same.headline, '2 angles will be generated with M, one paid image each.');
  assert.equal(same.cost, 'Cost per image: $0.10; $0.20 in all.');
  assert.deepEqual(same.lines, ['[$0.10] A0', '[$0.10] A1']);
  const mixed = batch([price(0.1), price(0.2)]);
  assert.match(mixed.cost, /^\$0\.30 in all\./);
  assert.deepEqual(mixed.lines, ['[$0.10] A0', '[$0.20] A1']);
  assert.match(batch([price(0.1), null]).cost, /no price/);
  assert.deepEqual(same.texts, ['t0', 't1']);
  assert.equal(same.focusCancel, true);
  const free: ImagePrice = { usd: 0, label: 'free (runs on your computer)', source: null };
  assert.match(batch([free, free]).headline, /free on your computer/);
});

test('names from the project or the AI are one short line without direction characters', () => {
  assert.equal(cleanReviewText('Rain\u202Ecoat\n\t$0.00'), 'Raincoat $0.00');
  assert.equal(cleanReviewText('x'.repeat(200)).length, 80);
  assert.equal(cleanReviewText(undefined), '');
});

test('Midjourney gets one job per approved image: no --repeat, no {permutations} (#38)', () => {
  const { buildPrompt } = createRequire(import.meta.url)('../../electron/midjourney-agent.js');
  const sent = buildPrompt({ prompt: 'A tall {young, old} woman --repeat 10 \u2014repeat 4. Neutral studio', aspectRatio: '16:9', defaultParams: '--v 8.2 --repeat 5 --r 4 --style raw --seed {1,2}', extraParams: '--chaos {5, 10}' });
  assert.ok(!/(--|\u2014)r(epeat)?\b/.test(sent), sent);
  assert.ok(!/[{}]/.test(sent), sent);
  assert.match(sent, /--ar 16:9/);
  for (const text of ['a coat (--repeat 10)', 'a coat--repeat 10', 'a coat \u2014-repeat 10', 'a coat \u2015repeat 10', 'a coat --\u200Brepeat 5', 'a coat --\u200Erepeat 5', 'a coat --\uFE0Frepeat 5', 'a coat \u2212\u2212repeat 5']) {
    assert.doesNotMatch(buildPrompt({ prompt: text }), /repeat|\d0\b/, text);
  }
  // A long run without a number stays fast (one pass, no backtracking).
  const start = performance.now();
  buildPrompt({ prompt: `${'\u2014r '.repeat(40000)}x` });
  assert.ok(performance.now() - start < 1500, 'slow');
  // Removing one never leaves another behind.
  for (const text of ['\u2014r\u2014r 4 4', '\u2014repeat\u2014r 4 4', '\u2014r \u2014r 4 \u2014r 4 4']) {
    for (const request of [{ prompt: `a cat ${text}` }, { prompt: 'a cat', defaultParams: `--v 8.2 ${text}` }]) {
      assert.doesNotMatch(buildPrompt(request), /[-\u2010-\u2015]r(epeat)?\b/, text);
    }
  }
  assert.doesNotMatch(buildPrompt({ prompt: 'a \uFF5Bred, blue\uFF5D coat' }), /[\uFF5B\uFF5D]/);
  // Saved parameters: nothing past what the window shows, and never over the image's own.
  assert.doesNotMatch(buildPrompt({ prompt: 'a coat', defaultParams: `--no ${'x '.repeat(600)}--turbo` }), /turbo/);
  assert.doesNotMatch(buildPrompt({ prompt: 'a coat', aspectRatio: '3:4', defaultParams: '--AR 1:1' }), /1:1/);
  assert.doesNotMatch(buildPrompt({ prompt: 'a coat', styleRefUrls: ['https://a/ok.png'], defaultParams: '--v 8.2 \u2014sref https://b/other.png' }), /--sref https:\/\/b/);
  // The user's own dashes stay as approved.
  for (const text of ['a man \u2014old, tired\u2014 walks in the rain', 'a knight \u2014tall and strong\u2014 walks in the rain, blue light', 'a girl \u2014no hat\u2014 in a field, sunset']) {
    assert.ok(buildPrompt({ prompt: text }).startsWith(text), text);
  }
  assert.match(sent, /--style raw/);
});

// The buttons themselves: every handler a click reaches asks before it renders, runs once, and stops when cancelled.
test('character and reference tools ask before a paid image (#38)', () => {
  const source = readFileSync(new URL('../workspaces/ProjectHubWorkspace.tsx', import.meta.url), 'utf8');
  const body = (name: string) => {
    const start = source.indexOf(`    const ${name} = async (`);
    assert.ok(start > 0, `${name} not found`);
    return source.slice(start, source.indexOf('\n    };', start));
  };
  const render = /plan\.render\(|generateOutfitImage\(|renderWithEditModel\(|renderPlannedOutfits\(character, outfits, sameProject, approved\)|generateAndStoreReferenceAngles\(|generateAnglesForCharacter\(|editAngleImages\(|editImageWithFal\w+\(|editImageWithQwenMultiAngle\(|generateImageWithFal\w+\(|generateAgeVariant\(referenceId, variant\.id, plan\)/;
  for (const name of [
    'generateAgeVariant', 'generateAllAgeVariants', 'handleGenerateReferenceAngles', 'handleGenerateAllReferenceAngles',
    'handleGenerateOutfitGarmentPiece', 'handleGenerateCharacterSwimsuitBase', 'handleGenerateCharacterOutfits', 'handleRegenerateOutfitImage',
    'handleGenerateCharacterSheet', 'handleGenerateCharacterAngles', 'handleGenerateOutfitAngles', 'handleGenerateSceneWallOutfits',
    'handleGenerateAllCharacterAngles', 'handleRegenerateShotAngle', 'handleCreatureStep', 'handleGenerateMarketingAsset',
  ]) {
    const text = body(name);
    const asks = text.search(/await (reviewDirectImage|reviewAngles|confirmPlannedOutfits|askFilmingBatchReview)\(/);
    const renders = text.search(render);
    assert.ok(asks > 0, `${name} generates without asking`);
    assert.ok(renders > asks, `${name} renders before asking`);
    assert.match(text.slice(asks, renders), /if \(!approved[^)]*\)*\s*(\{[^}]*(\{[^}]*\}[^}]*)*return|return)/, `${name} ignores a cancel`);
    assert.match(text, /await runPaidImages\(/, `${name} can run twice at once`);
  }
});

test('Marketing, sheet and creature images are stored with an address that survives a restart (#38)', () => {
  const source = readFileSync(new URL('../workspaces/ProjectHubWorkspace.tsx', import.meta.url), 'utf8');
  for (const [name, count] of [['planMarketingImage', 1], ['renderCharacterSheet', 1], ['handleGenerateCharacterSheet', 1], ['planCreatureStep', 2]] as const) {
    const start = source.indexOf(`    const ${name} = `);
    assert.ok(start > 0, name);
    const body = source.slice(start, source.indexOf('\n    };\n', start));
    assert.equal(body.split('convertBlobUrlToDataUrl(').length - 1, count, name);
    assert.doesNotMatch(body, /stabilizeReferenceImageUrl/, name); // only converts products
  }
});
