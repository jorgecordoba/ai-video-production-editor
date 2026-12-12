// Stop a child process and everything it started.
//
// proc.kill() alone is not enough for the local agents: on Windows an agent started through a
// .cmd shim runs as cmd.exe → node, and killing cmd.exe leaves node running (holding the temp
// working folder, so it cannot be removed); on macOS/Linux an agent may ignore SIGTERM.
// Windows: `taskkill /T /F` ends the whole tree. Elsewhere: stdin is closed (codex-acp shuts its
// app-server down on that, and has no SIGTERM handler), then SIGTERM and, after graceMs, SIGKILL go
// to the process group, so the processes it started get them too (review 5, R5-5). That needs the
// child spawned as a group leader: see treeSpawnOptions.

const { spawn } = require('child_process');

const hasExited = (proc) => proc.exitCode !== null || proc.signalCode !== null;

/** Spawn options for a child stopped with stopProcessTree: its own process group outside Windows. */
const treeSpawnOptions = (platform = process.platform) => (platform === 'win32' ? {} : { detached: true });

/** Signal the child's process group; when it is not a group leader, the child alone. */
const signalGroup = (proc, signal, killFn) => {
  try {
    killFn(-proc.pid, signal);
  } catch {
    try { proc.kill(signal); } catch { /* gone */ }
  }
};

/**
 * Resolves once the process has exited, or after `waitMs` even if it has not (never rejects),
 * so callers can go on to clean up.
 */
const stopProcessTree = (proc, { platform = process.platform, graceMs = 3000, waitMs = 8000, spawnFn = spawn, killFn = process.kill.bind(process) } = {}) => new Promise((resolve) => {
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
  try { if (proc.stdin && !proc.stdin.destroyed) proc.stdin.end(); } catch { /* closed */ }
  if (!proc.pid) {
    try { proc.kill('SIGTERM'); } catch { /* gone */ }
  } else {
    signalGroup(proc, 'SIGTERM', killFn);
  }
  timers.push(setTimeout(() => {
    if (!hasExited(proc)) {
      if (proc.pid) signalGroup(proc, 'SIGKILL', killFn);
      else { try { proc.kill('SIGKILL'); } catch { /* gone */ } }
    }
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
    proc = spawnFn(command, args, { shell, env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], ...treeSpawnOptions() });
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

module.exports = { stopProcessTree, runShortCommand, treeSpawnOptions };
