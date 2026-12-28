/**
 * Loaded before the local server in the E2E tests: it may reach nothing, not even other programs of this computer (a real
 * ComfyUI or Ollama), except the ports in E2E_PORTS. What it tries is refused and written to E2E_BLOCKED_LOG, and the test
 * fails for it. The provider price pages read on every start get an empty answer: nothing is sent. lib.mjs watches the page.
 */
const fs = require('node:fs');
const { PRICE_PAGES } = require('../../server/services/price-pages.js');
const { isLoopback, refuseNetwork } = require('../support/refuse-network.cjs');

const PORTS = new Set((process.env.E2E_PORTS || '').split(',').filter(Boolean).map(Number));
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
