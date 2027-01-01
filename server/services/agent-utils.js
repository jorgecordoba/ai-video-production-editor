// Pure helpers for local-agents.js.

const path = require('path');
const fs = require('fs');

/**
 * Find a CLI on PATH. On Windows a command is a file with one of the PATHEXT
 * extensions (claude.exe, codex.cmd, ...), so try those before the bare name.
 */
const findBinary = (name, { envPath = process.env.PATH || '', extraPaths = [], platform = process.platform, pathExt = process.env.PATHEXT, exists } = {}) => {
  const delimiter = platform === 'win32' ? ';' : path.delimiter;
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  const check = exists || ((candidate) => {
    try { fs.accessSync(candidate, platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK); return fs.statSync(candidate).isFile(); } catch { return false; }
  });
  const extensions = platform === 'win32'
    ? (pathExt || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((ext) => ext.toLowerCase())
    : [];
  const names = platform === 'win32' ? [...extensions.map((ext) => `${name}${ext}`), name] : [name];
  const dirs = [...envPath.split(delimiter), ...extraPaths];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const candidate of names) {
      const full = join(dir, candidate);
      if (check(full)) return full;
    }
  }
  return null;
};

/** Windows batch shims (.cmd/.bat) can only be started through a shell. */
const needsShell = (binaryPath, platform = process.platform) => platform === 'win32' && /\.(cmd|bat)$/i.test(binaryPath || '');

/**
 * The script or program an npm .cmd shim runs (cmd-shim: "%_prog%" "%dp0%\node_modules\…\cli.js" %*),
 * or null. Node only starts .cmd/.bat files through a shell, and the Claude Agent SDK starts
 * CLAUDE_CODE_EXECUTABLE without one, so an npm-installed claude.cmd failed with spawn EINVAL
 * (review 4, #18). The SDK runs a .js target with node, and an .exe directly.
 */
const cmdShimTarget = (cmdPath, { readFile = (file) => fs.readFileSync(file, 'utf8'), exists = fs.existsSync } = {}) => {
  if (!/\.(cmd|bat)$/i.test(cmdPath || '')) return null;
  let text;
  try { text = readFile(cmdPath); } catch { return null; }
  const dir = path.win32.dirname(cmdPath);
  const targets = [];
  for (const match of String(text).matchAll(/"([^"]+\.(?:js|mjs|cjs|exe))"/gi)) {
    const raw = match[1].replace(/^%~?dp0%?[\\/]?/i, `${dir}\\`);
    if (!path.win32.isAbsolute(raw)) continue;
    const target = path.win32.normalize(raw);
    if (/[\\/]node\.exe$/i.test(target)) continue; // the shim's own node, not the CLI
    targets.push(target);
  }
  return targets.reverse().find((target) => exists(target)) || null;
};

/** What to hand a library that spawns without a shell: a .cmd shim's target when it has one. */
const directExecutable = (binaryPath, platform = process.platform, deps) => (needsShell(binaryPath, platform) ? cmdShimTarget(binaryPath, deps) || binaryPath : binaryPath);

/**
 * What the Agent activity window shows of one ACP session update: reply text, thoughts, tool
 * calls and plans, kept small. Anything else (mode changes, usage, commands) is null.
 */
const writerActivity = (update) => {
  if (!update || typeof update !== 'object') return null;
  const chunkText = (content) => (content && content.type === 'text' && typeof content.text === 'string' ? content.text : '');
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': { const text = chunkText(update.content); return text ? { kind: 'text', text } : null; }
    case 'agent_thought_chunk': { const text = chunkText(update.content); return text ? { kind: 'thought', text } : null; }
    case 'tool_call':
    case 'tool_call_update':
      if (!update.toolCallId) return null;
      return {
        kind: 'tool',
        id: String(update.toolCallId),
        ...(update.title ? { title: String(update.title).slice(0, 300) } : {}),
        ...(update.status ? { status: String(update.status) } : {}),
      };
    case 'plan':
      return Array.isArray(update.entries)
        ? { kind: 'plan', entries: update.entries.slice(0, 30).map((entry) => ({ content: String((entry && entry.content) || '').slice(0, 300), status: String((entry && entry.status) || 'pending') })) }
        : null;
    default:
      return null;
  }
};

