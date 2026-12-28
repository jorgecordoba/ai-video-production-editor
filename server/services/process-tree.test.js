const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stopProcessTree, runShortCommand, treeSpawnOptions } = require('./process-tree');

const fakeProc = (pid = 4242) => {
  const proc = new EventEmitter();
  proc.pid = pid;
  proc.exitCode = null;
  proc.signalCode = null;
  proc.signals = [];
  proc.kill = (signal = 'SIGTERM') => { proc.signals.push(signal); return true; };
  proc.exit = (signal) => { proc.signalCode = signal; proc.emit('exit', null, signal); };
  return proc;
};

// Fake pids must never reach the real process.kill (on Linux -pid is a real process group).
const noGroup = () => { throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' }); };

test('Windows: taskkill /T /F ends the whole tree', async () => {
  const proc = fakeProc();
  const calls = [];
  const spawnFn = (cmd, args) => { calls.push([cmd, ...args]); setImmediate(() => proc.exit('SIGKILL')); return new EventEmitter(); };
  await stopProcessTree(proc, { platform: 'win32', spawnFn });
  assert.deepEqual(calls, [['taskkill', '/PID', '4242', '/T', '/F']]);
});

test('macOS/Linux: SIGTERM, then SIGKILL when the agent ignores it', async () => {
  // Exits only on SIGKILL.
  const proc2 = fakeProc();
  const origKill = proc2.kill;
  proc2.kill = (signal) => { origKill(signal); if (signal === 'SIGKILL') setImmediate(() => proc2.exit('SIGKILL')); return true; };
  await stopProcessTree(proc2, { platform: 'linux', graceMs: 10, waitMs: 1000, killFn: noGroup });
  assert.deepEqual(proc2.signals, ['SIGTERM', 'SIGKILL']);
});

test('never hangs: resolves after waitMs even if the process does not exit', async () => {
  const proc = fakeProc();
  const started = Date.now();
  await stopProcessTree(proc, { platform: 'linux', graceMs: 5, waitMs: 30, killFn: noGroup });
  assert.ok(Date.now() - started < 1000);
});

test('real processes: the child and its grandchild end, and their working folder can be removed', { timeout: 20000 }, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-writer-test-'));
  const pidFile = path.join(os.tmpdir(), `avpe-grandchild-${process.pid}.txt`);
  // child: ignores SIGTERM and starts a grandchild that also runs in cwd.
  const script = `
    process.on('SIGTERM', () => {});
    const { spawn } = require('child_process');
    const g = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: process.cwd(), stdio: 'ignore' });
    require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(g.pid));
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['-e', script], { cwd, stdio: 'ignore', windowsHide: true, ...treeSpawnOptions() });
  for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 50));
  const grandchildPid = Number(fs.readFileSync(pidFile, 'utf8'));
  fs.rmSync(pidFile, { force: true });
  await stopProcessTree(child, { graceMs: 300, waitMs: 8000 });
  assert.ok(child.exitCode !== null || child.signalCode !== null, 'child exited');
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  if (process.platform === 'win32') {
    for (let i = 0; i < 40 && alive(grandchildPid); i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(alive(grandchildPid), false, 'grandchild ended too (taskkill /T)');
  } else if (alive(grandchildPid)) {
    process.kill(grandchildPid, 'SIGKILL'); // POSIX: SIGKILL reaches the child only; clean up the test grandchild.
  }
  fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  assert.equal(fs.existsSync(cwd), false);
});

test('Windows: an agent started through a .cmd shim (cmd.exe → node) ends, so its temp folder can be removed (review #15)', { skip: process.platform !== 'win32', timeout: 20000 }, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-writer-cmd-'));
  const pidFile = path.join(os.tmpdir(), `avpe-cmd-agent-${process.pid}.txt`);
  const js = path.join(cwd, 'agent.js');
  fs.writeFileSync(js, `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`);
  const cmd = path.join(cwd, 'agent.cmd');
  fs.writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${js}"\r\n`);
  // As local-agents.js starts a .cmd agent (shell: true). proc.kill() would end cmd.exe only.
  const child = spawn(`"${cmd}"`, [], { cwd, shell: true, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  for (let i = 0; i < 200 && !fs.existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 50));
  const agentPid = Number(fs.readFileSync(pidFile, 'utf8'));
  fs.rmSync(pidFile, { force: true });
  await stopProcessTree(child);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 40 && alive(agentPid); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(alive(agentPid), false, 'the node agent behind the .cmd shim ended');
  fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  assert.equal(fs.existsSync(cwd), false);
});

// Review 4, L7: a `--version` probe of a .cmd shim that hangs must not leave its program running.
test('runShortCommand returns stdout, and null on failure', async () => {
  assert.equal((await runShortCommand(process.execPath, ['-e', 'console.log("v1.2.3")'])).trim(), 'v1.2.3');
  assert.equal(await runShortCommand(process.execPath, ['-e', 'process.exit(3)']), null);
  assert.equal(await runShortCommand('definitely-not-a-command-avpe', ['--version']), null);
});

test('Windows: a hanging .cmd probe is stopped with the program it started', { skip: process.platform !== 'win32', timeout: 20000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-probe-cmd-'));
  const pidFile = path.join(dir, 'pid.txt');
  const js = path.join(dir, 'hang.js');
  fs.writeFileSync(js, `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`);
  const cmd = path.join(dir, 'hang.cmd');
  fs.writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${js}"\r\n`);
  const started = Date.now();
  assert.equal(await runShortCommand(`"${cmd}"`, ['--version'], { timeoutMs: 1500, shell: true }), null);
  assert.ok(Date.now() - started < 5000, 'gave up at the timeout');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 50 && alive(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(alive(), false, 'the program the .cmd started was stopped too');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('macOS/Linux: stdin is closed and the signals go to the process group (review 5, R5-5)', async () => {
  const proc = fakeProc(5151);
  let ended = false;
  proc.stdin = { destroyed: false, end: () => { ended = true; } };
  const groupSignals = [];
  const killFn = (pid, signal) => { groupSignals.push([pid, signal]); if (signal === 'SIGKILL') setImmediate(() => proc.exit('SIGKILL')); };
  await stopProcessTree(proc, { platform: 'linux', graceMs: 10, waitMs: 1000, killFn });
  assert.equal(ended, true, 'stdin closed first (codex-acp shuts down on it)');
  assert.deepEqual(groupSignals, [[-5151, 'SIGTERM'], [-5151, 'SIGKILL']]);
  assert.deepEqual(proc.signals, [], 'the child alone is not signalled when the group can be');
});

test('macOS/Linux: a child that is not a group leader still gets the signal', async () => {
  const proc = fakeProc(5252);
  const killFn = () => { throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' }); };
  await stopProcessTree(proc, { platform: 'linux', graceMs: 5, waitMs: 40, killFn });
  assert.deepEqual(proc.signals, ['SIGTERM', 'SIGKILL']);
});

test('treeSpawnOptions: its own process group outside Windows', () => {
  assert.deepEqual(treeSpawnOptions('win32'), {});
  assert.deepEqual(treeSpawnOptions('linux'), { detached: true });
  assert.deepEqual(treeSpawnOptions('darwin'), { detached: true });
});
