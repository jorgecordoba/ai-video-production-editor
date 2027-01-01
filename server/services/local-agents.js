// Local coding agents (Claude Code, Codex) as first-class assistants.
//
// We never touch their OAuth tokens. Each CLI is started through its ACP adapter
// (Agent Client Protocol, JSON-RPC over stdio) and authenticates itself with the
// user's own login — exactly as it would in the terminal. The editor's tools are
// handed to the agent as an MCP server (studio-mcp-server.js), so "cut the silence
// and add subtitles" becomes an agent session that operates the app.

const { spawn, execFile } = require('child_process');
const { randomUUID } = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { promisify } = require('util');
const { broadcast } = require('./broadcast');
const studioMcp = require('./studio-mcp-server');
const agentUtils = require('./agent-utils');
const { agentEnv } = require('./agent-env');
const { stopProcessTree, runShortCommand, treeSpawnOptions } = require('./process-tree');
const { messageOfError } = require('./disk-errors');
const { openPlainFile } = require('./project-paths');
const packageInfo = require('../../package.json');

const execFileAsync = promisify(execFile);
const HOME = os.homedir();

/**
 * Codex's config.toml, for the names of the MCP servers a text turn turns off (review 6, M6). Only
 * this file is read (never auth.json); agentUtils.codexMcpServerNames keeps only the names.
 */
const readCodexConfigText = () => {
  try {
    return fs.readFileSync(path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'config.toml'), 'utf8');
  } catch {
    return '';
  }
};
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const EXTRA_PATHS = process.platform === 'win32'
  ? [path.join(HOME, '.local', 'bin'), path.join(LOCAL_APP_DATA, 'agy', 'bin'), path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'npm')]
  : [path.join(HOME, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.npm-global', 'bin'), path.join(HOME, 'bin')];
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
    loginHint: 'Run `agy` in a terminal once and sign in with your Google account (or `agy acp --login` for a personal Google account).',
    writerOnly: true,
  },
};

const listeners = new Set();
/** `owner`: the page whose conversation it is. */
const emit = (event, owner) => { for (const listener of listeners) { try { listener(event, owner); } catch { /* ignore */ } } };
const onEvent = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

const pathWithExtras = () => [process.env.PATH || '', ...EXTRA_PATHS].filter(Boolean).join(path.delimiter);

const findBinary = (name) => agentUtils.findBinary(name, { extraPaths: EXTRA_PATHS });

const readVersion = async (binary) => {
  const shell = agentUtils.needsShell(binary);
  // A probe that hangs is stopped with everything it started (review 4, L7).
  const stdout = await runShortCommand(shell ? `"${binary}"` : binary, ['--version'], { timeoutMs: 8000, shell, env: { ...agentEnv(null), PATH: pathWithExtras() } });
  return stdout === null ? null : String(stdout).trim().split('\n')[0];
};

/** Flags this agy supports for text-only turns, from its own `agy acp --help` (asked once per binary). */
const antigravityHelp = new Map();
const antigravityTextOnlyArgs = async (binary) => {
  if (!binary) return [];
  if (!antigravityHelp.has(binary)) {
    const shell = agentUtils.needsShell(binary);
    antigravityHelp.set(binary, runShortCommand(shell ? `"${binary}"` : binary, ['acp', '--help'], { timeoutMs: 8000, shell, env: { ...agentEnv(null), PATH: pathWithExtras() } }));
  }
  return agentUtils.antigravityTextOnlyFlags(await antigravityHelp.get(binary));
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

const list = async ({ includeWriterOnly = false, sender } = {}) => {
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
      running: sessions.has(keyOf(id, sender)),
    });
  }
  return result;
};

// ---------------------------------------------------------------------------
// ACP connection: one adapter process + one session per agent

/** One conversation for each page and agent. */
const sessions = new Map();
/** The ones that are being ended. */
const ending = new Set();
const nameOf = (sender) => sender?.id ?? sender;
const keyOf = (agent, owner) => `${agent} ${nameOf(owner) ?? ''}`;

