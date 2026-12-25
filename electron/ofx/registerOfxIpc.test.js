const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { registerOfxIpc } = require('./registerOfxIpc');

const setup = (fileGuard) => {
  const calls = {};
  const handlers = {};
  const client = Object.assign(new EventEmitter(), {
    scanPlugins: async (paths) => { calls.scan = paths; return {}; },
    renderFrame: async (opts) => { calls.render = opts; return { pixels: Buffer.alloc(4) }; },
    bakeVideo: async (opts) => { calls.bake = opts; return {}; },
    dispose() {},
  });
  registerOfxIpc({ handle: (name, run) => { handlers[name] = (payload) => run({ sender: null }, payload); }, removeHandler() {} }, { client, getFfmpegPath: () => '/app/ffmpeg', fileGuard });
  return { calls, handlers };
};

test('the page names no program and no plug-in file (#20)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avs-ofx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { calls, handlers } = setup();
  await handlers['ofx:scan']({ paths: ['/evil'], force: true });
  assert.equal(calls.scan, undefined);
  await handlers['ofx:render']({ pluginId: 'a', bundlePath: '/evil.ofx', pixels: new Uint8Array(4) });
  assert.ok(!('bundlePath' in calls.render));
  const result = await handlers['ofx:bake']({ ffmpegPath: '/evil', colorMatrix: 'bt709,movie=http://10.0.0.1/', preset: 'x', fps: 24, codec: 'evil', bundlePath: '/evil.ofx', input: '/a.mov', output: path.join(dir, 'b.mov'), chain: [{ pluginId: 'a', params: { x: 1 }, bundlePath: '/evil.ofx' }] });
  assert.equal(result.ok, true);
  assert.equal(calls.bake.ffmpegPath, '/app/ffmpeg');
  assert.deepEqual(Object.keys(calls.bake).sort(), ['chain', 'ffmpegPath', 'fps', 'input', 'output']);
  assert.deepEqual(calls.bake.chain, [{ pluginId: 'a', params: { x: 1 } }]);
});

test('a bake checks its files, and replaces a link instead of writing through it', { skip: process.platform === 'win32' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avs-ofx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const guard = { assertReadable: (file) => { if (/private/.test(file)) throw new Error('refused'); }, assertWritable: () => {} };
  const { calls, handlers } = setup(guard);
  for (const files of [{ input: '/private/a.mov', output: '/x/b.mov' }, { input: '/a.mov', output: '/private/b.mov' }, { input: '/a.mov', output: '/x/.bashrc' }, { input: '/a.mov' }]) {
    assert.equal((await handlers['ofx:bake']({ ...files, chain: [] })).ok, false);
  }
  assert.equal(calls.bake, undefined);
  const target = path.join(dir, 'notes.txt');
  const output = path.join(dir, 'b.mov');
  fs.writeFileSync(target, 'mine');
  fs.symlinkSync(target, output);
  assert.equal((await handlers['ofx:bake']({ input: '/a.mov', output, chain: [] })).ok, true);
  assert.ok(!fs.existsSync(output) && fs.readFileSync(target, 'utf8') === 'mine');
});
