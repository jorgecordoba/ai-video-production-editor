/**
 * Loaded before the desktop app in the E2E tests: it may reach nothing, not even other programs of
 * this computer (a real ComfyUI or Ollama), except the ports in E2E_PORTS. What it tries is refused
 * and written to E2E_BLOCKED_LOG, and the test fails for it.
 * The provider price pages read on every start get an empty answer: nothing is sent.
 */
const fs = require('node:fs');
const net = require('node:net');
const dgram = require('node:dgram');
const dns = require('node:dns');
const { app, session } = require('electron');
const { PRICE_PAGES } = require('../../electron/price-pages.js');

const PORTS = new Set((process.env.E2E_PORTS || '').split(',').filter(Boolean));
const LOCAL = /^(localhost|127\.0\.0\.1|::1)$/;
const log = (what) => fs.appendFileSync(process.env.E2E_BLOCKED_LOG, `${what}\n`);
const refused = (what) => { log(`main ${what}`); return Object.assign(new Error(`Blocked by the E2E tests: ${what}`), { code: 'ERR_TEST_NETWORK' }); };

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guarded(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = first && typeof first === 'object' ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
  const isPipe = Boolean(options.path) || (typeof first === 'string' && Number.isNaN(Number(first)));
  const host = options.host || 'localhost';
  if (isPipe || (LOCAL.test(host) && PORTS.has(String(options.port)))) return connect.apply(this, args);
  const error = refused(`${host}:${options.port}`);
  process.nextTick(() => this.destroy(error));
  return this;
};
dgram.Socket.prototype.send = () => { throw refused('udp'); };
const lookup = dns.lookup;
dns.lookup = (host, ...rest) => {
  if (LOCAL.test(host) || net.isIP(host)) return lookup(host, ...rest);
  const error = refused(`dns ${host}`);
  process.nextTick(rest.at(-1), error);
  return undefined;
};

const pages = new Set(Object.values(PRICE_PAGES));
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (typeof input === 'string' && pages.has(input) && !init?.method && !init?.body) return Promise.resolve(new Response('', { status: 503 }));
  return realFetch(input, init);
};

// What Chromium could not reach (its names lead nowhere, see lib.mjs): pages, WebSockets, net.fetch.
app.whenReady().then(() => session.defaultSession.webRequest.onErrorOccurred({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, ({ method, url, error }) => {
  if (error !== 'net::ERR_ABORTED') log(`page ${method} ${url}`);
}));