/** Joins consecutive text or thought pieces of a batch, so the renderer gets fewer, larger pieces. */
const mergeActivity = (items) => items.reduce((out, item) => {
  const last = out[out.length - 1];
  if (last && (item.kind === 'text' || item.kind === 'thought') && last.kind === item.kind) out[out.length - 1] = { ...last, text: last.text + item.text };
  else out.push(item);
  return out;
}, []);

/** Text of an ACP agent_message_chunk update, or '' for anything else (thoughts, tool calls, plans). */
const messageChunkText = (update) => {
  if (!update || update.sessionUpdate !== 'agent_message_chunk') return '';
  const content = update.content;
  if (content && content.type === 'text' && typeof content.text === 'string') return content.text;
  return '';
};

/** For a text-only turn: the first reject option, so the agent is told "no" rather than left waiting. */
const rejectOutcome = (options) => {
  const reject = (options || []).find((option) => option.kind === 'reject_once' || option.kind === 'reject_always');
  return reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' };
};

const AUTH_PATTERN = /auth(entication|orization)?[ _-]?required|not (signed|logged) in|unauthori[sz]ed|please (log|sign) ?in|login required|invalid api key/i;

/** Turn a raw ACP/process error into something the writer UI can show. */
const describeAgentError = (error, agent, stderrTail = '') => {
  const message = error instanceof Error ? error.message : String(error || 'Unknown error');
  const haystack = `${message}\n${stderrTail}`;
  if (AUTH_PATTERN.test(haystack)) {
    return `${agent.label} is not signed in. ${agent.loginHint}`;
  }
  const tail = String(stderrTail || '').trim().split('\n').slice(-3).join(' ').slice(0, 400);
  return tail && !message.includes(tail) ? `${agent.label} failed: ${message} (${tail})` : `${agent.label} failed: ${message}`;
};

/** Keep the last few KB of stderr for error reports. */
const appendTail = (tail, chunk, limit = 4000) => {
  const next = `${tail}${chunk}`;
  return next.length > limit ? next.slice(next.length - limit) : next;
};

// Session modes that make the agent ask (and so be refused) before changing anything,
// most restrictive first. Codex: read-only. Claude Code / Antigravity: default (manual).
// Never "plan": Claude then answers with a plan instead of the screenplay.
const RESTRICTED_MODES = ['read-only', 'readonly', 'default', 'manual', 'ask'];

/**
 * The mode a text-only session should switch to, from the `modes` of an ACP session/new
 * result. null when the current mode is already restricted or none is offered.
 */
const pickRestrictedMode = (modes) => {
  const available = (modes && Array.isArray(modes.availableModes) ? modes.availableModes : []).map((mode) => mode.id);
  const best = RESTRICTED_MODES.find((id) => available.includes(id));
  if (!best || best === (modes && modes.currentModeId)) return null;
  return best;
};

const isRestrictedMode = (modeId) => RESTRICTED_MODES.includes(modeId);

/**
 * Extra session/new params for a text-only turn.
 *
 * Claude Code: claude-agent-acp merges `_meta.claudeCode.options` over its own defaults, which
 * load the user's settings (`settingSources: ['user', 'project', 'local']`), user MCP servers and
 * all built-in tools. For a writer turn we load no settings files (so no allow rules, hooks or
 * CLAUDE.md), use only the MCP servers we pass (none), and expose no built-in tools at all.
 * Sign-in still comes from the CLI's own login.
 *
 * Codex: see textOnlyEnv (its config.toml's MCP servers turned off by name, no web search). Codex and Antigravity otherwise keep
 * the user's own config; their turns also rely on a confirmed read-only mode (textOnlyModePlan),
 * the rejected permission requests, the empty temp folder and no client fs. Reads the read-only
 * sandbox allows (files outside the temp folder) are not prevented.
 */
/**
 * Extra `agy acp` flags for a text-only writer turn, taken only from what this agy's own
 * `agy acp --help` lists (R5-5): an unknown flag would stop an older agy from starting.
 * - `--sandbox` (documented): terminal sandbox restrictions on, in case a tool call slips through.
 * - `--disable-telemetry` (documented): no telemetry for these turns.
 * - `--include-default-customizations=false` (listed by agy's help, not in Google's docs): no
 *   built-in skills or plugins.
 */
