/**
 * Downloads the providers' public price pages when the app starts (#73). The addresses are fixed
 * here: the window asks for "the price pages" and cannot name one. The requests carry no key, no
 * cookie and nothing about the user or the project. The text is read in utils/livePrices.ts.
 *
 * Registered in studio-services.js; the page calls `prices.fetchPages`.
 */
const TIMEOUT_MS = 20_000;
/** All pages together: after this the ones already read are used. */
const TOTAL_TIMEOUT_MS = 45_000;
/** The largest page is about 125 KB; those of Replicate and Higgsfield are whole HTML pages, cut below. */
const MAX_BYTES = 512 * 1024;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const PARALLEL = 6;
const MAX_REDIRECTS = 3;
/** A generic name: it says nothing about the app or its user. */
const USER_AGENT = 'price-page-reader/1.0';

/** One page per provider. */
const SINGLE_PAGES = {
  google: 'https://ai.google.dev/gemini-api/docs/pricing.md.txt',
  byteplus: 'https://docs.byteplus.com/docs/en/modelark/model-pricing.md',
  runway: 'https://docs.dev.runwayml.com/guides/pricing.md',
  xai: 'https://docs.x.ai/developers/models.md',
};

/** One page per model: https://fal.ai/models/<endpoint>/llms.txt */
const FAL_MODELS = [
  'alibaba/happy-horse/image-to-video',
  'alibaba/happy-horse/text-to-video',
  'alibaba/happy-wan/image-to-video',
  'alibaba/happy-wan/prime/image-to-video',
  'alibaba/happy-wan/prime/text-to-video',
  'alibaba/happy-wan/text-to-video',
  'alibaba/wan-3.0-prime/image-to-video',
  'alibaba/wan-3.0-prime/text-to-video',
  'alibaba/wan-3.0/image-to-video',
  'alibaba/wan-3.0/text-to-video',
  'blackforestlabs/flux-3/edit-image',
  'blackforestlabs/flux-3/image-to-video',
  'blackforestlabs/flux-3/klein/edit-image',
  'blackforestlabs/flux-3/klein/text-to-image',
  'blackforestlabs/flux-3/text-to-video',
  'bytedance/seedance-2.0/image-to-video',
  'bytedance/seedance-2.0/reference-to-video',
  'bytedance/seedance-2.5/image-to-video',
  'bytedance/seedance-2.5/reference-to-video',
  'bytedance/seedance-2.5/text-to-video',
  'bytedance/seedream/v5.5/edit',
  'bytedance/seedream/v5/pro/edit',
  'fal-ai/bytedance/seedream/v5/lite/text-to-image',
  'fal-ai/creatify/aurora',
  'fal-ai/kling-video/o3/pro/image-to-video',
  'fal-ai/kling-video/o3/pro/reference-to-video',
  'fal-ai/kling-video/v3/4k/image-to-video',
  'fal-ai/kling-video/v3/4k/text-to-video',
  'fal-ai/kling-video/v3/pro/image-to-video',
  'fal-ai/kling-video/v3/pro/text-to-video',
  'fal-ai/kling-video/v3/standard/image-to-video',
  'fal-ai/kling-video/v3/standard/text-to-video',
  'fal-ai/krea-2/turbo',
  'fal-ai/minimax/hailuo-2.3/standard/image-to-video',
  'fal-ai/minimax/hailuo-2.3/standard/text-to-video',
  'fal-ai/nano-banana-2',
  'fal-ai/pixverse/c1/reference-to-video',
  'fal-ai/pixverse/v6/image-to-video',
  'fal-ai/pixverse/v6/text-to-video',
  'fal-ai/wan/v2.7/image-to-video',
  'fal-ai/wan/v2.7/pro/text-to-image',
  'fal-ai/wan/v2.7/text-to-video',
  'ideogram/v4',
  'kling/v4.5-preview/image-to-video',
  'kling/v4.5-preview/text-to-video',
  'krea/v2/large/text-to-image',
  'krea/v3/edit',
  'lightricks/ltx-2.5/image-to-video/pro',
  'minimax/h3/image-to-video',
  'minimax/h3/reference-to-video',
  'minimax/h3/text-to-video',
  'xai/grok-imagine-image',
  'xai/grok-imagine-video/image-to-video',
];

/** One page per model: https://replicate.com/<owner>/<model> */
const REPLICATE_MODELS = [
  'black-forest-labs/flux-1.1-pro',
  'black-forest-labs/flux-2-klein-9b-base',
  'black-forest-labs/flux-fill-dev',
  'black-forest-labs/flux-schnell',
  'bytedance/seedream-4.5',
  'google/nano-banana-pro',
  'google/veo-3.1',
  'google/veo-3.1-fast',
  'kwaivgi/kling-v2.5-turbo-pro',
  'kwaivgi/kling-v2.6',
  'lightricks/audio-to-video',
  'lightricks/ltx-2-fast',
  'lightricks/ltx-2.3-fast',
  'lightricks/ltx-2.3-pro',
  'nightmareai/real-esrgan',
  'philz1337x/clarity-upscaler',
  'philz1337x/crystal-upscaler',
  'philz1337x/crystal-video-upscaler',
  'prunaai/firered-image-edit',
  'prunaai/flux-2-turbo',
  'prunaai/p-video',
  'prunaai/z-image',
  'prunaai/z-image-turbo',
  'qwen/qwen-edit-multiangle',
  'qwen/qwen-image-2512',
  'qwen/qwen-image-edit-2511',
  'runwayml/gen4-image-turbo',
  'topazlabs/image-upscale',
  'topazlabs/video-upscale',
  'wan-video/wan-2.7-image-pro',
];