const MOST_TEXT = 20 * 1024 * 1024;
/** One at a time: many large ones together would fill the memory. */
let lastRead = Promise.resolve();
const readInTurn = (real) => { const read = lastRead.then(() => textOf(real)); lastRead = read.catch(() => undefined); return read; };
/** The text of a file that the rules allowed: not of one put in its place since, nor of a pipe that never ends. */
const textOf = async (real) => {
  const { file, stats } = await openPlainFile(real);
  try {
    if (stats.size > MOST_TEXT) throw new Error('This file is too large to read as text.');
    // It may grow meanwhile.
    const bytes = Buffer.alloc(stats.size);
    let read = 0;
    for (let more = 1; more && read < bytes.length; read += more) more = (await file.read(bytes, read, bytes.length - read, read)).bytesRead;
    return bytes.toString('utf8', 0, read);
  } finally { await file.close(); }
};
/** What an agent asked for of a text: `line` counts from 1 (ACP). */
const linesOf = (text, { line, limit } = {}) => {
  if (!Number.isInteger(line) && !Number.isInteger(limit)) return text;
  const from = Math.max(0, (line || 1) - 1);
  return text.split('\n').slice(from, Number.isInteger(limit) ? from + Math.max(0, limit) : undefined).join('\n');
};
/** Which files a conversation may read and write through the app: the rules and questions of the tools (#163). Set by studio-services.js; until then, none. */
const notYet = async () => { throw new Error('The app does not give files to agents yet.'); };
let fileRules = { mayRead: notYet, write: notYet };
const setFileRules = (rules) => { fileRules = rules; };

class AcpConnection {
  // textOnly: a writer turn — no studio MCP, no client file access, every permission request
  // rejected (see agentUtils.textOnlySessionParams for what each agent can be isolated from), and
  // events go to the caller's `emit` instead of the shared chat stream.
  constructor(id, agent, adapterPath, binaryPath, { textOnly = false, owner = null, emit: emitFn = (event) => emit(event, owner) } = {}) {
    this.textOnly = textOnly;
    this.emit = emitFn;
    this.owner = owner;
    this.key = keyOf(id, owner);
    this.chatId = randomUUID();
    if (!textOnly) studioMcp.setAppChat(this.chatId, true);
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
    this.permissionWaiters = new Map();
  }

