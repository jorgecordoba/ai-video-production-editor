/**
 * Loaded into every test process (scripts/run-tests.mjs, also in CI): a test may only talk to
 * servers it started itself, and only start the programs below. No test may call a provider, paid
 * or not, nor a local agent with the user's sign-in. An attempt is refused, written to
 * TEST_NETWORK_LOG and makes the whole run fail, also when the code under test hides the error.
 *
 * A program that is not Node (ffmpeg) is not watched: that is why only a few are allowed.
 */
const childProcess = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
const { isLoopback, refuseNetwork } = require('./refuse-network.cjs');

let failed = false;
const report = (what) => {
  const line = `${what} (${process.argv[1] || 'node'})`;
  try { fs.appendFileSync(process.env.TEST_NETWORK_LOG, `${line}\n`); } catch { /* run on its own: the exit code tells */ }
  console.error(`# BLOCKED BY THE TESTS: ${line}`);
  process.exitCode = 1;
  if (!failed) process.on('exit', () => { process.exitCode = 1; });
  failed = true;
};

const ownPorts = new Set();
const { listen } = net.Server.prototype;
net.Server.prototype.listen = function watchedListen(...args) {
  this.once('listening', () => {
    const port = this.address()?.port;
    if (!port) return;
    ownPorts.add(port);
    this.once('close', () => ownPorts.delete(port));
  });
  return listen.apply(this, args);
};
refuseNetwork({ allows: (host, port) => isLoopback(host) && ownPorts.has(port), onRefused: report });

const TEMP = os.tmpdir() + path.sep;
/** Also programs the test wrote itself, in the temporary folder of the run. */
const isAllowedProgram = (file) => /^(node|ffmpeg|ffprobe|esbuild|taskkill|definitely-not-a-command-avpe)(\.exe)?$/i.test(path.basename(String(file))) || file === process.execPath
  || path.resolve(String(file)).startsWith(TEMP)
  || (process.platform === 'win32' && /^cmd(\.exe)?$/i.test(path.basename(String(file))));
/** ffmpeg can open addresses by itself. */
const addressIn = (args) => (args || []).find((arg) => /\b(https?|tcp|udp|tls|rtmps?|rtsp|s?ftp|srt):\/\//i.test(String(arg)));
const refusedProgram = (file) => { report(`program ${file}`); return Object.assign(new Error(`The tests may not start ${file}`), { code: 'ERR_TEST_NETWORK' }); };
/** A child started with its own environment would lose the guard. */
const guardedEnv = (env) => (String(env.NODE_OPTIONS).includes('network-guard.cjs') && env.TEST_NETWORK_LOG ? env
  : { ...env, NODE_OPTIONS: `--require ${JSON.stringify(__filename)}`, TEST_NETWORK_LOG: process.env.TEST_NETWORK_LOG ?? '' });

const { spawn } = childProcess.ChildProcess.prototype;
childProcess.ChildProcess.prototype.spawn = function guardedSpawn(options) {
  if (!isAllowedProgram(options.file)) throw refusedProgram(options.file);
  if (/^ff/i.test(path.basename(options.file)) && addressIn(options.args)) throw refusedProgram(`${path.basename(options.file)} ${addressIn(options.args)}`);
  const env = Object.fromEntries((options.envPairs || []).map((pair) => [pair.slice(0, pair.indexOf('=', 1)), pair.slice(pair.indexOf('=', 1) + 1)]));
  return spawn.call(this, { ...options, envPairs: Object.entries(guardedEnv(env)).map(([name, value]) => `${name}=${value}`) });
};
for (const name of ['spawnSync', 'execFileSync']) {
  const original = childProcess[name];
  childProcess[name] = (file, ...rest) => {
    if (!isAllowedProgram(file)) throw refusedProgram(file);
    const args = Array.isArray(rest[0]) ? rest[0] : [];
    const options = (Array.isArray(rest[0]) ? rest[1] : rest[0]) ?? {};
    if (/^ff/i.test(path.basename(String(file))) && addressIn(args)) throw refusedProgram(`${path.basename(file)} ${addressIn(args)}`);
    if (options.shell) throw refusedProgram(`${file} in a shell`);
    return original(file, args, { ...options, env: guardedEnv(options.env ?? process.env) });
  };
}
childProcess.execSync = (command) => { throw refusedProgram(command); };
syncBuiltinESMExports();
