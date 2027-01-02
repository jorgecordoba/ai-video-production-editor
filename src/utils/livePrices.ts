/**
 * Reads the provider prices out of the pages the local server downloads when the app starts
 * (server/services/price-pages.js, #73). The pages are untrusted text: only numbers are taken from them,
 * each by a pattern for one price, and a number far from the last known one is ignored. A price
 * that is not found keeps its last value and its date.
 */
import { RUNWAY_AUDIO_CREDITS_PER_SECOND, RUNWAY_CREDITS_PER_SECOND } from '../services/runwayVideoPricing.ts';
import { RUNWAY_IMAGE_CREDITS } from '../services/runwayImageRequest.ts';
import { CRYSTAL_PIXELS, CRYSTAL_VIDEO_FPS, TOPAZ_MEGAPIXELS, TOPAZ_VIDEO_ROWS } from './upscalePrices.ts';
import { BUILT_IN_PRICES, BUILT_IN_PRICES_DATE, BUILT_IN_RATE_PRICES, type LivePrice, type PriceKey } from './providerPrices.ts';

/** Page ids: "fal:<endpoint>", "replicate:<owner>/<model>" or a provider with one page. */
export type PricePages = Record<string, string>;
type Rule = { key: string; page: string; read: (text: string) => Array<number | null> };

