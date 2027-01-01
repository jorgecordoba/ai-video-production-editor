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
const windows = require('./broadcast');
const agentUtils = require('./agent-utils');
const { agentEnv } = require('./agent-env');
const { untilRendererResets } = require('./renderer-lifecycle');
const { AGENTS, AcpConnection, findBinary, resolveAdapter, pickCodexPath, pathWithExtras, antigravityTextOnlyArgs, list } = require('./local-agents');
const { deleteCodexThread } = require('./codex-thread-cleanup');

const WRITER_TIMEOUT_MS = 15 * 60 * 1000;
/** Starting the agent and opening its session; a hung `agy acp` must not hold a queue slot for 15 min. */
const WRITER_INIT_TIMEOUT_MS = 45 * 1000;
/**
 * A turn that sends nothing (no text, thought, tool call or plan) for this long is stuck: end it
 * instead of holding one of the two queue slots until the 15-minute cap (review 4, #19).
 */
const WRITER_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const { TEMP_PREFIX, removeFolder, sweepStaleFolders, leftoverFolders, withTimeout } = require('./writer-temp');

/**
 * Live activity of each turn for the renderer's Agent activity window: batched every
 * ACTIVITY_FLUSH_MS on 'localAgents:writeActivity' as { requestId, items }.
 */
const ACTIVITY_FLUSH_MS = 150;
let broadcast = () => {};
const setActivityBroadcast = (fn) => { broadcast = typeof fn === 'function' ? fn : () => {}; };
const activityBatcher = (requestId) => {
  let items = [];
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!items.length) return;
    const batch = agentUtils.mergeActivity(items);
    items = [];
    try { broadcast({ requestId, items: batch }); } catch { /* a closed window: nothing to show it in */ }
  };
  return {
    push: (item) => {
      if (!item) return;
      items.push(item);
      if (!timer) timer = setTimeout(flush, ACTIVITY_FLUSH_MS);
    },
    flush,
  };
};

/** Running turns by request id, and their working folders (removed on quit too). */
const activeWrites = new Map();
const activeFolders = new Map();

/** `limits` is for tests; the IPC handler passes only the payload. */
/** ACP stop reasons that end a turn before the reply is complete. */
const INCOMPLETE_STOP_REASONS = {
  max_tokens: 'stopped at its output limit (max_tokens), so the reply is cut off; try a shorter request or split it',
  max_turn_requests: 'stopped at its request limit (max_turn_requests) before finishing the reply',
  refusal: 'refused to write this reply',
};

/** Where the turns work: a folder of the app that no other account can write above, or the temporary one in tests (#273). */
let writersFolder = null;
const useWritersFolder = (folder) => {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  writersFolder = folder;
  sweepStaleFolders(Date.now(), folder);
};

