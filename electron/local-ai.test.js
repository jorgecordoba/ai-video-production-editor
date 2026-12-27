const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const Module = require('module');
const { createFileAccess } = require('./file-access');

const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { BrowserWindow: { getAllWindows: () => [] }, dialog: {} } : load(name, ...rest));
const localAi = require('./local-ai');
Module._load = load;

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
    assert.ok(!result.alreadyRunning, location);
  }
  assert.equal(uncaught.mock.callCount(), 0);
});
