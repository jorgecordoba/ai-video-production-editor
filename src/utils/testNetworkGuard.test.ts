import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
// @ts-expect-error a plain script, shared with scripts/run-tests.mjs
import { networkAttempts, testNetworkEnv } from '../../tests/support/test-network.mjs';

const run = (code: string) => {
  const env = testNetworkEnv();
  const { status } = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  return { status, attempts: networkAttempts(env).map((line: string) => line.replace(/ \(.*/, '')) };
};

test('a test that calls outside fails the run, also when the code hides the error (#94)', () => {
  const quiet = "const quiet = async (call) => { try { await call(); } catch {} };";
  const calls: Array<[string, string]> = [
    ["await quiet(() => fetch('https://api.example.com/v1/paid', { method: 'POST' }));", 'api.example.com:443'],
    ["await quiet(() => fetch('http://203.0.113.4:8080/'));", '203.0.113.4:8080'],
    ["const { get } = await import('node:https'); await new Promise((done) => get('https://api.example.com/').on('error', done));", 'api.example.com:443'],
    ["const { connect } = await import('node:net'); await new Promise((done) => connect(443, 'api.example.com').on('error', done));", 'api.example.com:443'],
    ["const dns = await import('node:dns/promises'); await quiet(() => dns.resolve4('api.example.com'));", 'dns api.example.com'],
    ["const { createSocket } = await import('node:dgram'); const socket = createSocket('udp4'); await quiet(() => socket.send('x', 53, '203.0.113.4')); socket.close();", 'udp 203.0.113.4'],
    ["const dns = await import('node:dns'); await quiet(() => dns.promises.reverse('203.0.113.4'));", 'dns 203.0.113.4'],
    ["const dns = await import('node:dns'); await quiet(() => new dns.promises.Resolver().resolve4('api.example.com'));", 'dns api.example.com'],
    ["const { Resolver } = await import('node:dns'); await new Promise((done) => new Resolver().resolve4('api.example.com', done));", 'dns api.example.com'],
    ["const { createSocket } = await import('node:dgram'); const socket = createSocket('udp4'); await quiet(() => socket.connect(53, '203.0.113.4')); socket.close();", 'udp 203.0.113.4'],
    ["const dns = await import('node:dns'); await quiet(() => dns.promises.reverse('127.0.0.1'));", 'dns 127.0.0.1'],
    ["const { createSocket } = await import('node:dgram'); const socket = createSocket('udp4'); await quiet(() => socket.send('x', 53, '127.0.0.1')); socket.close();", 'udp 127.0.0.1'],
    // Another program of this computer, for example a real ComfyUI.
    ["await quiet(() => fetch('http://127.0.0.1:8188/prompt', { method: 'POST' }));", '127.0.0.1:8188'],
    // The local agents, with the user's sign-in.
    ["const { spawn } = await import('node:child_process'); await quiet(() => spawn('claude', ['-p', 'hello']));", 'program claude'],
    ["const { spawnSync } = await import('node:child_process'); await quiet(() => spawnSync('ffmpeg', ['-i', 'https://api.example.com/a.mp4']));", 'program ffmpeg https://api.example.com/a.mp4'],
    ["const { execFile } = await import('node:child_process'); await quiet(() => execFile('ffprobe', ['https://api.example.com/a.mp4']));", 'program ffprobe https://api.example.com/a.mp4'],
    ["const { execSync } = await import('node:child_process'); await quiet(() => execSync('codex exec hello'));", 'program codex exec hello'],
    ["const { spawn } = await import('node:child_process'); await new Promise((done) => spawn(process.execPath, ['-e', \"fetch('https://child.example.com/').catch(() => {})\"], { env: {} }).on('exit', done));", 'child.example.com:443'],
    ["const { spawnSync } = await import('node:child_process'); spawnSync(process.execPath, ['-e', \"fetch('https://child.example.com/').catch(() => {})\"], { env: {} });", 'child.example.com:443'],
    ["const { spawnSync } = await import('node:child_process'); spawnSync(process.execPath, ['-e', \"fetch('https://child.example.com/').catch(() => {})\"]);", 'child.example.com:443'],
  ];
  for (const [code, attempt] of calls) assert.deepEqual(run(`${quiet}\n${code}`).attempts, [attempt], code);
  assert.equal(run(`${quiet}\n${calls[0][0]}\nprocess.exitCode = 0;`).status, 1);
});

test('a test may talk to a server it started itself', () => {
  const { status, attempts } = run("const { createServer } = await import('node:http'); const server = createServer((_, res) => res.end('ok')); await new Promise((done) => server.listen(0, '127.0.0.1', done)); const { port } = server.address(); for (const host of ['127.0.0.1', 'localhost']) if (await (await fetch(`http://${host}:${port}/`)).text() !== 'ok') process.exit(2); server.close();");
  assert.deepEqual([status, attempts], [0, []]);
});

test('a test run does not see the keys, the home or the proxy of the user', () => {
  const env = testNetworkEnv({ PATH: '/bin', HOME: '/home/someone', GEMINI_API_KEY: 'made-up', FAL_KEY: 'made-up', RUNWAYML_API_SECRET: 'made-up', GITHUB_TOKEN: 'made-up', CODEX_HOME: '/home/someone/.codex', CLAUDE_CONFIG_DIR: '/home/someone/.claude', AWS_PROFILE: 'someone', https_proxy: 'http://127.0.0.1:1', NODE_USE_ENV_PROXY: '1' });
  networkAttempts(env);
  assert.deepEqual(Object.keys(env).sort(), ['APPDATA', 'HOME', 'LOCALAPPDATA', 'NODE_OPTIONS', 'PATH', 'TEMP', 'TEST_NETWORK_LOG', 'TMP', 'TMPDIR', 'USERPROFILE']);
  assert.notEqual(env.HOME, '/home/someone');
});
