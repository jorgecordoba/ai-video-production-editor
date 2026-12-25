const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { registerLibrary3dIpc, checkUrl } = require('./library-download');

const makeIpc = () => {
  const handlers = new Map();
  return {
    handle: (channel, fn) => handlers.set(channel, fn),
    invoke: (channel, payload) => handlers.get(channel)({}, payload),
  };
};

test('library3d: only public https URLs', () => {
  assert.equal(checkUrl('https://api.polyhaven.com/assets').host, 'api.polyhaven.com');
  for (const bad of ['http://api.polyhaven.com', 'https://localhost/x', 'https://127.0.0.1/x', 'https://192.168.1.2/x', 'https://10.0.0.1/x', 'https://user:pw@example.com/x', 'file:///etc/passwd', 'https://[::1]/x']) {
    assert.throws(() => checkUrl(bad), undefined, bad);
  }
});

test('library3d: requests carry the app User-Agent and only allowed headers', async () => {
  const ipc = makeIpc();
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, status: 200, url, headers: { get: () => '3' }, json: async () => ({ hello: 1 }), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library3d-'));
  registerLibrary3dIpc(ipc, { getPath: () => dir, version: '9.9.9', fetchImpl });
  const json = await ipc.invoke('library3d:fetchJson', { url: 'https://api.polyhaven.com/types', headers: { Authorization: 'Token x', Cookie: 'no' } });
  assert.deepEqual(json, { ok: true, status: 200, data: { hello: 1 } });
  assert.match(seen[0].init.headers['User-Agent'], /^AI-Video-Production-Editor\/9\.9\.9/);
  assert.equal(seen[0].init.headers.Authorization, 'Token x');
  assert.equal(seen[0].init.headers.Cookie, undefined);
  const bytes = await ipc.invoke('library3d:fetchBytes', { url: 'https://dl.polyhaven.org/a.hdr' });
  assert.deepEqual([...bytes.data], [1, 2, 3]);
  const local = await ipc.invoke('library3d:fetchBytes', { url: 'https://localhost/a.hdr' });
  assert.equal(local.ok, false);
  const cache = await ipc.invoke('library3d:cacheDir');
  assert.equal(cache.path, path.join(dir, 'library3d-cache'));
  assert.ok(fs.existsSync(cache.path));
});

test('library3d: a private IPv4 written as IPv6 and carrier addresses are refused (#20)', async () => {
  const ipc = makeIpc();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library3d-'));
  let calls = 0;
  registerLibrary3dIpc(ipc, { getPath: () => dir, version: '1', fetchImpl: async () => { calls += 1; throw new Error('not reached'); } });
  for (const url of ['https://[::ffff:127.0.0.1]/a', 'https://[::]/a', 'https://100.64.0.1/a', 'https://localhost./a', 'https://printer.local./a', 'https://metadata/a', 'https://[fe90::1]/a', 'https://[fd00::1]/a']) {
    const result = await ipc.invoke('library3d:fetchJson', { url }).catch((error) => ({ ok: false, error: error.message }));
    assert.equal(result.ok, false, url);
    assert.match(String(result.error), /private/, url);
  }
  assert.equal(calls, 0);
  await ipc.invoke('library3d:fetchJson', { url: 'https://fc-assets.example.com/a' }).catch(() => undefined);
  assert.equal(calls, 1, 'a public name starting with fc is not an IPv6 address');
});

test('a redirect is checked before it is contacted, and the sign-in stays with its site (#20)', async () => {
  const seen = [];
  const hops = { 'https://a.example/x': 'https://b.example/y', 'https://b.example/y': null, 'https://a.example/lan': 'https://192.168.1.1/admin', 'https://a.example/loop': 'https://a.example/loop' };
  const fetchImpl = async (url, options) => {
    seen.push([url, options.headers.Authorization]);
    const next = hops[url];
    return { status: next ? 302 : 200, ok: !next, headers: new Map(next ? [['location', next]] : []), json: async () => ({ fine: true }) };
  };
  const handlers = {};
  registerLibrary3dIpc({ handle: (name, run) => { handlers[name] = run; } }, { fetchImpl });
  const get = (url) => handlers['library3d:fetchJson'](null, { url, headers: { Authorization: 'Bearer x' } });
  assert.equal((await get('https://a.example/x')).ok, true);
  assert.deepEqual(seen, [['https://a.example/x', 'Bearer x'], ['https://b.example/y', undefined]]);
  assert.match((await get('https://a.example/lan')).error, /private addresses/);
  assert.ok(!seen.some(([url]) => url.includes('192.168')));
  assert.match((await get('https://a.example/loop')).error, /redirects/);
});