  start(cwd) {
    const env = { ...agentEnv(this.id), PATH: pathWithExtras() };
    // The SDK starts this without a shell: an npm claude.cmd is replaced by the script it runs (review 4, #18).
    if (this.id === 'claude-code' && this.binaryPath) {
      env.CLAUDE_CODE_EXECUTABLE = agentUtils.directExecutable(this.binaryPath);
      if (agentUtils.needsShell(env.CLAUDE_CODE_EXECUTABLE)) {
        this.emit({ type: 'log', agent: this.id, text: `${this.binaryPath} is a command script whose program could not be found; Claude Code may fail to start. Reinstall it, or install the native Claude Code build.` });
      }
    }
    // Unset, the adapter runs the Codex bundled with it; see pickCodexPath.
    if (this.id === 'codex' && this.codexPath) env.CODEX_PATH = this.codexPath;
    if (!this.textOnly) Object.assign(env, agentUtils.chatEnv(this.id));
    if (this.textOnly) Object.assign(env, agentUtils.textOnlyEnv(this.id, { codexConfigText: this.id === 'codex' ? readCodexConfigText() : '' }));
    if (this.agent.adapterPackage) {
      this.proc = spawn(process.execPath, [this.adapterPath], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...treeSpawnOptions() });
    } else {
      // Native ACP server (Antigravity): run the CLI itself.
      const shell = agentUtils.needsShell(this.binaryPath);
      this.proc = spawn(shell ? `"${this.binaryPath}"` : this.binaryPath, [...(this.agent.args || []), ...(this.extraArgs || [])], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], shell, windowsHide: true, ...treeSpawnOptions() });
    }
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this.onData(chunk));
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => this.emit({ type: 'log', agent: this.id, text: String(chunk).trim() }));
    const failAll = (message) => {
      for (const { reject } of this.pending.values()) reject(new Error(message));
      this.pending.clear();
      if (sessions.get(this.key) === this) sessions.delete(this.key);
    };
    // Without this handler a binary that fails to start would crash the local server.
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
        const requestId = `perm-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
        this.emit({ type: 'permission', agent: this.id, requestId, toolCall: params.toolCall, options });
        const decision = await new Promise((resolve) => {
          const timer = setTimeout(() => { this.permissionWaiters.delete(requestId); resolve(null); }, 10 * 60 * 1000);
          this.permissionWaiters.set(requestId, (optionId) => { clearTimeout(timer); resolve(optionId); });
        });
        if (!decision) return reply({ outcome: { outcome: 'cancelled' } });
        return reply({ outcome: { outcome: 'selected', optionId: decision } });
      }
      case 'fs/read_text_file': {
        if (this.textOnly) return fail(-32000, 'File access is disabled for script writing.');
        try {
          const real = await fileRules.mayRead(params.path, this.ruleContext());
          return reply({ content: linesOf(await readInTurn(real), params) });
        } catch (error) { return fail(-32000, messageOfError(error)); }
      }
      case 'fs/write_text_file': {
        if (this.textOnly) return fail(-32000, 'File access is disabled for script writing.');
        try {
          await fileRules.write(params.path, Buffer.from(String(params.content ?? ''), 'utf8'), this.ruleContext());
          return reply(null);
        } catch (error) { return fail(-32000, messageOfError(error)); }
      }
      default:
        if (id !== undefined) fail(-32601, `Unsupported client method: ${method}`);
    }
  }

  /** Who asks, in which conversation, and its temporary folder, which is its own. */
  ruleContext() {
    const cancels = this.cancels;
    return { sender: this.owner, by: `"${this.agent.label}" (chat)`, ownFolder: this.ownFolder, chat: this, isStopped: () => this.isStopped || this.isCancelled || this.cancels !== cancels };
  }

  answerPermission(requestId, optionId) {
    const waiter = this.permissionWaiters.get(requestId);
    if (!waiter) return false;
    this.permissionWaiters.delete(requestId);
    waiter(optionId);
    return true;
  }

  /**
   * The tools of the editor, through the bridge (studio-mcp-stdio.js). An agent can pass what it gets here to another
   * program in its arguments, which every account of the computer can read: the token goes in a file instead.
   */
  studioServer() {
    const variables = {
      STUDIO_CONNECT_FILE: this.connectionFile,
      ...(this.owner ? { STUDIO_PAGE: String(nameOf(this.owner)), STUDIO_CHAT: this.chatId } : {}),
    };
    return { name: 'studio', command: process.execPath, args: [path.join(__dirname, 'studio-mcp-stdio.js')], env: Object.entries(variables).filter(([, value]) => value).map(([name, value]) => ({ name, value })) };
  }

  async initialize(cwd, mcpUrl) {
    await this.request('initialize', {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: !this.textOnly, writeTextFile: !this.textOnly }, terminal: false },
      clientInfo: { name: 'ai-video-production-editor', version: packageInfo.version },
    });
    const session = await this.request('session/new', {
      ...(this.textOnly ? agentUtils.textOnlySessionParams(this.id) : agentUtils.chatSessionParams(this.id)),
      cwd,
      mcpServers: mcpUrl && !this.textOnly ? [this.studioServer()] : [],
    });
    this.sessionId = session.sessionId;
    return session;
  }

  async prompt(text) {
    if (!this.sessionId) throw new Error('No session.');
    this.isCancelled = false;
    return this.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text }] });
  }

  cancel() {
    this.cancels = (this.cancels ?? 0) + 1; // what was being asked for this turn is not done any more
    this.isCancelled = true; // nor what it still asks for, until the next turn
    if (this.sessionId) this.notify('session/cancel', { sessionId: this.sessionId });
    // ACP: on cancel the client answers its pending permission requests with "cancelled".
    for (const [requestId, waiter] of [...this.permissionWaiters]) {
      this.permissionWaiters.delete(requestId);
      waiter(null);
    }
  }

  /**
   * Ends the agent and everything it started (see process-tree.js) and fails any request still
   * waiting, so a caller blocked on it unblocks at once. Resolves when the process has exited
   * (or after a bounded wait), so its working folder can then be removed.
   */
  stop() {
    this.isStopped = true;
    for (const { reject } of this.pending.values()) reject(new Error(`${this.agent.label} was stopped.`));
    this.pending.clear();
    const proc = this.proc;
    this.proc = null;
    if (sessions.get(this.key) === this) sessions.delete(this.key);
    if (!this.textOnly) studioMcp.setChatStopped(this.chatId, true);
    const ended = proc && proc.exitCode === null && proc.signalCode === null ? stopProcessTree(proc) : Promise.resolve();
    ending.add(ended);
    void ended.then(() => ending.delete(ended));
    return ended;
  }
}

/** The turns that run now: { agent, sender, isCancelled }. */
const turns = new Set();

const watchClosed = (owner, onClosed) => {
  if (typeof owner?.once !== 'function') return () => {};
  owner.once('destroyed', onClosed);
  return () => { try { owner.removeListener('destroyed', onClosed); } catch { /* destroyed */ } };
};

/** Where each chat starts, in an empty folder of its own: what one leaves there is not read by the next. The home folder without it. */
let chatsFolder = null;
/** One folder for each running program, and those of the ones that ended are deleted. */
const useChatsFolder = (folder) => {
  chatsFolder = path.join(folder, String(process.pid));
  fs.mkdirSync(chatsFolder, { recursive: true });
  for (const pid of fs.readdirSync(folder)) {
    if (!/^\d+$/.test(pid)) continue;
    try { process.kill(Number(pid), 0); } catch (error) { if (error.code === 'ESRCH') fs.rmSync(path.join(folder, pid), { recursive: true, force: true }); }
  }
};

const ensureSession = async (id, { cwd, owner = null, check = () => undefined } = {}) => {
  const agent = AGENTS[id];
  if (!agent || agent.writerOnly) throw new Error(`Unknown agent: ${id}`);
  let connection = sessions.get(keyOf(id, owner));
  if (connection && connection.proc && !connection.proc.killed) {
    return connection;
  }
  const binary = findBinary(agent.binary);
  if (!binary) throw new Error(`${agent.label} is not installed (looked for \`${agent.binary}\` on PATH).`);
  const adapter = agent.adapterPackage ? resolveAdapter(agent) : binary;
  if (!adapter) throw new Error(`The ACP adapter for ${agent.label} is missing (${agent.adapterPackage}).`);
  const { mcpUrl } = studioMcp.getInfo();
  connection = new AcpConnection(id, agent, adapter, binary, { owner });
  if (id === 'codex') connection.codexPath = await pickCodexPath(binary, adapter);
  check();
  const own = !cwd && chatsFolder ? fs.mkdtempSync(path.join(chatsFolder, 'chat-')) : null;
  const folder = cwd || own || HOME;
  connection.ownFolder = own;
  if (own && mcpUrl) {
    connection.connectionFile = `${own}.json`; // beside its folder, not in it
    studioMcp.writeConnection(connection.connectionFile);
  }
  connection.start(folder);
  if (own) connection.proc.once('close', () => { for (const left of [own, `${own}.json`]) fs.rm(left, { recursive: true, force: true }, () => undefined); });
  sessions.set(connection.key, connection);
  // Loading a window again goes on with the conversation; closing it ends it.
  const started = connection;
  const stopWatching = watchClosed(owner, () => { void started.stop(); });
  connection.proc.once('close', stopWatching);
  connection.proc.once('close', () => studioMcp.setAppChat(connection.chatId, false));
  try {
    const session = await connection.initialize(folder, mcpUrl);
    const plan = agentUtils.chatModePlan(id, session?.modes);
    if (plan.error) throw new Error(plan.error);
    if (plan.switchTo) await connection.request('session/set_mode', { sessionId: connection.sessionId, modeId: plan.switchTo });
  } catch (error) {
    connection.stop();
    throw error;
  }
  connection.emit({ type: 'session', agent: id, sessionId: connection.sessionId });
  return connection;
};

