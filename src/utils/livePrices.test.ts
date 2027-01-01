import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { parseSavedPrices, PRICE_RULES, readPrices } from './livePrices.ts';
import { BUILT_IN_PRICES, BUILT_IN_PRICES_DATE, BUILT_IN_RATE_PRICES } from './providerPrices.ts';

const { PRICE_PAGES } = createRequire(import.meta.url)('../../server/services/price-pages.js') as { PRICE_PAGES: Record<string, string> };
const DAY = '2027-02-03';
const read = (pages: Record<string, string>) => readPrices(pages, DAY);
const values = (pages: Record<string, string>, key: string) => read(pages).prices.get(key)?.values;

test('every price has a downloaded page, every page is used and no price is read twice', () => {
  const used = new Set(PRICE_RULES.map((rule) => rule.page));
  assert.deepEqual([...used].sort(), Object.keys(PRICE_PAGES).sort());
  const keys = PRICE_RULES.map((rule) => rule.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('every price written in the app for a cost rate is read again on start', () => {
  const keys = new Set(PRICE_RULES.map((rule) => rule.key));
  for (const id of Object.keys(BUILT_IN_RATE_PRICES)) assert.ok(keys.has(`rate:${id}`), id);
  for (const rule of PRICE_RULES.filter((entry) => !/^(rate|runway):/.test(entry.key))) assert.ok(rule.key in BUILT_IN_PRICES, rule.key);
});

test('Google: only the asked model\'s section is read', () => {
  const google = `## Other {#other-model}\n| $9 per 1K image, $9 per 2K image and $9 per 4K image |
## Nano Banana 2 {#gemini-3.1-flash-image}\n| Output | **$0.07** per 1K image<br>$0.11 per 2K image<br>$0.16 per 4K image |
## Next {#next}\n$1 per 1K image`;
  assert.deepEqual(values({ google }, 'google:gemini-3.1-flash-image'), [0.07, 0.11, 0.16]);
});

test('fal: Markdown marks do not matter', () => {
  const page = 'you will be charged **$0.09** (audio off) or **$0.13** (audio on), with voice control **$0.154**.';
  const pages = { 'fal:fal-ai/kling-video/v3/standard/image-to-video': page };
  assert.deepEqual(values(pages, 'rate:fal-catalog-kling-v3-std-fal-image-to-video'), [0.13]);
  assert.deepEqual(values(pages, 'rate:burst-kling-v3-std-silent'), [0.09]);
});

test('Replicate: the tier of the asked size, and prices per thousand images', () => {
  const tier = (price: string, title: string, value?: string) => ({ criteria: value ? [{ title: 'resolution', value }] : [], prices: [{ price, title }] });
  const config = (...tiers: unknown[]) => `"billingConfig": ${JSON.stringify({ current_tiers: tiers })}, "other": 1`;
  assert.deepEqual(values({ 'replicate:google/nano-banana-pro': config(tier('$0.31', 'per output image', '4K'), tier('$0.14', 'per output image', '1K'), tier('$0.15', 'per output image', '2K')) }, 'replicate:nano-banana-pro'), [0.14, 0.15, 0.31]);
  assert.deepEqual(values({ 'replicate:black-forest-labs/flux-schnell': config(tier('$4.00', 'per thousand output images')) }, 'rate:replicate-flux-schnell'), [0.004]);
});

test('Runway: a temporary discount is not taken for the list price', () => {
  const row = (text: string) => ({ runway: `| \`gen4_image\` | ${text} |` });
  assert.deepEqual(values(row('6 credits per 720p image, 9 credits per 1080p image'), 'runway:gen4_image'), [6, 9]);
  assert.equal(values(row('6 credits per 720p image, 9 credits per 1080p image (50% off)'), 'runway:gen4_image'), undefined);
});

test('a missing or implausible price is reported and never used', () => {
  const page = (text: string) => ({ 'fal:fal-ai/nano-banana-2': text });
  assert.deepEqual(values(page('$0.09 at 1K, $0.13 at 2K, $0.17 at 4K'), 'fal:nano-banana-2'), [0.09, 0.13, 0.17]);
  for (const text of ['', 'free', '$0.09 at 1K, $0.13 at 2K', '$0 at 1K, $0.13 at 2K, $0.17 at 4K', '$9 at 1K, $0.13 at 2K, $0.17 at 4K', '$0.001 at 1K, $0.13 at 2K, $0.17 at 4K']) {
    const result = read(page(text));
    assert.equal(result.prices.size, 0, text);
    assert.deepEqual(result.missing, ['fal:nano-banana-2']);
  }
  assert.deepEqual(read({}).missing, []); // a page that was not downloaded is reported by the downloader
});

test('hostile pages are read in time and give no price', () => {
  const started = Date.now();
  const noise = ['$0.1 ', '<a', '{"', '| ', '9', '9,', '\n|', '\n| `gen4.5` | 9'].map((part) => part.repeat(Math.floor(500_000 / part.length)));
  noise.push(...['9', '9,', '<a', '9 '].flatMap((part) => ['## x {#gemini-omni-1.2-flash}\n', '| `gen4.5` | ', '|`dola-seedream-5-5-261028`|', '"billingConfig": {"'].map((start) => start + part.repeat(250_000))));
  for (const text of noise) {
    const pages = Object.fromEntries(['google', 'byteplus', 'runway', 'xai', 'fal:krea/v3/edit', 'replicate:google/veo-3.1'].map((id) => [id, text]));
    assert.equal(read(pages).prices.size, 0);
  }
  assert.ok(Date.now() - started < 8_000, `${Date.now() - started} ms`);
});

test('saved prices: damaged, unknown, implausible or older than the app\'s are dropped', () => {
  const good = { values: [0.09, 0.13, 0.17], date: DAY };
  const saved = (entry: unknown, key = 'fal:nano-banana-2') => parseSavedPrices(JSON.stringify({ [key]: entry }));
  assert.deepEqual(saved(good).get('fal:nano-banana-2'), good);
  assert.equal(saved(good, 'fal:unknown').size, 0);
  assert.equal(saved({ ...good, values: [90, 0.13, 0.17] }).size, 0);
  assert.equal(saved({ ...good, values: [0.09] }).size, 0);
  assert.equal(saved({ ...good, values: ['0.09', 0.13, 0.17] }).size, 0);
  assert.equal(saved({ ...good, date: 'today' }).size, 0);
  assert.equal(saved({ ...good, date: '2026-01-01' }).size, 0);
  assert.equal(saved({ ...good, date: BUILT_IN_PRICES_DATE }).size, 1);
  assert.equal(saved(null).size, 0);
  for (const json of [null, '', '{', '[]', '3', 'null']) assert.equal(parseSavedPrices(json).size, 0);
});

test('a page with an unexpected shape loses only its own price', () => {
  const good = { 'fal:fal-ai/nano-banana-2': '$0.09 at 1K, $0.13 at 2K, $0.17 at 4K' };
  for (const tiers of ['[null]', '[{"criteria":"x","prices":[{"price":"$0.04","title":"per output image"}]}]', '[{"prices":[null]}]', '[{"prices":5}]', '5', '{}']) {
    const result = read({ ...good, 'replicate:bytedance/seedream-4.5': `"billingConfig": {"current_tiers": ${tiers}}` });
    assert.deepEqual(result.prices.get('fal:nano-banana-2')?.values, [0.09, 0.13, 0.17], tiers);
  }
});

test('a price range, a tier that depends on something else and a merged size row are not read', () => {
  const replicate = (tier: unknown) => ({ 'replicate:bytedance/seedream-4.5': `"billingConfig": ${JSON.stringify({ current_tiers: [tier] })}` });
  const prices = (price: string) => [{ price, title: 'per output image' }];
  assert.deepEqual(values(replicate({ prices: prices('$0.05') }), 'replicate:seedream-4.5'), [0.05]);
  for (const text of ['$0.04 - $0.10', '$0.04 to $0.10', '$0.04+', '$1,000']) assert.equal(values(replicate({ prices: prices(text) }), 'replicate:seedream-4.5'), undefined, text);
  assert.equal(values(replicate({ criteria: [{ title: 'speed', value: 'slow' }], prices: prices('$0.05') }), 'replicate:seedream-4.5'), undefined);
  assert.equal(values({ runway: '| `seedance2_5` | 20 credits per second at 480p, 68 at 1080p |' }, 'runway:seedance2_5:1080p'), undefined);
});

test('Omni: a cheap token price and few tokens together are not accepted', () => {
  const page = (usd: string, tokens: string) => ({ google: `## Omni {#gemini-omni-1.2-flash}\n${usd} (video), 360p at ${tokens} tokens, 5,792 tokens per second of 720p, 1080p at 8,688 tokens; 4K at 17,376 tokens` });
  assert.equal(values(page('$12', '1,931'), 'google:gemini-omni-1.2-flash')?.[1], 1931);
  assert.equal(values(page('$5', '800'), 'google:gemini-omni-1.2-flash'), undefined);
});

test('a saved date must be a real day, not after today', () => {
  const at = (date: string) => parseSavedPrices(JSON.stringify({ 'fal:nano-banana-2': { values: [0.09, 0.13, 0.17], date } }), DAY).size;
  assert.deepEqual([DAY, '9999-99-99', '2027-00-00', '2027-02-30', '2027-02-04'].map(at), [1, 0, 0, 0, 0]);
});

test('the real wording of BytePlus, Omni, Runway with audio and a price per run', () => {
  const byteplus = '|`dola-seedream-5-5-261028` |<br>$0.009<br> |<br>921,600 ≤ P ≤ 1536² × 1.05² (2,601,123.84): $0.0210<br><div style="text-align: right">1536² × 1.05² (2,601,123.84) < P ≤ 2048² × 1.05² (4,624,220.16): $0.0360</div><br>2048² × 1.05² < P ≤ 2880² (8,294,400): $0.0790 |\n'
    + '|`dola-seedream-5-0-pro-260628` |<br>First image: Free<br>From the second image: $0.004<br> |<br>Single\\-image generation:<br>* <br>P ≤ 2.61 million (1.5K or lower): $0.0460<br>* <br>P \\> 2.61 million (higher than 1.5K): $0.0910<br> Layer decomposition:<br>P ≤ 2.61 million (1.5K or lower): $0.0225 |';
  assert.deepEqual(values({ byteplus }, 'byteplus:seedream-5.5'), [0.021, 0.036, 0.009]);
  assert.deepEqual(values({ byteplus }, 'byteplus:seedream-5.0-pro'), [0.046, 0.091, 0.004]);
  const google = '## Omni {#gemini-omni-1.2-flash}\n$9.00 (text) $13.00 (video)* at a rate of 5,792 tokens per second of 720p video ($0.023/s for 360p at 1,931 tokens/s; $0.104/s for 1080p with upsampling at 8,688\ntokens/s; and $0.209/s for 4K with upsampling at 17,376 tokens/s).';
  assert.deepEqual(values({ google }, 'google:gemini-omni-1.2-flash'), [13, 1931, 5792, 8688, 17376]);
  const runway = '| `kling3.0_pro` (no audio) | 13 credits per second |\n| `kling3.0_pro` (audio) | 18 credits per second |';
  assert.deepEqual(values({ runway }, 'runway:kling3.0_pro:1080p'), [13]);
  assert.deepEqual(values({ runway }, 'runway:kling3.0_pro:1080p:audio'), [18]);
  const known = BUILT_IN_PRICES['replicate:z-image'][0];
  assert.deepEqual(values({ 'replicate:prunaai/z-image': `"billingConfig": {}, "p50price": "$${known}"` }, 'replicate:z-image'), [known]);
});

test('Higgsfield: the sentences of its pages, each at the resolution and with the sound of the take', () => {
  const of = (page: string, text: string, ...ids: string[]) => { const { prices } = read({ [`higgsfield:${page}`]: text }); return ids.map((id) => prices.get(id)?.values[0]); };
  assert.deepEqual(of('kling-video/v3.0/std/text-to-video', 'audio off (sound=off): $0.0715; audio on (sound=on): $0.1072.', 'rate:higgsfield-kling-v3-std-fal', 'rate:higgsfield-kling-v3-std-fal-silent'), [0.1072, 0.0715]);
  assert.deepEqual(of('minimax/hailuo-2.3/standard/text-to-video', 'Video costs $0.0468 per second at 768p for 6 second clips and $0.057 per second at 768p for 10 second clips.', 'rate:higgsfield-hailuo-2.3-fal', 'rate:higgsfield-hailuo-2.3-fal-long'), [0.0468, 0.057]);
  assert.deepEqual(of('alibaba/happy-wan-prime/text-to-video', 'USD per second by resolution (480p / 720p / 1080p): input video $0.0408 / $0.084 / $0.168; output video $0.068 / $0.14 / $0.29. 4K costs $0.279', 'rate:higgsfield-happy-wan-prime-fal'), [0.29]);
  assert.deepEqual(of('kling-video/v4.5-preview/text-to-video', '480p draft: $0.049; 1080p: $0.198. Generating at 1080p directly costs $0.3', 'rate:higgsfield-kling-4.5-fal'), [0.198]);
  const { prices } = read({ 'higgsfield:higgsfield-ai/soul/v2/standard': 'Images cost $0.0033 each at 720p and $0.0058 each at 1080p.' });
  assert.deepEqual(prices.get('higgsfield:soul-2')?.values, [0.0033, 0.0058]);
});
