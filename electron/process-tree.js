// Stop a child process and everything it started.
//
// proc.kill() alone is not enough for the local agents: on Windows an agent started through a
// .cmd shim runs as cmd.exe → node, and killing cmd.exe leaves node running (holding the temp
// working folder, so it cannot be removed); on macOS/Linux an agent may ignore SIGTERM.
// Windows: `taskkill /T /F` ends the whole tree. Elsewhere: SIGTERM, then SIGKILL after graceMs.

const { spawn } = require('child_process');

const hasExited = (proc) => proc.exitCode !== null || proc.signalCode !== null;

/**
 * Resolves once the process has exited, or after `waitMs` even if it has not (never rejects),
 * so callers can go on to clean up.
 */
const stopProcessTree = (proc, { platform = process.platform, graceMs = 3000, waitMs = 8000, spawnFn = spawn } = {}) => new Promise((resolve) => {
  if (!proc || hasExited(proc)) { resolve(); return; }
  let done = false;
  const timers = [];
  const finish = () => {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    resolve();
  };
  proc.once('exit', finish);
  timers.push(setTimeout(finish, waitMs));
  if (platform === 'win32' && proc.pid) {
    try {
      const killer = spawnFn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => { try { proc.kill(); } catch { /* gone */ } });
    } catch {
      try { proc.kill(); } catch { /* gone */ }
    }
    return;
  }
  try { proc.kill('SIGTERM'); } catch { /* gone */ }
  timers.push(setTimeout(() => {
    if (!hasExited(proc)) { try { proc.kill('SIGKILL'); } catch { /* gone */ } }
  }, graceMs));
});

/**
 * Run a short command (a `--version` probe) and resolve with its stdout, or null on failure or
 * timeout. On timeout the whole tree is stopped: execFile's own timeout kills only cmd.exe for a
 * .cmd shim and left the program it started running (review 4, L7).
 */
const runShortCommand = (command, args, { timeoutMs = 8000, shell = false, env = process.env, spawnFn = spawn, stopOptions } = {}) => new Promise((resolve) => {
  let proc;
  try {
    proc = spawnFn(command, args, { shell, env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    resolve(null);
    return;
  }
  let stdout = '';
  let settled = false;
  const settle = (value) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
  const timer = setTimeout(() => {
    settle(null);
    void stopProcessTree(proc, stopOptions);
  }, timeoutMs);
  if (proc.stdout) {
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => { if (stdout.length < 64 * 1024) stdout += chunk; });
  }
  proc.on('error', () => settle(null));
  proc.on('close', (code) => settle(code === 0 ? stdout : null));
});

module.exports = { stopProcessTree, runShortCommand };
