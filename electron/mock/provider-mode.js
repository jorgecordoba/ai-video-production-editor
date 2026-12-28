/**
 * What may leave this computer (#124). PROVIDER_MODE is a ceiling set where the app is started; the app itself can only
 * choose something safer:
 * - live:  everything, as always. What a start without PROVIDER_MODE does.
 * - mixed: only new work for the routes in LIVE_ROUTE_ALLOWLIST; the rest is answered here.
 * - mock:  nothing. Every provider is answered here, for $0.
 *
 * STUDIO_TEST_MODE=1 is `mock`, whatever PROVIDER_MODE says.
 *
 * LIVE_ROUTE_ALLOWLIST is a list with commas: `runway`, `fal:bytedance/seedance-2.5/*`, `gemini:veo-3.1-*`. A model can
 * be named only for fal, gemini and replicate, whose addresses carry it.
 */
const ARGUMENT = '--provider-mode=';
const MODES = ['mock', 'mixed', 'live'];
/** Never a real host: RFC 2606. */
const MOCK_HOST = 'mock.invalid';
/** What the page uses for a key that is missing (src/utils/providerMode.ts). */
const MOCK_KEY = 'mock-key';
const MOCK_ID = /mock-[via]-\d/;

const PROVIDERS = [
  ['fal', /(^|\.)fal\.(run|ai|media)$/],
  ['runway', /^api\.(dev\.)?runwayml\.com$/],
  ['gemini', /^generativelanguage\.googleapis\.com$/],
  ['replicate', /^api\.replicate\.com$/],
  ['byteplus', /^ark\.[\w-]+\.bytepluses\.com$/],
  ['xai', /^api\.x\.ai$/],
  ['elevenlabs', /^api\.elevenlabs\.io$/],
  ['ltx', /^api\.ltx\.video$/],
  ['higgsfield', /^api\.higgsfield\.ai$/],
  ['machgen', /^api\.machgen\.ai$/],
];
const WITH_MODEL = new Set(['fal', 'gemini', 'replicate']);

/** Which provider an address belongs to, and the model it names, if it does. */
const routeOf = (address) => {
  const { hostname, pathname } = new URL(address);
  const provider = PROVIDERS.find(([, host]) => host.test(hostname))?.[0] ?? null;
  // Slashes and dots that are written in another way could name a model other than the one the provider reads.
  let path = '';
  try { path = decodeURIComponent(pathname); } catch { /* not readable: no provider */ }
  if (/%2f|%5c|%25/i.test(pathname) || /(^|\/)\.\.?(\/|$)|\\/.test(path) || !path) return { provider: null, model: null };
  let model = null;
  if (/^(queue\.)?fal\.run$/.test(hostname)) model = path.slice(1).replace(/\/requests\/.*$/, '');
  if (provider === 'gemini') model = /\/models\/([^/:]+)/.exec(path)?.[1] ?? null;
  if (provider === 'replicate') model = /\/models\/([^/]+\/[^/]+)\//.exec(path)?.[1] ?? null;
  return { provider, model };
};

/** Anything that is set and not understood is the safest: a typing mistake must not spend money. */
const readCeiling = (env = {}) => {
  const written = String(env.PROVIDER_MODE ?? '').trim().toLowerCase();
  // Of the plan (section 4): a test run pays nothing, whatever else is set.
  if (!/^(0|false|no|off)?$/i.test(String(env.STUDIO_TEST_MODE ?? '').trim())) return { mode: 'mock', allowed: [], problems: [] };
  const mode = !env.PROVIDER_MODE ? 'live' : MODES.includes(written) ? written : 'mock';
  const problems = env.PROVIDER_MODE && mode !== written ? [`PROVIDER_MODE="${env.PROVIDER_MODE}" is not mock, mixed or live: nothing is sent.`] : [];
  const allowed = [];
  for (const entry of String(env.LIVE_ROUTE_ALLOWLIST ?? '').split(',').map((text) => text.trim()).filter(Boolean)) {
    const [, provider, model = '*'] = /^([a-z]+)(?::([\w./*-]+))?$/i.exec(entry) ?? [];
    const name = provider?.toLowerCase();
    if (!PROVIDERS.some(([known]) => known === name) || (model !== '*' && !WITH_MODEL.has(name))) problems.push(`LIVE_ROUTE_ALLOWLIST: "${entry}" is not a route, so it stays off.`);
    else allowed.push({ provider: name, model });
  }
  return { mode, allowed, problems };
};

/** The app's own choice, never above the ceiling. */
const saferOf = (ceiling, chosen) => (MODES.includes(chosen) && MODES.indexOf(chosen) < MODES.indexOf(ceiling.mode) ? { ...ceiling, mode: chosen } : ceiling);

const matches = (pattern, model) => pattern === '*' || (pattern.endsWith('*') ? model.startsWith(pattern.slice(0, -1)) : model === pattern);

/** Gemini's Omni models are named in the request, not in its address. */
const namesModelInside = (address) => /^https:\/\/generativelanguage\.googleapis\.com\/v1(beta|alpha)?\/interactions(\?|$)/.test(address);

/** Whether a request may go out. `inside`: the model it names itself, where `namesModelInside`. */
const mayLeave = ({ mode, allowed }, address, method = 'GET', inside = null) => {
  if (mode === 'live') return true;
  let url;
  try { url = new URL(address); } catch { return false; }
  if (mode === 'mock' || url.hostname === MOCK_HOST || MOCK_ID.test(address)) return false;
  if (url.hostname === 'api.search.brave.com') return false; // each search is paid
  // Other reading spends nothing: results, prices, the state of work that was sent.
  if (/^(GET|HEAD|OPTIONS)$/i.test(method)) return true;
  const { provider, model = null } = namesModelInside(address) ? { provider: 'gemini', model: inside } : routeOf(address);
  const rules = allowed.filter((rule) => rule.provider === provider);
  // Files go up before the work that names them, to an address without a model.
  if (method === 'POST' && /^rest\.(alpha\.)?fal\.ai$/.test(url.hostname) && url.pathname === '/storage/upload/initiate') return rules.length > 0;
  if (method === 'POST' && provider === 'gemini' && url.pathname === '/upload/v1beta/files') return rules.length > 0;
  return rules.some((rule) => rule.model === '*' || (model !== null && matches(rule.model, model)));
};

/** The routes open in the mixed mode, for the page. */
const liveRoutes = ({ mode, allowed }) => (mode === 'mixed' ? allowed.map(({ provider, model }) => `${provider}:${model}`) : []);

/** For the preload: the mode, and the routes that new work may still go to. */
const modeFromArgv = (argv) => {
  const [mode, ...live] = ((argv ?? []).filter((entry) => String(entry).startsWith(ARGUMENT)).pop()?.slice(ARGUMENT.length) ?? 'live').split(',');
  return { mode, live: live.filter(Boolean) };
};

module.exports = { ARGUMENT, MOCK_HOST, MOCK_KEY, liveRoutes, mayLeave, modeFromArgv, namesModelInside, readCeiling, routeOf, saferOf };