/** One page per model: https://open.higgsfield.ai/models/<path>/playground */
const HIGGSFIELD_MODELS = [
  'alibaba/happy-wan-prime/text-to-video',
  'alibaba/happy-wan/text-to-video',
  'alibaba/wan-3.0-prime/text-to-video',
  'alibaba/wan-3.0/text-to-video',
  'bytedance/seedance-2.6/flash/text-to-video',
  'bytedance/seedance-2.6/text-to-video',
  'higgsfield-ai/soul/standard',
  'higgsfield-ai/soul/v2/standard',
  'kling-video/v3.0/4k/text-to-video',
  'kling-video/v3.0/std/text-to-video',
  'kling-video/v4.0-flash/text-to-video',
  'kling-video/v4.0/text-to-video',
  'kling-video/v4.5-preview/text-to-video',
  'lightricks/ltx-2.5/text-to-video/pro',
  'meta/muse-image-2.0/text-to-image',
  'minimax/hailuo-2.3/standard/text-to-video',
];

const PRICE_PAGES = {
  ...SINGLE_PAGES,
  ...Object.fromEntries(FAL_MODELS.map((model) => [`fal:${model}`, `https://fal.ai/models/${model}/llms.txt`])),
  ...Object.fromEntries(REPLICATE_MODELS.map((model) => [`replicate:${model}`, `https://replicate.com/${model}`])),
  ...Object.fromEntries(HIGGSFIELD_MODELS.map((model) => [`higgsfield:${model}`, `https://open.higgsfield.ai/models/${model}/playground`])),
};

/** A redirect stays on the page's own host (Google and xAI send their documentation to a second one). */
const EXTRA_HOSTS = { google: 'aistudio.google.com', xai: 'docs.grok.com' };
const redirectAllowed = (id, url) => url.protocol === 'https:' && !url.username && !url.password
  && (url.host === new URL(PRICE_PAGES[id]).host || url.host === EXTRA_HOSTS[id]);

const readLimited = async (response, limit) => {
  if (!response.body) throw new Error('Empty page.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('The page is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

/** Whole HTML pages are large: only the part with the prices goes to the window. */
const trimPage = (id, text) => {
  if (id.startsWith('higgsfield:')) {
    // The paragraph with the first amount; the prices of the other models are in a table after it.
    const at = text.search(/\$\d{1,4}\.\d/);
    if (at < 0) return '';
    const start = Math.max(text.lastIndexOf('>', at) + 1, at - 2_000);
    const end = text.indexOf('<', at);
    return text.slice(start, Math.min(end < 0 ? text.length : end, at + 2_000));
  }
  if (!id.startsWith('replicate:')) return text;
  // Only inside a script: the same words in a model's description are not Replicate's data.
  for (let open = text.indexOf('<script'); open >= 0;) {
    const close = text.indexOf('</script', open);
    const script = text.slice(open, close < 0 ? undefined : close);
    const start = script.indexOf('"billingConfig":');
    if (start >= 0) return script.slice(start, start + 20_000);
    open = close < 0 ? -1 : text.indexOf('<script', close);
  }
  return '';
};

async function fetchPage(id, fetchImpl, deadline) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(TIMEOUT_MS, deadline - Date.now()));
  try {
    let url = new URL(PRICE_PAGES[id]);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetchImpl(url.href, {
        headers: { 'User-Agent': USER_AGENT },
        redirect: 'manual',
        credentials: 'omit',
        signal: controller.signal,
      });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
      if (!next) {
        if (!response.ok) {
          await response.body?.cancel?.();
          throw new Error(`HTTP ${response.status}`);
        }
        return trimPage(id, await readLimited(response, /^(?:replicate|higgsfield):/.test(id) ? MAX_HTML_BYTES : MAX_BYTES));
      }
      await response.body?.cancel?.();
      url = new URL(next, url);
      if (!redirectAllowed(id, url)) throw new Error('Redirected to another site.');
    }
    throw new Error('Too many redirects.');
  } finally {
    clearTimeout(timer);
  }
}

/** Every page that could be read, by id, and the ids that could not. */
async function fetchPricePages({ fetchImpl = fetch, totalTimeoutMs = TOTAL_TIMEOUT_MS } = {}) {
  const deadline = Date.now() + totalTimeoutMs;
  const pages = {};
  const failed = [];
  const pending = Object.keys(PRICE_PAGES);
  const worker = async () => {
    for (let id = pending.shift(); id; id = pending.shift()) {
      if (Date.now() >= deadline) { failed.push(id); continue; }
      try { pages[id] = await fetchPage(id, fetchImpl, deadline); } catch { failed.push(id); }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return { pages, failed };
}

function registerPricePagesIpc(ipcMain, { fetchImpl } = {}) {
  // Asked again while it runs (a reload): the same download is shared.
  let running = null;
  ipcMain.handle('prices:fetchPages', () => {
    running ??= fetchPricePages({ fetchImpl }).finally(() => { running = null; });
    return running;
  });
}

module.exports = { PRICE_PAGES, fetchPricePages, registerPricePagesIpc };
