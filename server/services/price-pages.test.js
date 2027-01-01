const test = require('node:test');
const assert = require('node:assert/strict');
const { PRICE_PAGES, fetchPricePages, registerPricePagesIpc } = require('./price-pages');

const page = (text = 'x', init = {}) => new Response(text, { status: 200, ...init });
const redirect = (location) => new Response(null, { status: 302, headers: { location } });

test('only the fixed https pages are asked for, with nothing but a generic client name', async () => {
  const asked = [];
  const { pages, failed } = await fetchPricePages({ fetchImpl: async (url, init) => { asked.push({ url, init }); return page(); } });
  assert.deepEqual(asked.map((entry) => entry.url).sort(), Object.values(PRICE_PAGES).sort());
  for (const { url, init } of asked) {
    assert.match(url, /^https:\/\//);
    assert.deepEqual(init.headers, { 'User-Agent': 'price-page-reader/1.0' });
    assert.equal(init.credentials, 'omit');
    assert.equal(init.body, undefined);
  }
  assert.deepEqual(failed, []);
  assert.equal(pages.google, 'x');
});

test('a redirect to another site or to http is not followed', async () => {
  for (const target of ['https://example.com/prices', 'http://ai.google.dev/x', 'https://fal.ai/x', 'https://user:pass@ai.google.dev/x']) {
    const asked = [];
    const { failed } = await fetchPricePages({ fetchImpl: async (url) => { asked.push(url); return url === PRICE_PAGES.google ? redirect(target) : page(); } });
    assert.deepEqual(failed, ['google']);
    assert.ok(!asked.includes(target));
  }
});

test('a redirect between the known sites is followed, but not for ever', async () => {
  const moved = await fetchPricePages({ fetchImpl: async (url) => (url === PRICE_PAGES.xai ? redirect('https://docs.grok.com/models') : page(url)) });
  assert.equal(moved.pages.xai, 'https://docs.grok.com/models');
  const loop = await fetchPricePages({ fetchImpl: async (url) => (url === PRICE_PAGES.xai ? redirect(url) : page()) });
  assert.deepEqual(loop.failed, ['xai']);
});

test('an error, a refused page and an oversized page are listed; the others still arrive', async () => {
  const { pages, failed } = await fetchPricePages({ fetchImpl: async (url) => {
    if (url === PRICE_PAGES.google) throw new Error('offline');
    if (url === PRICE_PAGES.runway) return page('no', { status: 404 });
    if (url === PRICE_PAGES.xai) return page('a'.repeat(512 * 1024 + 1));
    return page();
  } });
  assert.deepEqual(failed.sort(), ['google', 'runway', 'xai']);
  assert.equal(Object.keys(pages).length, Object.keys(PRICE_PAGES).length - 3);
});

test('of a Replicate page only the part with the prices is kept', async () => {
  const { pages } = await fetchPricePages({ fetchImpl: async () => page('<p>"billingConfig": {"fake":1}</p><script>x = {"billingConfig": {"a":1}') });
  assert.equal(pages['replicate:google/veo-3.1'], '"billingConfig": {"a":1}');
});

test('the window cannot choose an address, and two requests share one download', async () => {
  const handlers = {};
  let calls = 0;
  registerPricePagesIpc({ handle: (name, fn) => { handlers[name] = fn; } }, { fetchImpl: async () => { calls += 1; return page(); } });
  const run = handlers['prices:fetchPages'];
  await Promise.all([run({}, 'https://example.com'), run({})]);
  assert.equal(calls, Object.keys(PRICE_PAGES).length);
});

test('slow pages do not hold back the rest: after the total time the ones read are used', async () => {
  const started = Date.now();
  const { pages, failed } = await fetchPricePages({ totalTimeoutMs: 200, fetchImpl: (url, { signal }) => (url === PRICE_PAGES.google
    ? Promise.resolve(page())
    : new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))); })) });
  assert.ok(Date.now() - started < 2_000);
  assert.deepEqual(Object.keys(pages), ['google']);
  assert.equal(failed.length, Object.keys(PRICE_PAGES).length - 1);
});

test('a Replicate page made to be slow is searched in one pass', async () => {
  const started = Date.now();
  const text = '"billingConfig":'.repeat(150_000);
  const { pages } = await fetchPricePages({ fetchImpl: async (url) => page(url === PRICE_PAGES['replicate:google/veo-3.1'] ? text : 'x') });
  assert.equal(pages['replicate:google/veo-3.1'], '');
  assert.ok(Date.now() - started < 2_000);
});

test('of a Higgsfield page only the paragraph with its price is kept, not the table of its other models', async () => {
  const id = 'higgsfield:kling-video/v4.0/text-to-video';
  const read = async (text) => (await fetchPricePages({ fetchImpl: async (url) => page(url === PRICE_PAGES[id] ? text : 'x') })).pages[id];
  assert.equal(await read('<p>Kling</p><p class="a">720p: $0.1257; 1080p: $0.1879.</p><td>1080p: $9.99</td>'), '720p: $0.1257; 1080p: $0.1879.');
  assert.equal(await read('<p>No price today</p>'), '');
  const started = Date.now();
  assert.ok((await read('$1.1'.repeat(700_000))).length <= 4_000);
  assert.ok(Date.now() - started < 2_000);
});
