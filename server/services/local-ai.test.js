const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { Readable } = require('stream');
const { createFileAccess } = require('./file-access');

const localAi = require('./local-ai');

const setup = (t, networkAllowed = () => true) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'avs-models-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const handlers = {};
  localAi.register({ handle: (name, run) => { handlers[name] = (payload) => run({ sender: null }, payload); } }, { networkAllowed, fileAccess: createFileAccess({ storePath: path.join(home, 'known.json') }), openFolder: () => {} });
  return { home, handlers };
};

test('model files never replace or delete private settings (#20)', { skip: process.platform === 'win32' }, async (t) => {
  const { home, handlers } = setup(t);
  t.mock.method(https, 'get', () => assert.fail('a request was made'));
  fs.mkdirSync(path.join(home, '.docker'));
  fs.mkdirSync(path.join(home, 'models'));
  const secret = path.join(home, '.docker', 'config.json');
  fs.writeFileSync(secret, 'mine');
  fs.symlinkSync(path.join(home, '.docker'), path.join(home, 'models', 'vae'));
  for (const [root, file] of [[home, '.docker/config.json'], [path.join(home, 'models'), 'vae/config.json'], [home, '.bashrc'], [home, 'run.sh']]) {
    assert.equal((await handlers['localModels:download']({ id: file, url: 'https://github.com/x/y/raw/main/config.json', root, relativePath: file, expectedSize: 9 })).ok, false, file);
    await assert.rejects(handlers['localModels:delete']({ root, files: [file] }), undefined, file);
    assert.deepEqual((await handlers['localModels:check']({ root, files: [file] }))[file], { exists: false }, file);
  }
  assert.equal(fs.readFileSync(secret, 'utf8'), 'mine');
  const weights = path.join(home, '.local', 'share', 'ComfyUI', 'a.safetensors'); // a usual place on Linux
  fs.mkdirSync(path.dirname(weights), { recursive: true });
  fs.writeFileSync(weights, 'x');
  assert.equal((await handlers['localModels:check']({ root: path.dirname(weights), files: ['a.safetensors'] }))['a.safetensors'].exists, true);
  await handlers['localModels:delete']({ root: path.dirname(weights), files: ['a.safetensors'] });
  assert.equal(fs.existsSync(weights), false);
});

test('the bridge asks only about addresses it could reach', async (t) => {
  const asked = [];
  const { handlers } = setup(t, async (url) => { asked.push(url); return false; });
  assert.match((await handlers['localAi:request']({ url: 'http://192.168.1.20:11434/api/tags' })).error, /did not allow/);
  assert.match((await handlers['localAi:request']({ url: 'https://example.com/' })).error, /Only local/);
  assert.deepEqual(asked, ['http://192.168.1.20:11434/api/tags']);
});

test('a redirect to an address that is not one, or a private one, ends the download', async (t) => {
  const { home, handlers } = setup(t);
  let location;
  t.mock.method(https, 'get', (_url, _options, done) => {
    setImmediate(done, { statusCode: 302, headers: { location }, resume: () => {} });
    return { on: () => {} };
  });
  const uncaught = t.mock.fn();
  process.on('uncaughtException', uncaught); t.after(() => process.off('uncaughtException', uncaught));
  for (location of ['https://[', 'https://127.0.0.1/a.safetensors']) {
    const run = handlers['localModels:download']({ id: 'm', url: 'https://github.com/x/y/raw/main/a.safetensors', root: home, relativePath: 'a.safetensors' });
    const result = await Promise.race([run, new Promise((resolve) => { setTimeout(resolve, 2000, 'still waiting'); })]);
    assert.equal(result.ok, false, `${location}: ${JSON.stringify(result)}`);
  }
  assert.equal(uncaught.mock.callCount(), 0);
});

test('a file asked for twice is downloaded once, and both wait for it (#110)', async (t) => {
  const { home, handlers } = setup(t);
  const asked = [];
  t.mock.method(https, 'get', (_url, _options, done) => { asked.push(done); return { on: () => {}, destroy: () => {} }; });
  const request = { id: 'twice', url: 'https://github.com/x/y/raw/main/b.safetensors', root: home, relativePath: 'b.safetensors', expectedSize: 3 };
  const results = [handlers['localModels:download'](request), handlers['localModels:download'](request)];
  let early = 0;
  results.forEach((result) => result.then(() => { early += 1; }));
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.deepEqual([asked.length, early], [1, 0]);
  asked[0](Object.assign(Readable.from([Buffer.from('abc')]), { statusCode: 200, headers: { 'content-length': '3' } }));
  const file = path.join(home, 'b.safetensors');
  assert.deepEqual(await Promise.all(results), [{ ok: true, path: file }, { ok: true, path: file }]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'abc');

  const cancelled = handlers['localModels:download']({ ...request, id: 'stop', relativePath: 'c.safetensors' });
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  await handlers['localModels:cancel']({ id: 'stop' });
  asked[1](Object.assign(Readable.from([Buffer.from('abc')]), { statusCode: 200, headers: {} }));
  assert.equal((await cancelled).cancelled, true, 'also before the server answers');
});

test('an answer cut in the middle ends, and one too large does not stop the server (#278)', async (t) => {
  const { handlers } = setup(t);
  const server = http.createServer((request, response) => {
    if (request.url === '/cut') { response.writeHead(200, { 'content-length': '1000' }); response.write('ten bytes!'); setTimeout(() => response.destroy(), 20); return; }
    const block = Buffer.alloc(16 * 1024 * 1024);
    const more = () => { while (!response.destroyed && response.write(block)); };
    response.on('drain', more);
    response.on('error', () => undefined);
    more();
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address();
  const ask = (name) => handlers['localAi:request']({ url: `http://127.0.0.1:${port}/${name}` });
  const [cut, large] = await Promise.all([ask('cut'), ask('large')]);
  assert.equal(cut.ok, false);
  assert.match(large.error, /too large/);
});