const writeText = async ({ agent: id, text, requestId }, { totalMs = WRITER_TIMEOUT_MS, idleMs = WRITER_IDLE_TIMEOUT_MS } = {}) => {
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
  const cwd = fs.mkdtempSync(path.join(writersFolder ?? os.tmpdir(), TEMP_PREFIX));
  let output = '';
  let stderrTail = '';
  let lastActivity = Date.now();
  let usedTool = false;
  let stopForTool = () => undefined;
  const noTools = new Promise((_, reject) => { stopForTool = reject; });
  noTools.catch(() => undefined);
  const activity = activityBatcher(key);
  const connection = new AcpConnection(id, agent, adapter, binary, {
    textOnly: true,
    emit: (event) => {
      if (event.type === 'update' && event.sessionId === connection.sessionId) {
        lastActivity = Date.now();
        output += agentUtils.messageChunkText(event.update);
        activity.push(agentUtils.writerActivity(event.update));
        // Codex reads files without asking, and a step that only writes text needs no tool: what it read does not reach the project (#273).
        if (id === 'codex' && event.update?.sessionUpdate === 'tool_call' && !usedTool) { usedTool = true; connection.cancel(); stopForTool(new Error('tried to use a tool in a step that only writes text, so it was stopped and its text was not used. Try again')); }
      }
      else if (event.type === 'log' && event.text) stderrTail = agentUtils.appendTail(stderrTail, `${event.text}\n`);
    },
  });
  connection.cancelled = false;
  activeWrites.set(key, connection);
  activeFolders.set(key, cwd);
  let timer = null;
  let idleTimer = null;
  try {
    if (id === 'codex') connection.codexPath = await pickCodexPath(binary, adapter);
    // Only flags this agy's own help lists (R5-5).
    if (id === 'antigravity') connection.extraArgs = await antigravityTextOnlyArgs(binary);
    if (connection.cancelled) throw new Error('cancelled');
    connection.start(cwd);
    const turn = (async () => {
      await withTimeout((async () => {
        const session = await connection.initialize(cwd, null);
        // Rejecting permission requests is not enough on its own: Codex's default "Auto review"
        // mode makes changes it deems safe without asking. Switch to the agent's restricted mode.
        // Fails closed: no confirmed read-only mode, no turn (see textOnlyModePlan).
        const plan = agentUtils.textOnlyModePlan(id, session && session.modes);
        if (plan.error) throw new Error(plan.error);
        if (plan.switchTo) {
          await connection.request('session/set_mode', { sessionId: connection.sessionId, modeId: plan.switchTo });
        }
      })(), WRITER_INIT_TIMEOUT_MS, `did not start within ${Math.round(WRITER_INIT_TIMEOUT_MS / 1000)} s`);
      if (connection.cancelled) throw new Error('cancelled');
      lastActivity = Date.now();
      return connection.prompt(String(text));
    })();
    // If the 15-minute timeout wins the race, the turn may still fail later: never unhandled.
    turn.catch(() => {});
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${Math.round(totalMs / 60000)} minutes`)), totalMs);
      // Checked a few times per idle window; the clock starts when the prompt is sent.
      idleTimer = setInterval(() => {
        const quiet = Date.now() - lastActivity;
        if (quiet >= idleMs) reject(new Error(`sent nothing for ${idleMs >= 60000 ? `${Math.round(idleMs / 60000)} minutes` : `${Math.round(idleMs / 1000)} s`}; the turn was stopped`));
      }, Math.max(10, Math.min(15000, Math.round(idleMs / 4))));
    });
    const result = await Promise.race([turn, timeout, noTools]);
    if (connection.cancelled) throw new Error('cancelled');
    if (result && result.stopReason === 'cancelled') throw new Error('stopped the turn after a blocked tool request; script writing is text-only');
    // ACP stop reasons other than end_turn mean the reply is not finished. A script cut off at the
    // token limit used to come back as if it were complete (review 6, L16).
    const incomplete = INCOMPLETE_STOP_REASONS[result && result.stopReason];
    if (incomplete) throw new Error(incomplete);
    const finalText = output.trim();
    if (!finalText) throw new Error('returned no text');
    return { ok: true, text: finalText, stopReason: result && result.stopReason };
  } catch (error) {
    if (connection.cancelled) throw new Error(`The ${agent.label} turn was cancelled.`);
    throw new Error(agentUtils.describeAgentError(error, agent, stderrTail));
  } finally {
    clearTimeout(timer);
    clearInterval(idleTimer);
    activity.flush();
    activeWrites.delete(key);
    activeFolders.delete(key);
    // Wait for the agent (and anything it started) to exit before removing its working folder:
    // on Windows a running process keeps the folder busy (EBUSY/EPERM).
    await connection.stop();
    removeFolder(cwd);
    // codex-acp saves every thread; a script-writing turn is not a session the user should find in
    // ~/.codex/sessions or `codex resume`. Deleted in the background once the adapter is gone.
    if (id === 'codex' && connection.sessionId) {
      void deleteCodexThread({ binary: connection.codexPath || binary, threadId: connection.sessionId, env: { ...agentEnv('codex'), PATH: pathWithExtras() } });
    }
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
  // A running turn's folder is removed once its agent has stopped (review 5, R5-5): removing it
  // while the agent still runs there fails on Windows. One still busy is kept for the next start's
  // sweep. Returns a promise for tests; quitting does not wait for it.
  const stopping = [...activeWrites].map(([key, connection]) => {
    const folder = activeFolders.get(key);
    return Promise.resolve()
      .then(() => connection.stop())
      .catch(() => undefined)
      .finally(() => { if (folder) removeFolder(folder); });
  });
  for (const [key, folder] of activeFolders) if (!activeWrites.has(key)) removeFolder(folder);
  activeWrites.clear();
  activeFolders.clear();
  for (const folder of [...leftoverFolders]) removeFolder(folder);
  return Promise.all(stopping);
};

/** What the page calls: localAgents.listWriters / writeText / cancelWrite. */
const register = (ipcMain, { refuse = () => undefined } = {}) => {
  ipcMain.handle('localAgents:listWriters', async () => list({ includeWriterOnly: true }));
  // A reload or a closed window cancels the turns that page started (review 4, L7).
  ipcMain.handle('localAgents:writeText', async (event, payload) => untilRendererResets(event.sender, () => cancelWrite({ requestId: payload && payload.requestId }), () => { refuse(); return writeText(payload); }));
  ipcMain.handle('localAgents:cancelWrite', async (_event, payload) => cancelWrite(payload));
  setActivityBroadcast((payload) => windows.broadcast('localAgents:writeActivity', payload));
  sweepStaleFolders();
};

module.exports = { useWritersFolder, register, writeText, cancelWrite, dispose, setActivityBroadcast };
