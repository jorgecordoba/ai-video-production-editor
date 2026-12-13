// Script-writing turns with Codex are text-only helper turns, but codex-acp starts them as normal,
// persisted Codex threads (it passes no `ephemeral` flag and has no option for it). Each turn left
// the prompt and the reply under ~/.codex/sessions and in `codex resume`. After the turn, ask a
// short-lived `codex app-server` (the user's own CLI and login; no token is read) to delete that
// one thread with `thread/delete` (review 5, R5-5). A failure only leaves the thread in place.
const { spawn } = require('child_process');
const agentUtils = require('./agent-utils');
const { treeSpawnOptions, stopProcessTree } = require('./process-tree');

const DELETE_TIMEOUT_MS = 20000;

/**
 * Delete one Codex thread. Resolves 'deleted', 'missing' (nothing was saved for it) or 'failed';
 * never rejects. `spawnFn`/`stopFn` are injectable for tests.
 */
const deleteCodexThread = ({ binary, threadId, env = process.env, timeoutMs = DELETE_TIMEOUT_MS, spawnFn = spawn, stopFn = stopProcessTree }) => new Promise((resolve) => {
  if (!binary || !threadId) { resolve('failed'); return; }
  const shell = agentUtils.needsShell(binary);
  let child;
  try {
    child = spawnFn(shell ? `"${binary}"` : binary, ['app-server'], { shell, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, ...treeSpawnOptions() });
  } catch {
    resolve('failed');
    return;
  }
  let done = false;
  const finish = (outcome) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    Promise.resolve().then(() => stopFn(child)).catch(() => undefined).then(() => resolve(outcome));
  };
  const timer = setTimeout(() => finish('failed'), timeoutMs);
  const send = (message) => { try { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); } catch { finish('failed'); } };
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (message.id === 1) {
        if (message.error) { finish('failed'); return; }
        send({ method: 'initialized' });
        send({ id: 2, method: 'thread/delete', params: { threadId } });
      } else if (message.id === 2) {
        if (!message.error) finish('deleted');
        else finish(/no rollout found|not found/i.test(String(message.error.message || '')) ? 'missing' : 'failed');
      }
    }
  });
  child.on('error', () => finish('failed'));
  child.on('exit', () => finish('failed'));
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'ai-video-studio-cleanup', version: '1.0.0' } } });
});

module.exports = { deleteCodexThread };
