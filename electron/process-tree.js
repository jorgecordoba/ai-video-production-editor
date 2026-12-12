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

module.exports = { stopProcessTree };
