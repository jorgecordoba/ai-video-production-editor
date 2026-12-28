/**
 * Loaded before the desktop app in the E2E tests: it may reach nothing, not even other programs of
 * this computer (a real ComfyUI or Ollama), except the ports in E2E_PORTS. What it tries is refused
 * and written to E2E_BLOCKED_LOG, and the test fails for it.
 * The provider price pages read on every start get an empty answer: nothing is sent.
 * A test that answers a provider itself (page.route) names it in E2E_FAKES. Its requests pass here, and
 * one the test does not answer finds no address (lib.mjs) and is written down.
 * A test names a file of the app that cannot be read in globalThis.e2eMissingFile.
 * The local server (E2E_BROWSER) loads it too: there, only what Node does is watched, and lib.mjs watches the page.
 * With E2E_ANSWERS_ITSELF the app answers https itself (its mock mode). Chromium shows those requests here too, so
 * they pass, and one that is really sent finds no address and is written down.
 */
const fs = require('node:fs');
const { PRICE_PAGES } = require('../../electron/price-pages.js');
const { isLoopback, refuseNetwork } = require('../support/refuse-network.cjs');

const PORTS = new Set((process.env.E2E_PORTS || '').split(',').filter(Boolean).map(Number));
const FAKES = new Set((process.env.E2E_FAKES || '').split(',').filter(Boolean));
const ANSWERS_ITSELF = Boolean(process.env.E2E_ANSWERS_ITSELF);
const allows = (host, port) => isLoopback(host) && PORTS.has(port);
const log = (what) => fs.appendFileSync(process.env.E2E_BLOCKED_LOG, `${what}\n`);

refuseNetwork({ allows, onRefused: (what) => log(`main ${what}`) });

const pages = new Set(Object.values(PRICE_PAGES));
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const onlyReads = !init?.method && !init?.body && Object.keys(init?.headers ?? {}).every((name) => name === 'User-Agent');
  if (typeof input === 'string' && pages.has(input) && onlyReads) return Promise.resolve(new Response('', { status: 503 }));
  return realFetch(input, init);
};

if (process.versions.electron) {
  const { app } = require('electron');
  // Chromium: pages, WebSockets, net.fetch. lib.mjs also leads every name nowhere.
  // A session keeps one listener per event and the app sets its own: these stay, and call it.
  const URLS = { urls: ['file://*/*', 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };
  const watch = (webRequest, event, listener) => {
    const listen = webRequest[event].bind(webRequest);
    let theirs;
    webRequest[event] = (...args) => { theirs = args.at(-1); };
    listen(URLS, (details, callback) => listener(details, callback, (...args) => (theirs ? theirs(...args) : callback?.({}))));
  };
  app.on('session-created', ({ webRequest }) => {
    watch(webRequest, 'onBeforeRequest', (details, callback, next) => {
      const { protocol, hostname, port } = new URL(details.url);
      if (protocol === 'file:' && globalThis.e2eMissingFile && details.url.includes(globalThis.e2eMissingFile)) return callback({ cancel: true });
      if (protocol === 'file:' || (ANSWERS_ITSELF && protocol === 'https:') || FAKES.has(hostname) || allows(hostname, Number(port || (/^(https|wss):$/.test(protocol) ? 443 : 80)))) return next(details, callback);
      log(`page ${details.method} ${details.url}`);
      return callback({ cancel: true });
    });
    watch(webRequest, 'onErrorOccurred', (details, _callback, next) => {
      if (FAKES.has(new URL(details.url).hostname)) log(`page ${details.method} ${details.url} (not answered by the test)`);
      else if (ANSWERS_ITSELF && details.error === 'net::ERR_NAME_NOT_RESOLVED') log(`page ${details.method} ${details.url} (really sent)`);
      next(details);
    });
  });
}
