/**
 * Refuses every connection of this process except the ones `allows(host, port)` accepts, and tells
 * `onRefused` about each. Shared by the unit tests (network-guard.cjs) and the E2E (block-network.cjs).
 *
 * It works below fetch, http, https, http2 and WebSocket: all of them open a net.Socket.
 */
const net = require('node:net');
const dgram = require('node:dgram');
const dns = require('node:dns');
const { syncBuiltinESMExports } = require('node:module');

const isLoopback = (host) => /^(localhost|127(\.\d{1,3}){3}|::1|::ffff:127(\.\d{1,3}){3}|0\.0\.0\.0|::)$/i.test(String(host).replace(/^\[|\]$/g, ''));

const refuseNetwork = ({ allows, onRefused }) => {
  const refuse = (what) => {
    onRefused(what);
    return Object.assign(new Error(`The tests may not use the network: ${what}`), { code: 'ERR_TEST_NETWORK' });
  };

  const { connect } = net.Socket.prototype;
  net.Socket.prototype.connect = function guardedConnect(...args) {
    // net.connect() passes its own arguments already sorted: [options, callback].
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const options = first && typeof first === 'object' ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : undefined };
    const isPipe = Boolean(options.path) || (typeof first === 'string' && Number.isNaN(Number(first)));
    const host = options.host || 'localhost';
    if (isPipe || allows(host, Number(options.port))) return connect.apply(this, args);
    const error = refuse(`${host}:${options.port}`);
    process.nextTick(() => this.destroy(error));
    return this;
  };

  // Nothing here needs UDP, and a DNS server of this computer would pass a question on.
  for (const name of ['send', 'connect']) dgram.Socket.prototype[name] = (...args) => { throw refuse(`udp ${args.find((value) => typeof value === 'string' && net.isIP(value)) ?? 'localhost'}`); };

  // A name asked to a DNS server already leaves the computer. Only `lookup` of an address, or of localhost, asks nobody.
  for (const owner of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
    for (let from = owner; from && from !== Object.prototype; from = Object.getPrototypeOf(from)) {
      for (const name of Object.getOwnPropertyNames(from).filter((key) => /^(lookup|resolve|reverse)/.test(key))) {
        const original = from[name];
        if (typeof original !== 'function' || original.guarded) continue;
        from[name] = function guardedDns(host, ...rest) {
          if (name === 'lookup' && (!host || isLoopback(host) || net.isIP(host))) return original.call(this, host, ...rest);
          const error = refuse(`dns ${host}`);
          const callback = rest.find((value) => typeof value === 'function');
          if (!callback) return Promise.reject(error);
          process.nextTick(callback, error);
          return undefined;
        };
        from[name].guarded = true;
      }
    }
  }
  syncBuiltinESMExports();
};

module.exports = { isLoopback, refuseNetwork };
