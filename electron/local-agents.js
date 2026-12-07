// Local coding agents (Claude Code, Codex) as first-class assistants.
//
// We never touch their OAuth tokens. Each CLI is started through its ACP adapter
// (Agent Client Protocol, JSON-RPC over stdio) and authenticates itself with the
// user's own login — exactly as it would in the terminal. The editor's tools are
// handed to the agent as an MCP server (studio-mcp-server.js), so "cut the silence
// and add subtitles" becomes an agent session that operates the app.

const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { promisify } = require('util');
const { BrowserWindow } = require('electron');
const studioMcp = require('./studio-mcp-server');
const agentUtils = require('./agent-utils');

const execFileAsync = promisify(execFile);
const HOME = os.homedir();
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const EXTRA_PATHS = process.platform === 'win32'
  ? [path.join(HOME, '.local', 'bin'), path.join(LOCAL_APP_DATA, 'agy', 'bin'), path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'npm')]
  : [path.join(HOME, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.npm-global', 'bin'), path.join(HOME, 'bin')];
const WRITER_TIMEOUT_MS = 15 * 60 * 1000;
const ACP_PROTOCOL_VERSION = 1;

const AGENTS = {
  'claude-code': {
    label: 'Claude Code',
    binary: 'claude',
    adapterPackage: '@agentclientprotocol/claude-agent-acp',
    adapterEntry: 'dist/index.js',
    loginCommand: 'claude',
    loginHint: 'Run `claude` in a terminal once and sign in with your Anthropic account.',
  },
  codex: {
    label: 'Codex',
    binary: 'codex',
    adapterPackage: '@agentclientprotocol/codex-acp',
    adapterEntry: 'dist/index.js',
    loginCommand: 'codex login',
    loginHint: 'Run `codex login` in a terminal once and sign in with your ChatGPT account.',
  },
  // Antigravity speaks ACP natively (`agy acp`), so there is no adapter package.
  // Only offered to the script writer for now; the chat assistant keeps Claude Code and Codex.
  antigravity: {
    label: 'Antigravity',
    binary: 'agy',
    args: ['acp'],
    loginCommand: 'agy',
    loginHint: 'Run `agy` in a terminal once and sign in with your Google account.',
    writerOnly: true,
  },
};

const listeners = new Set();
const emit = (event) => { for (const listener of listeners) { try { listener(event); } catch { /* ignore */ } } };
const onEvent = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

const pathWithExtras = () => [process.env.PATH || '', ...EXTRA_PATHS].filter(Boolean).join(path.delimiter);

const findBinary = (name) => agentUtils.findBinary(name, { extraPaths: EXTRA_PATHS });

const readVersion = async (binary) => {
  try {
    const shell = agentUtils.needsShell(binary);
    const { stdout } = await execFileAsync(shell ? `"${binary}"` : binary, ['--version'], { timeout: 8000, env: { ...process.env, PATH: pathWithExtras() }, shell, windowsHide: true });
    return String(stdout || '').trim().split('\n')[0];
  } catch {
    return null;
  }
};

const resolveAdapter = (agent) => {
  if (!agent.adapterPackage) return null;
  try {
    const pkg = require.resolve(`${agent.adapterPackage}/package.json`);
    return path.join(path.dirname(pkg), agent.adapterEntry);
  } catch {
    return null;
  }
};

/** "codex-cli 0.163.0" → [0, 163, 0]; null when there is no version number. */
const parseVersion = (text) => {
  const match = String(text || '').match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? match.slice(1).map(Number) : null;
};

const compareVersions = (a, b) => {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
};

/**
 * Codex warns "Model metadata for <model> not found" when the model set in
 * ~/.codex/config.toml is newer than the Codex binary. Run whichever Codex is newer:
 * the user's CLI on PATH or the one bundled with the ACP adapter (null = bundled).
 */
const pickCodexPath = async (userBinary, adapterPath) => {
  if (!userBinary) return null;
  let bundled = null;
  try {
    const pkg = require.resolve('@openai/codex/package.json', { paths: [path.dirname(adapterPath)] });
    bundled = parseVersion(JSON.parse(fs.readFileSync(pkg, 'utf8')).version);
  } catch {
    return userBinary;
  }
  const user = parseVersion(await readVersion(userBinary));
  if (!user || !bundled) return user ? userBinary : null;
  return compareVersions(user, bundled) >= 0 ? userBinary : null;
};

const loginStatus = (id) => {
  if (id === 'codex') return fs.existsSync(path.join(HOME, '.codex', 'auth.json')) ? 'signed-in' : 'unknown';
  if (id === 'claude-code') {
    // Claude keeps credentials in the keychain on macOS; a config dir is the best cheap signal.
    return fs.existsSync(path.join(HOME, '.claude')) ? 'likely' : 'unknown';
  }
  return 'unknown';
};

const list = async ({ includeWriterOnly = false } = {}) => {
  const result = [];
  for (const [id, agent] of Object.entries(AGENTS)) {
    if (agent.writerOnly && !includeWriterOnly) continue;
    const binary = findBinary(agent.binary);
    // A native ACP agent needs no adapter beyond its own binary.
    const adapter = agent.adapterPackage ? resolveAdapter(agent) : binary;
    result.push({
      id,
      label: agent.label,
      installed: Boolean(binary),
      binary,
      version: binary ? await readVersion(binary) : null,
      adapterAvailable: Boolean(adapter),
      login: binary ? loginStatus(id) : 'unknown',
      loginHint: agent.loginHint,
      running: sessions.has(id),
    });
  }
  return result;
};

// ---------------------------------------------------------------------------
// ACP connection: one adapter process + one session per agent

const sessions = new Map();

class AcpConnection {
  // textOnly: a writer turn — no MCP tools, no file access, every permission request rejected,
  // and events go to the caller's `emit` instead of the shared chat stream.
  constructor(id, agent, adapterPath, binaryPath, { textOnly = false, emit: emitFn = emit } = {}) {
    this.textOnly = textOnly;
    this.emit = emitFn;
    this.id = id;
    this.agent = agent;
    this.adapterPath = adapterPath;
    this.binaryPath = binaryPath;
    this.codexPath = null;
    this.proc = null;
    this.seq = 0;
    this.pending = new Map();
    this.buffer = '';
    this.sessionId = null;
    this.permissionPolicy = 'ask';
    this.permissionWaiters = new Map();
  }

  start(cwd) {
    const env = { ...process.env, PATH: pathWithExtras() };
    if (this.id === 'claude-code' && this.binaryPath) env.CLAUDE_CODE_EXECUTABLE = this.binaryPath;
    // Unset, the adapter runs the Codex bundled with it; see pickCodexPath.
    if (this.id === 'codex' && this.codexPath) env.CODEX_PATH = this.codexPath;
    if (this.agent.adapterPackage) {
      // The adapter needs a node binary; Electron can act as one.
      env.ELECTRON_RUN_AS_NODE = '1';
      this.proc = spawn(process.execPath, [this.adapterPath], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } else {
      // Native ACP server (Antigravity): run the CLI itself.
      const shell = agentUtils.needsShell(this.binaryPath);
      this.proc = spawn(shell ? `"${this.binaryPath}"` : this.binaryPath, this.agent.args || [], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], shell, windowsHide: true });
    }
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this.onData(chunk));
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => this.emit({ type: 'log', agent: this.id, text: String(chunk).trim() }));
    const failAll = (message) => {
      for (const { reject } of this.pending.values()) reject(new Error(message));
      this.pending.clear();
      if (sessions.get(this.id) === this) sessions.delete(this.id);
    };
    // Without this handler a binary that fails to start would crash the main process.
    this.proc.on('error', (error) => failAll(`${this.agent.label} could not start: ${error.message}`));
    this.proc.stdin.on('error', () => { /* the exit handler reports the failure */ });
    this.proc.on('exit', (code) => {
      this.emit({ type: 'exit', agent: this.id, code });
      failAll(`${this.agent.label} exited (${code}).`);
    });
  }

  send(message) {
    if (!this.proc || this.proc.killed) throw new Error(`${this.agent.label} is not running.`);
    this.proc.stdin.write(`${JSON.stringify(message)}\n`);
  }

  request(method, params) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method, params) { this.send({ jsonrpc: '2.0', method, params }); }

  onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { this.emit({ type: 'log', agent: this.id, text: line }); continue; }
      this.onMessage(message).catch((error) => this.emit({ type: 'log', agent: this.id, text: `handler error: ${error.message}` }));
    }
  }

  async onMessage(message) {
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'ACP error'));
      else pending.resolve(message.result);
      return;
    }
    const { id, method, params } = message;
    const reply = (result) => this.send({ jsonrpc: '2.0', id, result });
    const fail = (code, msg) => this.send({ jsonrpc: '2.0', id, error: { code, message: msg } });
    switch (method) {
      case 'session/update':
        this.emit({ type: 'update', agent: this.id, sessionId: params.sessionId, update: params.update });
        return;
      case 'session/request_permission': {
        const options = params.options || [];
        // A writer turn only produces text; never grant file or terminal actions for it.
        if (this.textOnly) {
          this.emit({ type: 'log', agent: this.id, text: `Rejected a permission request during script writing: ${(params.toolCall && params.toolCall.title) || 'tool call'}` });
          return reply({ outcome: agentUtils.rejectOutcome(options) });
        }
        const pick = (kinds) => options.find((option) => kinds.includes(option.kind));
        if (this.permissionPolicy === 'allow') {
          const option = pick(['allow_always', 'allow_once']) || options[0];
          return reply({ outcome: { outcome: 'selected', optionId: option.optionId } });
        }
        const requestId = `perm-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
        emit({ type: 'permission', agent: this.id, requestId, toolCall: params.toolCall, options });
        const decision = await new Promise((resolve) => {
          const timer = setTimeout(() => { this.permissionWaiters.delete(requestId); resolve(null); }, 10 * 60 * 1000);
          this.permissionWaiters.set(requestId, (optionId) => { clearTimeout(timer); resolve(optionId); });
        });
        if (!decision) return reply({ outcome: { outcome: 'cancelled' } });
        return reply({ outcome: { outcome: 'selected', optionId: decision } });
      }
      case 'fs/read_text_file': {
        if (this.textOnly) return fail(-32000, 'File access is disabled for script writing.');
        try { return reply({ content: fs.readFileSync(params.path, 'utf8') }); } catch (error) { return fail(-32000, error.message); }
      }
      case 'fs/write_text_file': {
        if (this.textOnly) return fail(-32000, 'File access is disabled for script writing.');
        try { fs.writeFileSync(params.path, params.content, 'utf8'); return reply(null); } catch (error) { return fail(-32000, error.message); }
      }
      default:
        if (id !== undefined) fail(-32601, `Unsupported client method: ${method}`);
    }
  }

  answerPermission(requestId, optionId) {
    const waiter = this.permissionWaiters.get(requestId);
    if (!waiter) return false;
    this.permissionWaiters.delete(requestId);
    waiter(optionId);
    return true;
  }

  async initialize(cwd, mcpUrl) {
    await this.request('initialize', {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: !this.textOnly, writeTextFile: !this.textOnly }, terminal: false },
      clientInfo: { name: 'ai-video-production-editor', version: '1.0.0' },
    });
    const session = await this.request('session/new', {
      cwd,
      mcpServers: mcpUrl && !this.textOnly ? [{ name: 'studio', type: 'http', url: mcpUrl, headers: [{ name: 'Authorization', value: `Bearer ${studioMcp.getToken()}` }] }] : [],
    });
    this.sessionId = session.sessionId;
    return session;
  }

  async prompt(text) {
    if (!this.sessionId) throw new Error('No session.');
    return this.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text }] });
  }

  cancel() {
    if (this.sessionId) this.notify('session/cancel', { sessionId: this.sessionId });
  }

  stop() {
    if (this.proc && !this.proc.killed) this.proc.kill('SIGTERM');
    this.proc = null;
    if (sessions.get(this.id) === this) sessions.delete(this.id);
  }
}

const ensureSession = async (id, { cwd, permissionPolicy } = {}) => {
  const agent = AGENTS[id];
  if (!agent || agent.writerOnly) throw new Error(`Unknown agent: ${id}`);
  let connection = sessions.get(id);
  if (connection && connection.proc && !connection.proc.killed) {
    if (permissionPolicy) connection.permissionPolicy = permissionPolicy;
    return connection;
  }
  const binary = findBinary(agent.binary);
  if (!binary) throw new Error(`${agent.label} is not installed (looked for \`${agent.binary}\` on PATH).`);
  const adapter = resolveAdapter(agent);
  if (!adapter) throw new Error(`The ACP adapter for ${agent.label} is missing (${agent.adapterPackage}).`);
  const { url } = await studioMcp.start();
  connection = new AcpConnection(id, agent, adapter, binary);
  if (id === 'codex') connection.codexPath = await pickCodexPath(binary, adapter);
  if (permissionPolicy) connection.permissionPolicy = permissionPolicy;
  connection.start(cwd || HOME);
  sessions.set(id, connection);
  try {
    await connection.initialize(cwd || HOME, url);
  } catch (error) {
    connection.stop();
    throw error;
  }
  emit({ type: 'session', agent: id, sessionId: connection.sessionId });
  return connection;
};

const prompt = async ({ agent, text, cwd, permissionPolicy }) => {
  const connection = await ensureSession(agent, { cwd, permissionPolicy });
  emit({ type: 'turn', agent, phase: 'start' });
  try {
    const result = await connection.prompt(text);
    emit({ type: 'turn', agent, phase: 'end', stopReason: result && result.stopReason });
    return { ok: true, stopReason: result && result.stopReason };
  } catch (error) {
    emit({ type: 'turn', agent, phase: 'error', error: error.message });
    throw error;
  }
};

const cancel = ({ agent }) => { const c = sessions.get(agent); if (c) c.cancel(); return { ok: true }; };
const stop = ({ agent }) => { const c = sessions.get(agent); if (c) c.stop(); return { ok: true }; };
const answerPermission = ({ agent, requestId, optionId }) => {
  const c = sessions.get(agent);
  return { ok: Boolean(c && c.answerPermission(requestId, optionId)) };
};

// ---------------------------------------------------------------------------
// Script writer: one short-lived, text-only ACP session per request, separate
// from the chat session above so the two never share output or permissions.

const activeWrites = new Map();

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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-writer-'));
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
  let timer = null;
  try {
    if (id === 'codex') connection.codexPath = await pickCodexPath(binary, adapter);
    if (connection.cancelled) throw new Error('cancelled');
    connection.start(cwd);
    const turn = (async () => {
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
      if (connection.cancelled) throw new Error('cancelled');
      return connection.prompt(String(text));
    })();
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
    connection.stop();
    try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* temp folder */ }
  }
};