const CANCELLED = 'The turn was cancelled.';
/** What an agent has, once it is asked to stop, to end the turn by itself. */
const CANCEL_MS = 10_000;

/** One page at a time has turns, and it is where the agents work from then on. */
const promptFrom = async (sender, { agent, text, cwd }) => {
  if ([...turns].some((turn) => nameOf(turn.sender) !== nameOf(sender))) throw new Error('An agent is working for another tab of the app. Wait until it ends, or stop it there.');
  if ([...turns].some((turn) => turn.agent === agent)) throw new Error('This agent is still answering. Wait until it ends, or stop it.');
  const turn = { agent, sender, isCancelled: false };
  const check = () => { if (turn.isCancelled) throw new Error(CANCELLED); };
  turns.add(turn);
  const tell = (phase, more) => emit({ type: 'turn', agent, phase, ...more }, sender);
  try {
    studioMcp.workIn(sender);
    const connection = await ensureSession(agent, { cwd, owner: sender, check });
    check();
    studioMcp.setChatStopped(connection.chatId, false);
    tell('start');
    const result = await connection.prompt(text);
    tell('end', { stopReason: result && result.stopReason });
    return { ok: true, stopReason: result && result.stopReason };
  } catch (error) {
    if (turn.isCancelled) { tell('end', { stopReason: 'cancelled' }); return { ok: true, stopReason: 'cancelled' }; }
    tell('error', { error: error.message });
    throw error;
  } finally { turns.delete(turn); }
};

