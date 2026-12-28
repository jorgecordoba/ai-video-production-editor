const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createProgramConsent, createNetworkGate, createFileConsent } = require('./consent');
const { createFileAccess } = require('./file-access');

const store = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avs-consent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'allowed.json');
};

test('a program runs only after a yes, remembered for exactly that text (#20)', async (t) => {
  const storePath = store(t);
  const asked = [];
  const make = (answer) => createProgramConsent({ storePath, ask: async (what) => { asked.push(what); return answer; } });
  const command = [['Command', 'python main.py'], ['Folder', '/comfy']];
  await assert.rejects(make(false)('ComfyUI', command), /did not allow/);
  assert.ok(!fs.existsSync(storePath), 'a no is not kept');
  const allow = make(true);
  await allow('ComfyUI', command);
  await allow('ComfyUI', command);
  assert.equal(asked.length, 2, 'not asked again after a yes');
  assert.deepEqual(asked[1], { kind: 'ComfyUI', lines: command });
  const later = make(false);
  await later('ComfyUI', command); // after a restart
  for (const other of [[['Command', 'python main.py; rm x'], command[1]], [command[0], ['Folder', '/other']]]) await assert.rejects(later('ComfyUI', other), /did not allow/);
  await assert.rejects(later('Other', command), /did not allow/);
});

test('text the dialog cannot show as it is never gets asked', async (t) => {
  const allow = createProgramConsent({ storePath: store(t), ask: async () => assert.fail('asked') });
  for (const text of ['python main.py\nrm x', 'a\u202Eb', 'a\u200Bb', 'a\0b', 'a\u2028b', 'a\u3164b', 'a\u034Fb', 'a\uFE0Fb', 'a\u00A0b', `python main.py${' '.repeat(50)}; rm x`]) await assert.rejects(allow('ComfyUI', [['Command', text]]), /invisible/);
  await assert.rejects(allow('ComfyUI', [['Command', `python ${'x '.repeat(400)}; rm x`]]), /longer than/);
});

test('questions come one at a time, and the same one only once', async (t) => {
  const answers = [];
  const allow = createProgramConsent({ storePath: store(t), ask: ({ kind }) => new Promise((resolve) => answers.push([kind, resolve])) });
  const first = [allow('A', []), allow('A', []), allow('B', [])];
  await new Promise(setImmediate);
  assert.deepEqual(answers.map(([kind]) => kind), ['A']);
  answers[0][1](true);
  await Promise.all(first.slice(0, 2));
  await new Promise(setImmediate);
  assert.deepEqual(answers.map(([kind]) => kind), ['A', 'B']);
  answers[1][1](true);
  await first[2];
});

test('a computer on the network is asked about once; the internet and this computer never (#20)', async (t) => {
  const storePath = store(t);
  const asked = [];
  const access = createFileAccess({ storePath, platform: 'linux' });
  const gate = createNetworkGate({ unknownHost: access.unknownNetworkHost, trust: (hosts) => access.trust(hosts, { web: true }), ask: async (host) => { asked.push(host); return host !== 'router'; } });
  for (const url of ['https://api.runwayml.com/v1', 'wss://a.fal.run/x', 'http://127.0.0.1:8188/ws', 'http://localhost:5173/', 'ws://[::1]:1/']) assert.equal(gate(url), true, url);
  assert.deepEqual(await Promise.all([gate('http://192.168.1.20:8188/a'), gate('ws://192.168.1.20:8188/ws')]), [true, true]);
  assert.equal(gate('http://192.168.1.20/again'), true);
  assert.equal(await gate('http://router/admin'), false);
  assert.equal(gate('http://router./admin'), false, 'a no lasts until the restart');
  assert.equal(await gate('http://3232235777/'), true, 'an address written as a number is read as the browser does');
  assert.deepEqual(asked, ['192.168.1.20', 'router', '192.168.1.1']);
  assert.deepEqual(JSON.parse(fs.readFileSync(storePath, 'utf8')), ['web:192.168.1.20', 'web:192.168.1.1']);
  assert.equal(await gate('http://[::ffff:192.168.1.20]/'), true, 'the same computer in another spelling');
  assert.equal(gate('https://[2606:4700::1111]/'), true, 'a public IPv6 address');
  assert.equal(asked.length, 3);
  const windows = createFileAccess({ storePath, platform: 'win32' });
  assert.deepEqual(windows.unknownComputers(['http://192.168.1.20/a.png', 'file://192.168.1.20/share/a.png']), ['192.168.1.20'], 'its shared folders are asked about apart');
  assert.deepEqual(windows.unknownComputers(['http://192.168.1.20/a.png']), []);
});

test('a computer allowed while another question was open is not asked about again', async () => {
  const known = new Set();
  let answer;
  const asked = [];
  const gate = createNetworkGate({ unknownHost: (url) => (known.has(url) ? '' : url), trust: () => {}, ask: (host) => { asked.push(host); return new Promise((resolve) => { answer = resolve; }); } });
  const results = [gate('a'), gate('b')];
  await new Promise(setImmediate);
  known.add('b');
  answer(false);
  assert.deepEqual(await Promise.all(results), [false, true]);
  assert.deepEqual(asked, ['a']);
});

test('a no to the files of a project is the answer to the same ones, not another refusal (#83)', async () => {
  let asked = 0;
  let answer = false;
  const consent = createFileConsent({ isOpened: () => false, ask: async () => { asked += 1; return answer; } });
  const files = (...names) => names.map((name) => ({ path: `/x/${name}`, real: `/x/${name}` }));
  for (let time = 0; time < 8; time += 1) await assert.rejects(consent(files('a', 'b'), { inParts: true }), /did not allow|already said no/);
  assert.equal(asked, 1);
  answer = true;
  await consent(files('a', 'b', 'c'), { inParts: true });
  assert.equal(asked, 2, 'other files are another question');
  // One that an agent names is asked about again: the user may have told it to.
  answer = false;
  for (let time = 0; time < 2; time += 1) await assert.rejects(consent(files('z'), {}), /did not allow/);
  assert.equal(asked, 4);
});

test('after five refusals nothing else is asked', async () => {
  let asked = 0;
  const gate = createNetworkGate({ unknownHost: (url) => url, trust: () => assert.fail(), ask: async () => { asked += 1; return false; } });
  for (let i = 0; i < 8; i += 1) assert.equal(await gate(`h${i}`), false);
  assert.equal(asked, 5);
  const broken = createNetworkGate({ unknownHost: (url) => url, trust: () => {}, ask: async () => { throw new Error('no window'); } });
  assert.equal(await broken('h'), false, 'no answer is a no');
});