// Bounded and never the tail of a longer number, so a hostile page cannot make the search slow.
const NUMBER = '(?<![0-9.,])([0-9]{1,7}(?:\\.[0-9]{1,8})?)(?![0-9]|[.,][0-9])';
/** Longest section or table row that is read; the real ones are far shorter. */
const MAX_SECTION = 20_000;
/** `$` in a pattern stands for a dollar amount ("$ at 1K" finds "$0.08 at 1K"), except in "[^$". */
const amount = (text: string, pattern: string): number | null => {
  const match = new RegExp(pattern.replace(/(?<!\[\^)\$/g, `\\$${NUMBER}`), 'i').exec(text);
  return match ? Number(match[1]) : null;
};

/** Markdown and HTML marks out, one line. */
const plain = (text: string) => text.replace(/<\/?[a-z][^<>]{0,2000}>/gi, ' ').replace(/[*`]/g, '').replace(/\s+/g, ' ');

const image = (key: PriceKey, page: string, ...patterns: string[]): Rule => ({ key, page, read: (text) => patterns.map((pattern) => amount(text, pattern)) });
const rate = (ids: string[], page: string, pattern: string, scale = 1): Rule[] =>
  ids.map((id) => ({ key: `rate:${id}`, page, read: (text) => { const usd = amount(text, pattern); return [usd === null ? null : usd * scale]; } }));

// ---------------------------------------------------------------- Google
/** The Standard prices of one model: from its heading to the next one. */
const googleSection = (text: string, model: string) => {
  const start = text.indexOf(`{#${model}}`);
  if (start < 0) return '';
  const next = text.indexOf('{#', start + 2);
  return plain(text.slice(start, Math.min(next < 0 ? text.length : next, start + MAX_SECTION)));
};
const google = (model: string, key: PriceKey, ...patterns: string[]): Rule => ({
  key, page: 'google', read: (text) => { const section = googleSection(text, model); return patterns.map((pattern) => amount(section, pattern)); },
});
const omniTokens = (text: string): Array<number | null> => {
  const section = googleSection(text, 'gemini-omni-1.2-flash');
  const tokens = (pattern: RegExp) => { const match = pattern.exec(section); return match ? Number(match[1].replace(/,/g, '')) : null; };
  return [
    amount(section, '$ \\(video\\)'),
    tokens(/360p at ([\d,]{1,12}) tokens/i),
    tokens(/(?<![\d,])([\d,]{1,12}) tokens per second of 720p/i),
    tokens(/1080p[^;]{0,40}? at ([\d,]{1,12}) tokens/i),
    tokens(/4K[^;]{0,40}? at ([\d,]{1,12}) tokens/i),
  ];
};

// ---------------------------------------------------------------- Replicate
type ReplicateTier = { criteria?: unknown; prices?: unknown } | null;
const list = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object') : []);
/** The JSON object after `"name":` in the page's data. */
const jsonAfter = (text: string, name: string): unknown => {
  const at = text.indexOf(`"${name}":`);
  const start = at < 0 ? -1 : text.indexOf('{', at);
  if (start < 0 || start - at > name.length + 6) return null;
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) { if (char === '\\') i += 1; else if (char === '"') quoted = false; continue; }
    if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && (depth -= 1) === 0) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
};
/** One price of the page: `unit` is its title ("per output image"), `tier` the value it needs ("1K"). */
const replicateAmount = (text: string, unit: string, tier?: string): number | null => {
  const config = jsonAfter(text, 'billingConfig') as { current_tiers?: unknown } | null;
  const tiers = list(config?.current_tiers) as Array<NonNullable<ReplicateTier>>;
  const wanted = tier?.split('+') || [];
  // Exactly the asked tier: a price that depends on something else is not this one.
  const match = tiers.find((entry) => {
    const criteria = list(entry.criteria);
    return criteria.length === wanted.length && wanted.every((value) => criteria.some((criterion) => String(criterion.value) === value));
  });
  return priceOfTier(match, unit);
};
const priceOfTier = (tier: ReplicateTier | undefined, unit: string): number | null => {
  for (const price of list(tier?.prices)) {
    // The whole text is one amount: "$0.04+" or "$0.04 to $0.10" is not a price per image.
    const usd = typeof price.price === 'string' && /^\$[\d.]{1,16}$/.test(price.price) ? amount(price.price, '^$') : null;
    if (usd === null) continue;
    if (price.title === `per ${unit}`) return usd;
    if (price.title === `per thousand ${unit}s`) return usd / 1000;
  }
  return null;
};
const replicate = (key: string, page: string, unit: string, ...tiers: string[]): Rule => ({
  key, page: `replicate:${page}`, read: (text) => (tiers.length ? tiers : [undefined]).map((tier) => replicateAmount(text, unit, tier)),
});
/** One price per range of a value (output pixels, frames per second): up to each limit, then one for the rest. */
const replicateRanges = (key: PriceKey, page: string, unit: string, limits: readonly number[]): Rule => ({
  key, page: `replicate:${page}`, read: (text) => {
    const config = jsonAfter(text, 'billingConfig') as { current_tiers?: unknown } | null;
    const tiers = list(config?.current_tiers) as Array<NonNullable<ReplicateTier>>;
    return [...limits, null].map((limit, index) => priceOfTier(tiers.find((tier) => {
      const criteria = list(tier.criteria);
      const range = criteria.length === 1 && Array.isArray(criteria[0].value) ? criteria[0].value : [];
      return range.length === 2 && range[0] === (limits[index - 1] ?? null) && range[1] === limit;
    }), unit));
  },
});
/** The table in the text above the prices. */
const replicateTable = (key: PriceKey, page: string, patterns: string[]): Rule => ({
  key, page: `replicate:${page}`, read: (text) => {
    const config = jsonAfter(text, 'billingConfig') as { current_description?: unknown } | null;
    const table = typeof config?.current_description === 'string' ? plain(config.current_description.slice(0, MAX_SECTION)) : '';
    return patterns.map((pattern) => amount(table, pattern));
  },
});
/** Models billed by run time: the price of a typical run. */
const replicateRun = (key: string, page: string): Rule => ({ key, page: `replicate:${page}`, read: (text) => [amount(text, '"p50price":\\s*"$"')] });

// ---------------------------------------------------------------- Runway (credits)
/** The table rows of a page, split once: some fifty rules read the Runway page. */
let rowsOf: { text: string; rows: string[] } = { text: '', rows: [] };
const tableRows = (text: string) => {
  if (rowsOf.text !== text) rowsOf = { text, rows: text.split('\n').filter((line) => line.startsWith('|') && line.length <= MAX_SECTION) };
  return rowsOf.rows;
};
const runwayRow = (text: string, model: string, detail?: string) => tableRows(text).find((line) => {
  const row = line.trim().toLowerCase();
  if (!row.startsWith(`| \`${model.toLowerCase()}\``)) return false;
  const label = row.split('|')[1];
  return detail ? label.includes(`(${detail})`) : !label.includes('(');
});
const credits = (row: string | undefined, pattern: string): number | null => {
  // An offer with an end date is not the list price.
  if (!row || /% off/i.test(row)) return null;
  const match = new RegExp(pattern.replace('#', NUMBER), 'i').exec(row);
  return match ? Number(match[1]) : null;
};
const runwayVideo = (): Rule[] => Object.entries(RUNWAY_CREDITS_PER_SECOND).flatMap(([model, prices]) => Object.keys(prices).flatMap((resolution): Rule[] => {
  const audio = (RUNWAY_AUDIO_CREDITS_PER_SECOND as Record<string, Record<string, number> | undefined>)[model]?.[resolution];
  const row = (text: string, detail?: string) => (detail ? runwayRow(text, model, detail)
    // A row without a size only counts for a model with one price.
    : runwayRow(text, model, resolution) ?? runwayRow(text, model, `${resolution} sdr`) ?? (Object.keys(prices).length === 1 ? runwayRow(text, model) : undefined));
  const read = (detail?: string) => (text: string) => [credits(row(text, detail), '# credits per second')];
  const key = `runway:${model}:${resolution}`;
  return audio === undefined
    ? [{ key, page: 'runway', read: read() }]
    : [{ key, page: 'runway', read: read('no audio') }, { key: `${key}:audio`, page: 'runway', read: read('audio') }];
}));
const runwayImage = (model: keyof typeof RUNWAY_IMAGE_CREDITS, ...patterns: string[]): Rule => ({
  key: `runway:${model}`, page: 'runway', read: (text) => { const row = runwayRow(text, model); return patterns.map((pattern) => credits(row, pattern)); },
});

// ---------------------------------------------------------------- BytePlus
const byteplusRow = (text: string, model: string) => plain((tableRows(text).find((line) => line.startsWith(`|\`${model}\``)) || '').replace(/\\/g, ''));

const AUDIO_ON = '$ \\(audio on\\)';
const AUDIO_OFF = '$ \\(audio off\\)';
export const PRICE_RULES: Rule[] = [
  google('gemini-3.1-flash-image', 'google:gemini-3.1-flash-image', '$ per 1K image', '$ per 2K image', '$ per 4K image'),
  google('gemini-nano-banana-2.1', 'google:gemini-nano-banana-2.1', '$ per 1K image', '$ per 2K image', '$ per 4K image'),
  google('gemini-nano-banana-3', 'google:gemini-nano-banana-3', '$ per 1K image', '$ per 2K image', '$ per 4K image'),
  google('gemini-3-pro-image', 'google:gemini-3-pro-image', '$ per 1K/2K image', '$ per 1K/2K image', '$ per 4K image', '560 tokens or $ per image'),
  { key: 'google:gemini-omni-1.2-flash', page: 'google', read: omniTokens },

  { key: 'byteplus:seedream-5.5', page: 'byteplus', read: (text) => {
    const row = byteplusRow(text, 'dola-seedream-5-5-261028');
    return [amount(row, '921,600 ≤ P ≤ [^$|]{0,60}: $'), amount(row, '< P ≤ 2048² [^$|]{0,60}: $'), amount(row, '^\\| ?dola-seedream-5-5-261028 \\| $')];
  } },
  { key: 'byteplus:seedream-5.0-pro', page: 'byteplus', read: (text) => {
    const row = byteplusRow(text, 'dola-seedream-5-0-pro-260628');
    return [amount(row, 'Single-image generation:[^$]{0,60}1\\.5K or lower\\): $'), amount(row, 'Single-image generation:.{0,120}?higher than 1\\.5K\\): $'), amount(row, 'From the second image: $')];
  } },

  image('fal:seedream-5.5', 'fal:bytedance/seedream/v5.5/edit', 'costs $ at 1K', '$ at 2K', '$ per input image'),
  image('fal:seedream-5.0-pro', 'fal:bytedance/seedream/v5/pro/edit', 'pricing is $', 'the price is $', 'additional input image will cost $'),
  image('fal:seedream-5-lite', 'fal:fal-ai/bytedance/seedream/v5/lite/text-to-image', '\\| image \\| $'),
  image('fal:grok-imagine-image', 'fal:xai/grok-imagine-image', '\\| image \\| $'),
  image('fal:wan-2.7-pro', 'fal:fal-ai/wan/v2.7/pro/text-to-image', '\\| image \\| $'),
  image('fal:nano-banana-2', 'fal:fal-ai/nano-banana-2', '$ at 1K', '$ at 2K', '$ at 4K'),
  image('fal:krea-2-large', 'fal:krea/v2/large/text-to-image', '$ \\(text-to-image\\)', '$ \\(using image_style_references\\)'),
  image('fal:krea-2-turbo', 'fal:fal-ai/krea-2/turbo', '\\| megapixel \\| $'),
  image('fal:ideogram-v4', 'fal:ideogram/v4', '$ per megapixel in TURBO', '$ per megapixel in QUALITY'),
  image('fal:krea-3', 'fal:krea/v3/edit', 'cost $ at 1K', 'reference image adds $ at 1K'),
  image('fal:flux-3', 'fal:blackforestlabs/flux-3/edit-image', '$ at 1K', '$ at 2K', '$ at 4K'),

  replicate('replicate:nano-banana-pro', 'google/nano-banana-pro', 'output image', '1K', '2K', '4K'),
  replicate('replicate:seedream-4.5', 'bytedance/seedream-4.5', 'output image'),
  replicate('replicate:wan-2.7-image-pro', 'wan-video/wan-2.7-image-pro', 'output image'),
  replicate('replicate:flux-1.1-pro', 'black-forest-labs/flux-1.1-pro', 'output image'),
  { key: 'replicate:flux-2-klein-9b-base', page: 'replicate:black-forest-labs/flux-2-klein-9b-base', read: (text) => [replicateAmount(text, 'output image megapixel'), replicateAmount(text, 'input image megapixel')] },
  replicate('replicate:qwen-image-edit-2511', 'qwen/qwen-image-edit-2511', 'output image'),
  replicate('replicate:qwen-image-2512', 'qwen/qwen-image-2512', 'output image'),
  replicate('replicate:qwen-edit-multiangle', 'qwen/qwen-edit-multiangle', 'output image'),
  replicate('replicate:z-image-turbo', 'prunaai/z-image-turbo', 'output image megapixel', '1'),
  replicateRun('replicate:flux-2-turbo', 'prunaai/flux-2-turbo'),
  replicateRun('replicate:firered-image-edit', 'prunaai/firered-image-edit'),
  replicateRun('replicate:z-image', 'prunaai/z-image'),

  // Higgsfield: at the resolution the app asks for.
  image('higgsfield:soul-standard', 'higgsfield:higgsfield-ai/soul/standard', '$ each at 720p', '$ each at 1080p'),
  image('higgsfield:soul-2', 'higgsfield:higgsfield-ai/soul/v2/standard', '$ each at 720p', '$ each at 1080p'),
  image('higgsfield:muse-image-2.0', 'higgsfield:meta/muse-image-2.0/text-to-image', '$ each at 1k and 2k'),
  ...rate(['higgsfield-kling-v3-std-fal'], 'higgsfield:kling-video/v3.0/std/text-to-video', 'sound=on\\): $'),
  ...rate(['higgsfield-kling-v3-std-fal-silent'], 'higgsfield:kling-video/v3.0/std/text-to-video', 'sound=off\\): $'),
  ...rate(['higgsfield-kling-v3-4k-fal'], 'higgsfield:kling-video/v3.0/4k/text-to-video', '4K: $'),
  ...rate(['higgsfield-kling-4.5-fal'], 'higgsfield:kling-video/v4.5-preview/text-to-video', '1080p: $'),
  ...rate(['higgsfield-hailuo-2.3-fal'], 'higgsfield:minimax/hailuo-2.3/standard/text-to-video', '$ per second at 768p for 6 second'),
  ...rate(['higgsfield-hailuo-2.3-fal-long'], 'higgsfield:minimax/hailuo-2.3/standard/text-to-video', '$ per second at 768p for 10 second'),
  ...rate(['higgsfield-ltx-2.5-pro-fal'], 'higgsfield:lightricks/ltx-2.5/text-to-video/pro', '$ per second at 1080p'),
  ...rate(['higgsfield-wan-3.0-fal'], 'higgsfield:alibaba/wan-3.0/text-to-video', '1080p: $'),
  ...rate(['higgsfield-wan-3.0-prime-fal'], 'higgsfield:alibaba/wan-3.0-prime/text-to-video', '1080p: $'),
  ...rate(['higgsfield-happy-wan-fal'], 'higgsfield:alibaba/happy-wan/text-to-video', '1080p $'),
  // "output video $ / $ / $" for 480p, 720p and 1080p.
  ...rate(['higgsfield-happy-wan-prime-fal'], 'higgsfield:alibaba/happy-wan-prime/text-to-video', '480p / 720p / 1080p\\).{0,80}?output video [^/;]{1,12} / [^/;]{1,12} / $'),
  ...rate(['higgsfield-seedance-2.6-hf'], 'higgsfield:bytedance/seedance-2.6/text-to-video', '720p $'),
  ...rate(['higgsfield-seedance-2.6-flash-hf'], 'higgsfield:bytedance/seedance-2.6/flash/text-to-video', '1080p $'),
  ...rate(['higgsfield-kling-4.0-hf'], 'higgsfield:kling-video/v4.0/text-to-video', '1080p: $'),
  ...rate(['higgsfield-kling-4.0-flash-hf'], 'higgsfield:kling-video/v4.0-flash/text-to-video', '$ per second at 720p'),

  // Video and the rest of the app's rates, at the size and with the sound each rate's label names.
  ...rate(['fal-wan-v27-t2v'], 'fal:fal-ai/wan/v2.7/text-to-video', 'for 1080p your request will cost $'),
  ...rate(['fal-wan-v27-i2v'], 'fal:fal-ai/wan/v2.7/image-to-video', 'for 1080p your request will cost $'),
  ...rate(['fal-wan-30-t2v', 'fal-catalog-wan-3.0-fal-text-to-video'], 'fal:alibaba/wan-3.0/text-to-video', '$ 1080p'),
  ...rate(['fal-wan-30-i2v', 'fal-catalog-wan-3.0-fal-image-to-video'], 'fal:alibaba/wan-3.0/image-to-video', '$ 1080p'),
  ...rate(['fal-catalog-wan-3.0-prime-fal-text-to-video'], 'fal:alibaba/wan-3.0-prime/text-to-video', '$ at 1080p'),
  ...rate(['fal-catalog-wan-3.0-prime-fal-image-to-video'], 'fal:alibaba/wan-3.0-prime/image-to-video', '$ at 1080p'),
  ...rate(['fal-catalog-happy-wan-fal-text-to-video'], 'fal:alibaba/happy-wan/text-to-video', '$ at 1080p'),
  ...rate(['fal-catalog-happy-wan-fal-image-to-video'], 'fal:alibaba/happy-wan/image-to-video', '$ at 1080p'),
  ...rate(['fal-catalog-happy-wan-prime-fal-text-to-video'], 'fal:alibaba/happy-wan/prime/text-to-video', '$ at 1080p'),
  ...rate(['fal-catalog-happy-wan-prime-fal-image-to-video'], 'fal:alibaba/happy-wan/prime/image-to-video', '$ at 1080p'),
  ...rate(['fal-happy-horse-t2v'], 'fal:alibaba/happy-horse/text-to-video', '1080p video you will be charged $'),
  ...rate(['fal-happy-horse-i2v'], 'fal:alibaba/happy-horse/image-to-video', '1080p video you will be charged $'),
  ...rate(['fal-seedance-2-i2v'], 'fal:bytedance/seedance-2.0/image-to-video', '720p video you generated, you will be charged $'),
  // Per 1,000 tokens; 1280 x 720 at 24 fps is 21,600 tokens a second.
  ...rate(['fal-seedance-2-ref'], 'fal:bytedance/seedance-2.0/reference-to-video', 'the rate is $ without video references', 21.6),
  ...rate(['fal-seedance-2-ref-clip'], 'fal:bytedance/seedance-2.0/reference-to-video', 'without video references or $ with video references', 21.6),
  ...rate(['fal-seedance-25-t2v'], 'fal:bytedance/seedance-2.5/text-to-video', 'for 720p,?(?: you will be charged)? roughly $'),
  ...rate(['fal-seedance-25-i2v'], 'fal:bytedance/seedance-2.5/image-to-video', 'for 720p,?(?: you will be charged)? roughly $'),
  ...rate(['fal-seedance-25-ref'], 'fal:bytedance/seedance-2.5/reference-to-video', 'for 720p,?(?: you will be charged)? roughly $'),
  ...rate(['fal-seedance-25-ref-clip'], 'fal:bytedance/seedance-2.5/reference-to-video', 'the whole request is billed at $ per 1,000 tokens for 480p and 720p', 21.6),
  ...rate(['fal-minimax-h3-ref'], 'fal:minimax/h3/reference-to-video', '$ per second at 768p'),
  ...rate(['fal-flux-3-t2v'], 'fal:blackforestlabs/flux-3/text-to-video', '$ per second at 1080p'),
  ...rate(['fal-flux-3-i2v'], 'fal:blackforestlabs/flux-3/image-to-video', '$ per second at 1080p'),
  ...rate(['fal-flux-3-klein-t2i'], 'fal:blackforestlabs/flux-3/klein/text-to-image', '$ at 1K'),
  ...rate(['fal-flux-3-klein-edit'], 'fal:blackforestlabs/flux-3/klein/edit-image', '$ at 1K'),
  ...rate(['fal-kling-o3'], 'fal:fal-ai/kling-video/o3/pro/image-to-video', AUDIO_ON),
  ...rate(['fal-kling-o3-silent'], 'fal:fal-ai/kling-video/o3/pro/image-to-video', AUDIO_OFF),
  ...rate(['fal-kling-o3-ref'], 'fal:fal-ai/kling-video/o3/pro/reference-to-video', AUDIO_ON),
  ...rate(['fal-kling-o3-ref-silent'], 'fal:fal-ai/kling-video/o3/pro/reference-to-video', AUDIO_OFF),
  ...rate(['fal-kling-v3-i2v'], 'fal:fal-ai/kling-video/v3/pro/image-to-video', AUDIO_ON),
  ...rate(['fal-kling-v3-i2v-silent'], 'fal:fal-ai/kling-video/v3/pro/image-to-video', AUDIO_OFF),
  ...rate(['fal-kling-v3-t2v'], 'fal:fal-ai/kling-video/v3/pro/text-to-video', AUDIO_ON),
  ...rate(['fal-kling-v3-t2v-silent'], 'fal:fal-ai/kling-video/v3/pro/text-to-video', AUDIO_OFF),
  ...rate(['fal-catalog-kling-v3-std-fal-text-to-video'], 'fal:fal-ai/kling-video/v3/standard/text-to-video', AUDIO_ON),
  ...rate(['fal-catalog-kling-v3-std-fal-text-to-video-silent'], 'fal:fal-ai/kling-video/v3/standard/text-to-video', AUDIO_OFF),
  ...rate(['fal-catalog-kling-v3-std-fal-image-to-video'], 'fal:fal-ai/kling-video/v3/standard/image-to-video', AUDIO_ON),
  ...rate(['fal-catalog-kling-v3-std-fal-image-to-video-silent'], 'fal:fal-ai/kling-video/v3/standard/image-to-video', AUDIO_OFF),
  ...rate(['burst-kling-v3-std-silent'], 'fal:fal-ai/kling-video/v3/standard/image-to-video', AUDIO_OFF),
  ...rate(['fal-catalog-kling-v3-4k-fal-text-to-video'], 'fal:fal-ai/kling-video/v3/4k/text-to-video', 'charged $ regardless'),
  ...rate(['fal-catalog-kling-v3-4k-fal-image-to-video'], 'fal:fal-ai/kling-video/v3/4k/image-to-video', 'charged $ regardless'),
  ...rate(['fal-catalog-kling-4.5-fal-text-to-video'], 'fal:kling/v4.5-preview/text-to-video', '$ per second at 1080p'),
  ...rate(['fal-catalog-kling-4.5-fal-image-to-video'], 'fal:kling/v4.5-preview/image-to-video', '$ per second at 1080p'),
  ...rate(['fal-catalog-minimax-h3-fal-text-to-video'], 'fal:minimax/h3/text-to-video', '$ per second at 2K'),
  ...rate(['fal-catalog-minimax-h3-fal-image-to-video'], 'fal:minimax/h3/image-to-video', '$ per second at 2K'),
  ...rate(['fal-catalog-hailuo-2.3-fal-text-to-video'], 'fal:fal-ai/minimax/hailuo-2.3/standard/text-to-video', '$ per 6 second', 1 / 6),
  ...rate(['fal-catalog-hailuo-2.3-fal-text-to-video-long'], 'fal:fal-ai/minimax/hailuo-2.3/standard/text-to-video', '$ per 10 second', 1 / 10),
  ...rate(['fal-catalog-hailuo-2.3-fal-image-to-video'], 'fal:fal-ai/minimax/hailuo-2.3/standard/image-to-video', '$ per 6 second', 1 / 6),
  ...rate(['fal-catalog-hailuo-2.3-fal-image-to-video-long'], 'fal:fal-ai/minimax/hailuo-2.3/standard/image-to-video', '$ per 10 second', 1 / 10),
  ...rate(['fal-catalog-pixverse-v6-fal-text-to-video'], 'fal:fal-ai/pixverse/v6/text-to-video', '1080p: [^ ]+ / $'),
  ...rate(['fal-catalog-pixverse-v6-fal-text-to-video-silent'], 'fal:fal-ai/pixverse/v6/text-to-video', '1080p: $ /'),
  ...rate(['fal-catalog-pixverse-v6-fal-image-to-video'], 'fal:fal-ai/pixverse/v6/image-to-video', '1080p: [^ ]+ / $'),
  ...rate(['fal-catalog-pixverse-v6-fal-image-to-video-silent'], 'fal:fal-ai/pixverse/v6/image-to-video', '1080p: $ /'),
  ...rate(['fal-pixverse-c1-ref'], 'fal:fal-ai/pixverse/c1/reference-to-video', '720p: [^ ]+ / $'),
  ...rate(['fal-pixverse-c1-ref-silent'], 'fal:fal-ai/pixverse/c1/reference-to-video', '720p: $ /'),
  ...rate(['fal-catalog-ltx-2.5-pro-fal-pro', 'fal-catalog-ltx-2.5-pro-fal-pro-image'], 'fal:lightricks/ltx-2.5/image-to-video/pro', '$ per second for 1080p'),
  ...rate(['fal-aurora'], 'fal:fal-ai/creatify/aurora', '$ per video second for 720p'),
  ...rate(['fal-grok-i2v'], 'fal:xai/grok-imagine-video/image-to-video', 'at 720p, every second costs $'),
  ...rate(['xai-grok-video'], 'xai', '\\| grok-imagine-video \\| $ / sec'),

  replicate('rate:replicate-veo-fast', 'google/veo-3.1-fast', 'second of output video', 'with_audio'),
  replicate('rate:replicate-veo-hq', 'google/veo-3.1', 'second of output video', 'with_audio'),
  replicate('rate:replicate-kling-26', 'kwaivgi/kling-v2.6', 'second of output video', 'true'),
  replicate('rate:replicate-kling-turbo', 'kwaivgi/kling-v2.5-turbo-pro', 'second of output video'),
  replicate('rate:replicate-ltx', 'lightricks/ltx-2-fast', 'second of output video', '1080p'),
  replicate('rate:replicate-ltx-23-fast', 'lightricks/ltx-2.3-fast', 'second of output video', '1080p'),
  replicate('rate:replicate-ltx-23-pro', 'lightricks/ltx-2.3-pro', 'second of output video', '1080p'),
  replicate('rate:replicate-ltx-audio', 'lightricks/audio-to-video', 'second of output video'),
  replicate('rate:replicate-p-video', 'prunaai/p-video', 'second of output video', 'base+720p'),
  replicate('rate:replicate-flux-schnell', 'black-forest-labs/flux-schnell', 'output image'),
  replicate('rate:replicate-runway-gen4', 'runwayml/gen4-image-turbo', 'output image'),
  replicate('rate:replicate-flux-edit', 'black-forest-labs/flux-fill-dev', 'output image'),
  replicate('rate:replicate-upscale-real', 'nightmareai/real-esrgan', 'output image'),
  replicateRun('rate:replicate-upscale-clarity', 'philz1337x/clarity-upscaler'),
  replicateRanges('replicate:crystal-upscaler', 'philz1337x/crystal-upscaler', 'output image', CRYSTAL_PIXELS),
  replicateRanges('replicate:crystal-video-upscaler', 'philz1337x/crystal-video-upscaler', 'output video megapixel per second', CRYSTAL_VIDEO_FPS),
  // Megapixels, units, dollars.
  replicateTable('replicate:topaz-image-upscale', 'topazlabs/image-upscale', TOPAZ_MEGAPIXELS.map((size) => `(?<![\\d.])${size} \\d{1,3} $(?! ?(?:\\+|-|–|to ))`)),
  replicateTable('replicate:topaz-video-upscale', 'topazlabs/video-upscale', TOPAZ_VIDEO_ROWS.map((row) => `→ ${row}fps $ per 5 seconds`)),

  ...runwayVideo(),
  { key: 'runway-hdr:ruby', page: 'runway', read: (text) => ['(?<!\\d)# credits per second;', '; # credits per second when the source is larger than 4 megapixels'].map((pattern) => { const value = credits(runwayRow(text, 'ruby'), pattern); return value === null ? null : value / 100; }) },
  runwayImage('seedream5.5', '# credits per 1K', '# credits per 2K image', 'plus # credits per reference'),
  runwayImage('nano_banana_2.1', '# credits per 1K image', '# credits per 2K image', '# credits per 4K image'),
  runwayImage('gemini_image3_pro', '# credits per 1K or 2K image', '# credits per 1K or 2K image', '# credits per 4K image'),
  runwayImage('gemini_image3.1_flash', '# credits per 1K image', '# credits per 2K image', '# credits per 4K image'),
  runwayImage('gen4_image', '# credits per 720p image', '# credits per 1080p image'),
  runwayImage('gen4_image_turbo', '# credits per image'),
];

/** The price written in the app for a key: what a price read now is compared with. */
const builtInValues = (key: string): readonly number[] | undefined => {
  if (key.startsWith('rate:')) return key.slice(5) in BUILT_IN_RATE_PRICES ? [BUILT_IN_RATE_PRICES[key.slice(5)]] : undefined;
  if (key.startsWith('runway:')) {
    const [, model, resolution, audio] = key.split(':');
    if (!resolution) return (RUNWAY_IMAGE_CREDITS as Record<string, readonly number[]>)[model];
    const table = (audio ? RUNWAY_AUDIO_CREDITS_PER_SECOND : RUNWAY_CREDITS_PER_SECOND) as Record<string, Record<string, number> | undefined>;
    const value = table[model]?.[resolution];
    return value === undefined ? undefined : [value];
  }
  return (BUILT_IN_PRICES as Record<string, readonly number[]>)[key];
};

/** A change beyond this factor is taken for a page that changed its wording, not a new price. */
const MAX_CHANGE = 3;
const plausible = (key: string, values: ReadonlyArray<number | null>): values is number[] => {
  const known = builtInValues(key);
  // Omni: the price per token and the tokens are multiplied, so their products are checked too.
  const omni = key === 'google:gemini-omni-1.2-flash';
  const inRange = (value: number, last: number) => value > 0 && value <= last * MAX_CHANGE && value >= last / MAX_CHANGE;
  return Boolean(known) && known!.length === values.length
    && values.every((value, index) => typeof value === 'number' && Number.isFinite(value) && inRange(value, known![index])
      && (!omni || index === 0 || inRange(value * values[0]!, known![index] * known![0])));
};

/** The prices found in these pages. `missing`: prices whose page is here but were not found or look wrong. */
export const readPrices = (pages: PricePages, date: string): { prices: Map<string, LivePrice>; missing: string[] } => {
  const prices = new Map<string, LivePrice>();
  const missing: string[] = [];
  const texts = new Map<string, string>();
  for (const rule of PRICE_RULES) {
    const raw = pages[rule.page];
    if (typeof raw !== 'string') continue;
    // Google, BytePlus, Runway and Replicate are read by section or row; the rest as one line.
    if (!texts.has(rule.page)) texts.set(rule.page, /^(?:fal|higgsfield):/.test(rule.page) || rule.page === 'xai' ? plain(raw) : raw);
    let values: Array<number | null> = [];
    // A page with an unexpected shape loses its own price, never the others.
    try { values = rule.read(texts.get(rule.page)!); } catch { /* reported as missing */ }
    if (plausible(rule.key, values)) prices.set(rule.key, { values: values.map((value) => Number(value.toPrecision(6))), date });
    else missing.push(rule.key);
  }
  return { prices, missing };
};

const isPriceDate = (date: unknown): date is string => {
  const parsed = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  return Boolean(parsed) && !Number.isNaN(parsed!.getTime()) && parsed!.toISOString().startsWith(date as string);
};

/** Saved prices from an earlier start, up to the day `latest`, without those this version does not know, that look wrong or are older than its own. */
export const parseSavedPrices = (json: string | null, latest = '9999-12-31'): Map<string, LivePrice> => {
  const prices = new Map<string, LivePrice>();
  let saved: unknown = null;
  try { saved = JSON.parse(json || 'null'); } catch { return prices; }
  if (!saved || typeof saved !== 'object') return prices;
  const known = new Set(PRICE_RULES.map((rule) => rule.key));
  for (const [key, entry] of Object.entries(saved as Record<string, { values?: unknown; date?: unknown } | null>)) {
    const values = Array.isArray(entry?.values) ? entry.values as number[] : [];
    if (known.has(key) && plausible(key, values) && isPriceDate(entry?.date) && entry.date >= BUILT_IN_PRICES_DATE && entry.date <= latest) prices.set(key, { values, date: entry.date });
  }
  return prices;
};
