// Text-only turns for the Project AI Writer and the app's text steps (agentLlmService.ts).
//
// One short-lived ACP session per request, separate from the assistant chat session in
// local-agents.js so the two never share output or permissions: an empty temp folder as the
// working directory, no studio MCP, no client file access, every permission request rejected,
// and the session switched to the agent's restricted mode. Claude Code also runs without the
// user's settings files, MCP servers or built-in tools; Codex and Antigravity keep their own
// config (see agentUtils.textOnlySessionParams). The agent signs in with its own CLI login; we
// never read or copy its tokens.

const path = require('path');
const fs = require('fs');
const os = require('os');
const { app } = require('electron');
const agentUtils = require('./agent-utils');
const { AGENTS, AcpConnection, findBinary, resolveAdapter, pickCodexPath, list } = require('./local-agents');

const WRITER_TIMEOUT_MS = 15 * 60 * 1000;
/** Starting the agent and opening its session; a hung `agy acp` must not hold a queue slot for 15 min. */
const WRITER_INIT_TIMEOUT_MS = 45 * 1000;
const { TEMP_PREFIX, removeFolder, sweepStaleFolders, leftoverFolders, withTimeout } = require('./writer-temp');

/** Running turns by request id, and their working folders (removed on quit too). */
const activeWrites = new Map();
const activeFolders = new Map();

const writeText = async ({ agent: id, text, requestId }) => {
  const agent = AGENTS[id];
  if (!agent) throw new Error(`Unknown agent: ${id}`);
  if (!text || !String(text).trim()) throw new Error('Nothing to send.');
  const key = requestId || `write-${Date.now()}`;
  if (activeWrites.has(key)) throw new Error('This script request is already running.');
  const binary = findBinary(agent.binary);
  if (!binary) throw new Error(`${agent.label} is not installed (looked for \`${agent.binary}\` on PATH).`);
  let adapter = null;
  if (agent.adapterPackage) {
    adapter = resolveAdapter(agent);
    if (!adapter) throw new Error(`The ACP adapter for ${agent.label} is missing (${agent.adapterPackage}).`);
  }

  // An empty scratch folder as the working directory: there are no project files to look at.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  let output = '';
  let stderrTail = '';
  const connection = new AcpConnection(id, agent, adapter, binary, {
    textOnly: true,
    emit: (event) => {
      if (event.type === 'update' && event.sessionId === connection.sessionId) output += agentUtils.messageChunkText(event.update);
      else if (event.type === 'log' && event.text) stderrTail = agentUtils.appendTail(stderrTail, `${event.text}\n`);
    },
  });
  connection.cancelled = false;
  activeWrites.set(key, connection);
  activeFolders.set(key, cwd);
  let timer = null;
  try {
    if (id === 'codex') connection.codexPath = await pickCodexPath(binary, adapter);
    if (connection.cancelled) throw new Error('cancelled');
    connection.start(cwd);
    const turn = (async () => {
      await withTimeout((async () => {
        const session = await connection.initialize(cwd, null);
        // Rejecting permission requests is not enough on its own: Codex's default "Auto review"
        // mode makes changes it deems safe without asking. Switch to the agent's restricted mode.
        const modes = session && session.modes;
        const restricted = agentUtils.pickRestrictedMode(modes);
        if (restricted) {
          await connection.request('session/set_mode', { sessionId: connection.sessionId, modeId: restricted });
        } else if (modes && modes.currentModeId && !agentUtils.isRestrictedMode(modes.currentModeId)) {
          throw new Error(`could not switch to a read-only mode (current mode: ${modes.currentModeId})`);
        }
      })(), WRITER_INIT_TIMEOUT_MS, `did not start within ${Math.round(WRITER_INIT_TIMEOUT_MS / 1000)} s`);
      if (connection.cancelled) throw new Error('cancelled');
      return connection.prompt(String(text));
    })();
    // If the 15-minute timeout wins the race, the turn may still fail later: never unhandled.
    turn.catch(() => {});
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${Math.round(WRITER_TIMEOUT_MS / 60000)} minutes`)), WRITER_TIMEOUT_MS);
    });
    const result = await Promise.race([turn, timeout]);
    if (connection.cancelled) throw new Error('cancelled');
    if (result && result.stopReason === 'cancelled') throw new Error('stopped the turn after a blocked tool request; script writing is text-only');
    const finalText = output.trim();
    if (!finalText) throw new Error('returned no text');
    return { ok: true, text: finalText, stopReason: result && result.stopReason };
  } catch (error) {
    if (connection.cancelled) throw new Error('Script generation was cancelled.');
    throw new Error(agentUtils.describeAgentError(error, agent, stderrTail));
  } finally {
    clearTimeout(timer);
    activeWrites.delete(key);
    activeFolders.delete(key);
    // Wait for the agent (and anything it started) to exit before removing its working folder:
    // on Windows a running process keeps the folder busy (EBUSY/EPERM).
    await connection.stop();
    removeFolder(cwd);
  }
};

const cancelWrite = ({ requestId }) => {
  const connection = activeWrites.get(requestId);
  if (!connection) return { ok: false };
  connection.cancelled = true;
  try { connection.cancel(); } catch { /* not started or already gone */ }
  // Give the agent a moment to end the turn cleanly, then stop it (which also fails the waiting
  // request, so writeText returns at once).
  setTimeout(() => { void connection.stop(); }, 2000);
  return { ok: true };
};

const dispose = () => {
  for (const connection of activeWrites.values()) void connection.stop();
  activeWrites.clear();
  // Running turns' folders too (one still busy on Windows is kept for the next start's sweep).
  for (const folder of activeFolders.values()) removeFolder(folder);
  activeFolders.clear();
  for (const folder of [...leftoverFolders]) removeFolder(folder);
};

/** IPC for the renderer (preload: localAgents.listWriters / writeText / cancelWrite). */
const register = (ipcMain) => {
  ipcMain.handle('localAgents:listWriters', async () => list({ includeWriterOnly: true }));
  ipcMain.handle('localAgents:writeText', async (_event, payload) => writeText(payload));
  ipcMain.handle('localAgents:cancelWrite', async (_event, payload) => cancelWrite(payload));
  app.on('before-quit', dispose);
  sweepStaleFolders();
};

module.exports = { register, writeText, cancelWrite, dispose };