const antigravityTextOnlyFlags = (helpText) => {
  const help = String(helpText || '');
  const has = (flag) => new RegExp(`(^|\\s)${flag}(?![\\w-])`, 'm').test(help);
  return [
    ...(has('--sandbox') ? ['--sandbox'] : []),
    ...(has('--disable-telemetry') ? ['--disable-telemetry'] : []),
    ...(has('--include-default-customizations') ? ['--include-default-customizations=false'] : []),
  ];
};

const textOnlySessionParams = (agentId) => {
  // persistSession: false, or every text turn leaves a session transcript in ~/.claude/projects/.
  if (agentId === 'claude-code') return { _meta: { claudeCode: { options: { settingSources: [], strictMcpConfig: true, tools: [], persistSession: false } } } };
  // Antigravity: ask for no built-in tools (review 5, R5-5). The reviewer found this key in the agy
  // binary; it is not verified here, and an agent that does not know a _meta key ignores it.
  if (agentId === 'antigravity') return { _meta: { disableBuiltInTools: true } };
  return {};
};

/**
 * What a text-only session must do about its mode, from session/new's `modes`:
 * { switchTo } to change mode, {} when already restricted, or { error } to refuse the turn.
 * Fails closed: an agent that reports no modes, or none of them read-only, is not used for text
 * steps (it could act without asking). Claude Code is isolated by its session options instead
 * (no tools at all), so it may run without modes.
 */
const textOnlyModePlan = (agentId, modes) => {
  const switchTo = pickRestrictedMode(modes);
  if (switchTo) return { switchTo };
  const current = modes && modes.currentModeId;
  if (current && isRestrictedMode(current)) return {};
  if (agentId === 'claude-code' && !current) return {};
  return {
    error: current
      ? `could not switch to a read-only mode (current mode: ${current})`
      : 'reported no session modes, so a read-only mode cannot be confirmed; text steps need one',
  };
};

/**
 * The mode of a chat (#260). Codex starts in "Auto review", where a model says yes for the user: in "read-only" it asks the user
 * before it changes a file or uses the network. Without it, no chat. The others keep the mode that the user set in them.
 */
const CODEX_CHAT_MODE = 'read-only';
const chatModePlan = (agentId, modes) => {
  if (agentId !== 'codex' || modes?.currentModeId === CODEX_CHAT_MODE) return {};
  if (modes?.availableModes?.some?.(({ id }) => id === CODEX_CHAT_MODE)) return { switchTo: CODEX_CHAT_MODE };
  return { error: 'Codex offers no mode in which it asks you before it acts, so the chat was not started. Update Codex and the app.' };
};
/** The mode from the first moment, for the adapter of Codex. */
const chatEnv = (agentId) => (agentId === 'codex' ? { INITIAL_AGENT_MODE: CODEX_CHAT_MODE } : {});

