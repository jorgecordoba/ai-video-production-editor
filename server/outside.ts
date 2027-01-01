/** Requests that leave this computer (#119). Never to it nor to its network: the name is looked up once, and that address is the one used. */
import { lookup as systemLookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { Agent, request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import { isPublicHttpsUrl } from '../src/utils/publicUrl.ts';
import { Refused } from './guards.ts';

/** Some work is answered only when it is done. */
const QUIET_MS = 20 * 60_000;
const MOST_HOPS = 5;
/** No connection was made, if there was none yet: Linux says EHOSTUNREACH also of one that was lost. */
const NEVER_LEFT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH']);
const NO_BODY = new Set([204, 205, 304]);

const notPublic = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) notPublic.addSubnet(net, bits, 'ipv4');
const globalSix = new BlockList();
globalSix.addSubnet('2000::', 3, 'ipv6');
/** Addresses of version 6 that carry one of version 4, and those of examples. */
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) notPublic.addSubnet(net, bits, 'ipv6');
export const isPublicAddress = (address: string) => (isIP(address) === 4 ? !notPublic.check(address) : isIP(address) === 6 && globalSix.check(address, 'ipv6') && !notPublic.check(address, 'ipv6'));

/** A name of the internet that leads to this computer or its network is refused before anything is sent. */
export const publicLookup = (lookup: typeof systemLookup = systemLookup): LookupFunction => (name, options, done) => {
  lookup(name, { ...options, all: true }, (error, found) => {
    if (error) return done(error, []);
    if (!found.length || found.some(({ address }) => !isPublicAddress(address))) return done(Object.assign(new Error(`${name} leads to a private address.`), { code: 'EPRIVATE' }), []);
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
};

const reading = new Agent({ keepAlive: true, maxSockets: 32, lookup: publicLookup() } as ConstructorParameters<typeof Agent>[0]);
/** A connection that was left open can be closed by the other end just as work is sent: nobody would know whether it arrived. */
const working = new Agent({ keepAlive: false, lookup: publicLookup() } as ConstructorParameters<typeof Agent>[0]);

type Sent = { url: URL; method: string; headers: Record<string, string>; body?: Uint8Array; signal?: AbortSignal };
export type SendOnce = (sent: Sent) => Promise<Response>;

const sendWith = (isLocal: boolean): SendOnce => ({ url, method, headers, body, signal }) => new Promise((resolve, reject) => {
  const isReading = method === 'GET' || method === 'HEAD';
  const start = url.protocol === 'http:' ? httpRequest : httpsRequest;
  const sent = start(url, { method, signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; studio-server)', ...headers, ...(body || !isReading ? { 'content-length': String(body?.length ?? 0) } : {}) }, ...(isLocal ? {} : { agent: isReading ? reading : working }) }, (answer) => {
    const status = answer.statusCode ?? 502;
    if (status < 200 || status > 599) { answer.destroy(); return reject(new Error(`The answer has no usable status (${status}).`)); }
    const given = new Headers();
    for (let index = 0; index < answer.rawHeaders.length; index += 2) try { given.append(answer.rawHeaders[index], answer.rawHeaders[index + 1]); } catch { /* not a header */ }
    const isEmpty = method === 'HEAD' || NO_BODY.has(status);
    if (isEmpty) answer.resume();
    return resolve(new Response(isEmpty ? null : Readable.toWeb(answer) as ReadableStream, { status, statusText: (answer.statusMessage ?? '').replace(/[^\x20-\x7e]/g, ''), headers: given }));
  });
  let wasConnected = false;
  sent.once('socket', (socket) => { if (!socket.connecting) wasConnected = true; else socket.once('connect', () => { wasConnected = true; }); });
  sent.setTimeout(QUIET_MS, () => sent.destroy(new Error('It did not answer in time.')));
  sent.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPRIVATE') return reject(new Refused(400, 'This address leads to this computer or its network.'));
    // Work that never left is no lost answer. What only reads is asked again by the page.
    if (!isReading && !wasConnected && NEVER_LEFT.has(error.code ?? '')) return reject(new Refused(400, `${url.hostname} could not be reached. Check your connection.`));
    return reject(error);
  });
  // Such as an answer that changes the protocol (101): there is no error, and this would wait for ever (#270).
  sent.on('close', () => reject(new Error(`${url.hostname} closed the connection without an answer.`)));
  sent.end(body);
});

/** To the internet, for the mode of the app (mock-gate.js). `change` puts the keys in, after everything was decided. */
export const createOutside = (change: (url: URL, headers: Record<string, string>) => { url: URL; headers: Record<string, string> }, sendOnce: SendOnce = sendWith(false)) => async (request: Request): Promise<Response> => {
  const isReading = request.method === 'GET' || request.method === 'HEAD';
  const body = request.body ? new Uint8Array(await request.arrayBuffer()) : undefined;
  let url = new URL(request.url);
  let headers = Object.fromEntries(request.headers);
  for (let hop = 0; ; hop += 1) {
    if (!isPublicHttpsUrl(url.href)) throw new Refused(400, 'This address leads to this computer or its network, or is not https.');
    const ready = hop ? { url, headers } : change(url, headers);
    const answer = await sendOnce({ ...ready, method: request.method, body, signal: request.signal });
    const to = [301, 302, 303, 307, 308].includes(answer.status) ? answer.headers.get('location') : null;
    if (!to) return Object.defineProperty(answer, 'url', { value: url.href });
    await answer.body?.cancel();
    // Work is not sent again to another place; and the key goes only to the first one.
    if (!isReading || request.redirect === 'error' || hop === MOST_HOPS) throw new Error(`${url.hostname} sent the request on to another address, and that was not followed.`);
    url = new URL(to, url);
    headers = Object.fromEntries(Object.entries(headers).filter(([name]) => ['accept', 'range'].includes(name)));
  }
};

/** To a program of this computer or its network, which the caller has checked. It is not followed anywhere else. */
export const sendLocal = sendWith(true);
