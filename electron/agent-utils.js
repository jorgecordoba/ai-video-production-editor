// Pure helpers for local-agents.js, kept free of Electron so node:test can load them.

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
 * Codex and Antigravity have no equivalent here: they keep the user's own config (e.g. Codex
 * config.toml and its MCP servers). Their turns rely on the restricted mode, the rejected
 * permission requests, the empty temp folder and no client fs; reads the sandbox allows are not
 * prevented.
 */
const textOnlySessionParams = (agentId) => (agentId === 'claude-code'
  // persistSession: false, or every text turn leaves a session transcript in ~/.claude/projects/.
  ? { _meta: { claudeCode: { options: { settingSources: [], strictMcpConfig: true, tools: [], persistSession: false } } } }
  : {});

module.exports = { textOnlySessionParams, findBinary, needsShell, messageChunkText, rejectOutcome, describeAgentError, appendTail, pickRestrictedMode, isRestrictedMode };