/** A TOML key or table-name part: bare, or a basic/literal quoted string. */
const tomlKeyPart = (raw) => {
  const text = raw.trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) return text.slice(1, -1);
  return text;
};
/** A name in double quotes with a letter written in another way: it would be read as another name. */
const ESCAPED = /"[^"]*\\/;
/** The keys of `{ a = …, "b" = { … } }` in one line, or null when it is not one whole. */
const inlineTableKeys = (text) => {
  const keys = [];
  let [depth, quote, from] = [0, '', 0];
  for (let at = 0; at < text.length; at += 1) {
    const letter = text[at];
    if (quote) { if (letter === '\\' && quote === '"') at += 1; else if (letter === quote) quote = ''; continue; }
    if (letter === '"' || letter === "'") quote = letter;
    else if (letter === '{' || letter === '[') { depth += 1; if (depth === 1) from = at + 1; }
    else if (letter === '}' || letter === ']') { depth -= 1; if (!depth) return /^\s*(#.*)?$/.test(text.slice(at + 1)) ? keys : null; }
    else if (letter === ',' && depth === 1) from = at + 1;
    else if (letter === '=' && depth === 1 && from >= 0) { if (ESCAPED.test(text.slice(from, at))) return null; keys.push(splitTomlKey(text.slice(from, at).trim())[0]); from = -1; }
  }
  return null;
};
const NOT_READ = 'The MCP servers in the config.toml of Codex are written in a way this app cannot read, so it could not turn them off and nothing was sent. Write each one as a [mcp_servers.name] table.';
const splitTomlKey = (key) => (key.match(/"[^"]*"|'[^']*'|[^.]+/g) || []).map(tomlKeyPart);

/**
 * The MCP server names a Codex config.toml defines (only the names: nothing else is read or kept):
 * [mcp_servers.NAME] tables (and their sub-tables), NAME = { ... } under [mcp_servers], and dotted
 * mcp_servers.NAME.key = ... at the top level. Comment lines are skipped.
 */
const codexMcpServerNames = (tomlText) => {
  // A name with its letters written by their numbers would not be seen.
  if (/^\s*(?:\[\[?\s*)?"[^"\n]*\\u/im.test(String(tomlText || ''))) throw new Error(NOT_READ);
  const names = new Set();
  let table = [];
  for (const rawLine of String(tomlText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const header = line.match(/^\[\[?\s*((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\]"'])+?)\s*\]\]?/);
    if (header) {
      table = splitTomlKey(header[1]);
      if (table[0] === 'mcp_servers' && ESCAPED.test(header[1])) throw new Error(NOT_READ);
      if (table[0] === 'mcp_servers' && table[1]) names.add(table[1]);
      continue;
    }
    const assignment = line.match(/^((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^="'])+?)\s*=/);
    if (!assignment) continue;
    const key = [...table, ...splitTomlKey(assignment[1])];
    if (key[0] === 'mcp_servers' && ESCAPED.test(assignment[1])) throw new Error(NOT_READ);
    if (key[0] === 'mcp_servers' && key.length === 1) {
      const inside = inlineTableKeys(line.slice(assignment[0].length).trim());
      if (!inside) throw new Error(NOT_READ);
      inside.forEach((name) => names.add(name));
      continue;
    }
    if (key[0] === 'mcp_servers' && key[1] && key.length >= 2) names.add(key[1]);
  }
  return [...names];
};

/**
 * Extra environment for a text-only turn. Codex: codex-acp passes CODEX_CONFIG to every new
 * thread as config overrides, merged into the user's config. An empty mcp_servers table therefore
 * disabled nothing (review 6, M6; checked with codex app-server 0.174: the servers still started).
 * Each server the user's config.toml defines is turned off by name (enabled = false: checked, none
 * starts), this editor's tool server included. Only names that exist are listed: an override for
 * an unknown server makes the thread fail to start. web_search = "disabled" at the top level is the
 * key Codex names for this. No AGENTS.md of the folders around is read, and it gets no shell: a step that only writes text needs none (#273). Sign-in is untouched (Codex reads its own login).
 */
const textOnlyEnv = (agentId, { codexConfigText } = {}) => {
  if (agentId !== 'codex') return {};
  const servers = Object.fromEntries(codexMcpServerNames(codexConfigText).map((name) => [name, { enabled: false }]));
  return { CODEX_CONFIG: JSON.stringify({ ...(Object.keys(servers).length ? { mcp_servers: servers } : {}), web_search: 'disabled', project_doc_max_bytes: 0, project_root_markers: [], features: { shell_tool: false } }) };
};

/** The settings of a folder can run commands (hooks), and the folder may come from someone else (#120): only the user's own. */
const chatSessionParams = (agentId) => (agentId === 'claude-code' ? { _meta: { claudeCode: { options: { settingSources: ['user'] } } } } : {});

module.exports = { chatEnv, chatModePlan, chatSessionParams, antigravityTextOnlyFlags, writerActivity, mergeActivity, textOnlyModePlan, textOnlyEnv, codexMcpServerNames, textOnlySessionParams, findBinary, needsShell, cmdShimTarget, directExecutable, messageChunkText, rejectOutcome, describeAgentError, appendTail, pickRestrictedMode, isRestrictedMode };