/** Marks the turns of this page with this agent, and returns them. */
const cancelTurns = (agent, sender) => {
  const running = [...turns].filter((turn) => turn.agent === agent && nameOf(turn.sender) === nameOf(sender));
  running.forEach((turn) => { turn.isCancelled = true; });
  return running;
};
const cancel = ({ agent }, sender) => {
  const running = cancelTurns(agent, sender);
  const connection = sessions.get(keyOf(agent, sender));
  if (!connection) return { ok: true };
  if (!connection.sessionId) { void connection.stop(); return { ok: true }; } // still starting
  studioMcp.setChatStopped(connection.chatId, true); // until the next turn
  connection.cancel();
  setTimeout(() => { if (running.some((turn) => turns.has(turn))) void connection.stop(); }, CANCEL_MS).unref();
  return { ok: true };
};
const stop = ({ agent }, sender) => {
  cancelTurns(agent, sender);
  void sessions.get(keyOf(agent, sender))?.stop();
  return { ok: true };
};
const answerPermission = ({ agent, requestId, optionId }, sender) => ({ ok: Boolean(sessions.get(keyOf(agent, sender))?.answerPermission(requestId, optionId)) });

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
    spawn(`start "" cmd /k ${meta.loginCommand}`, { shell: true, detached: true, stdio: 'ignore', env: { ...agentEnv(agent), PATH: pathWithExtras() } }).unref(); // as every other start (#273)
    return { ok: true, hint: meta.loginHint };
  }
  return { ok: false, hint: meta.loginHint };
};

/** Resolves when they have ended. */
const dispose = () => {
  for (const turn of turns) turn.isCancelled = true;
  for (const connection of [...sessions.values()]) void connection.stop();
  studioMcp.stop();
  return Promise.all(ending);
};

// What an agent still says to a page that was closed is not for another one.
onEvent((event, owner) => { if (typeof owner?.send !== 'function') broadcast('localAgents:event', event); else if (!owner.isDestroyed()) owner.send('localAgents:event', event); });

module.exports = {
  list, useChatsFolder, setFileRules, promptFrom, cancel, stop, answerPermission, openLogin, dispose, onEvent, parseVersion, compareVersions,
  // For agent-writer.js (text-only turns on their own short-lived sessions).
  AGENTS, AcpConnection, findBinary, resolveAdapter, pickCodexPath, pathWithExtras, antigravityTextOnlyArgs,
};