const cancelWrite = ({ requestId }) => {
  const connection = activeWrites.get(requestId);
  if (!connection) return { ok: false };
  connection.cancelled = true;
  try { connection.cancel(); } catch { /* not started or already gone */ }
  // Give the agent a moment to end the turn cleanly, then stop it.
  setTimeout(() => connection.stop(), 2000);
  return { ok: true };
};

// Open the user's terminal with the CLI's own login command — we stay out of the auth flow.
const openLogin = async ({ agent }) => {
  const meta = AGENTS[agent];
  if (!meta) throw new Error(`Unknown agent: ${agent}`);
  if (process.platform === 'darwin') {
    await execFileAsync('osascript', ['-e', `tell application "Terminal" to activate`, '-e', `tell application "Terminal" to do script "${meta.loginCommand}"`]);
    return { ok: true };
  }
  if (process.platform === 'win32') {
    // loginCommand is one of the constants above, never user input.
    spawn(`start "" cmd /k ${meta.loginCommand}`, { shell: true, detached: true, stdio: 'ignore' }).unref();
    return { ok: true, hint: meta.loginHint };
  }
  return { ok: false, hint: meta.loginHint };
};

const dispose = () => {
  for (const connection of activeWrites.values()) connection.stop();
  activeWrites.clear();
  for (const connection of sessions.values()) connection.stop();
  sessions.clear();
  studioMcp.stop();
};

const broadcast = (event) => {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('localAgents:event', event);
  }
};
onEvent(broadcast);

module.exports = { list, prompt, cancel, stop, answerPermission, openLogin, writeText, cancelWrite, dispose, onEvent, parseVersion, compareVersions };
