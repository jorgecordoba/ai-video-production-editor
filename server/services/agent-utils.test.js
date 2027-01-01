const test = require('node:test');
const assert = require('node:assert/strict');

const { textOnlySessionParams, findBinary, needsShell, messageChunkText, rejectOutcome, describeAgentError, appendTail, pickRestrictedMode } = require('./agent-utils');

test('pickRestrictedMode moves Codex from auto review to read-only', () => {
  const modes = { currentModeId: 'agent', availableModes: [{ id: 'read-only' }, { id: 'workspace-write' }, { id: 'agent' }, { id: 'agent-full-access' }] };
  assert.equal(pickRestrictedMode(modes), 'read-only');
});

test('pickRestrictedMode keeps Claude Code in manual mode and never picks plan', () => {
  const modes = { currentModeId: 'default', availableModes: [{ id: 'default' }, { id: 'acceptEdits' }, { id: 'plan' }, { id: 'auto' }, { id: 'bypassPermissions' }] };
  assert.equal(pickRestrictedMode(modes), null);
  assert.equal(pickRestrictedMode({ ...modes, currentModeId: 'auto' }), 'default');
  assert.equal(pickRestrictedMode({ currentModeId: 'auto', availableModes: [{ id: 'plan' }, { id: 'auto' }] }), null);
  assert.equal(pickRestrictedMode(undefined), null);
});

test('findBinary resolves Windows PATHEXT names', () => {
  const files = new Set(['C:\\Users\\me\\.local\\bin\\claude.exe', 'C:\\tools\\agy.cmd']);
  const opts = { envPath: 'C:\\Windows;C:\\Users\\me\\.local\\bin;C:\\tools', platform: 'win32', pathExt: '.COM;.EXE;.BAT;.CMD', exists: (p) => files.has(p) };
  assert.equal(findBinary('claude', opts), 'C:\\Users\\me\\.local\\bin\\claude.exe');
  assert.equal(findBinary('agy', opts), 'C:\\tools\\agy.cmd');
  assert.equal(findBinary('codex', opts), null);
});

test('findBinary uses the bare name and extra paths on POSIX', () => {
  const files = new Set(['/opt/homebrew/bin/codex']);
  assert.equal(findBinary('codex', { envPath: '/usr/bin', extraPaths: ['/opt/homebrew/bin'], platform: 'darwin', exists: (p) => files.has(p) }), '/opt/homebrew/bin/codex');
});

test('needsShell only for Windows batch shims', () => {
  assert.equal(needsShell('C:\\tools\\agy.cmd', 'win32'), true);
  assert.equal(needsShell('C:\\tools\\agy.exe', 'win32'), false);
  assert.equal(needsShell('/usr/bin/agy.cmd', 'linux'), false);
});

test('messageChunkText keeps message text and drops thoughts and tool calls', () => {
  assert.equal(messageChunkText({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'INT. ' } }), 'INT. ');
  assert.equal(messageChunkText({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } }), '');
  assert.equal(messageChunkText({ sessionUpdate: 'tool_call', toolCallId: '1' }), '');
  assert.equal(messageChunkText({ sessionUpdate: 'agent_message_chunk', content: { type: 'image' } }), '');
  assert.equal(messageChunkText(null), '');
});

test('rejectOutcome never grants a permission', () => {
  assert.deepEqual(rejectOutcome([{ optionId: 'a', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_once' }]), { outcome: 'selected', optionId: 'r' });
  assert.deepEqual(rejectOutcome([{ optionId: 'a', kind: 'allow_always' }]), { outcome: 'cancelled' });
  assert.deepEqual(rejectOutcome(undefined), { outcome: 'cancelled' });
});

test('describeAgentError maps auth failures to the login hint', () => {
  const agent = { label: 'Antigravity', loginHint: 'Run `agy` once and sign in.' };
  assert.equal(describeAgentError(new Error('Authentication required'), agent), 'Antigravity is not signed in. Run `agy` once and sign in.');
  assert.equal(describeAgentError(new Error('exited (1)'), agent, 'Error: not logged in'), 'Antigravity is not signed in. Run `agy` once and sign in.');
  assert.equal(describeAgentError(new Error('exited (1)'), agent, 'boom'), 'Antigravity failed: exited (1) (boom)');
});

test('appendTail keeps the newest characters', () => {
  assert.equal(appendTail('abc', 'def', 4), 'cdef');
});

test('textOnlySessionParams isolates Claude Code from user settings, MCP servers and tools', () => {
  assert.deepEqual(textOnlySessionParams('claude-code'), {
    _meta: { claudeCode: { options: { settingSources: [], strictMcpConfig: true, tools: [], persistSession: false } } },
  });
  // No equivalent for the others: nothing extra is sent.
  assert.deepEqual(textOnlySessionParams('codex'), {});
  assert.deepEqual(textOnlySessionParams('antigravity'), { _meta: { disableBuiltInTools: true } }, 'review 5, R5-5');
});

test('text-only turns fail closed without a confirmed read-only mode (review 4, #3)', () => {
  const { textOnlyModePlan } = require('./agent-utils');
  const modes = (current, ...ids) => ({ currentModeId: current, availableModes: ids.map((id) => ({ id })) });
  assert.deepEqual(textOnlyModePlan('codex', modes('auto', 'auto', 'read-only')), { switchTo: 'read-only' });
  assert.deepEqual(textOnlyModePlan('codex', modes('read-only', 'auto', 'read-only')), {});
  assert.match(textOnlyModePlan('antigravity', undefined).error, /no session modes/);
  assert.match(textOnlyModePlan('antigravity', modes('agent', 'agent', 'yolo')).error, /could not switch.*agent/);
  // Claude Code has no tools in a text turn, so it may run without modes; not in an unsafe one.
  assert.deepEqual(textOnlyModePlan('claude-code', undefined), {});
  assert.match(textOnlyModePlan('claude-code', modes('bypassPermissions', 'bypassPermissions')).error, /could not switch/);
});

const TEXT_ONLY = { web_search: 'disabled', project_doc_max_bytes: 0, project_root_markers: [], features: { shell_tool: false } };
test('Codex text turns turn off each configured MCP server by name and web search (review 4, #3; review 6, M6)', () => {
  const { textOnlyEnv, codexMcpServerNames } = require('./agent-utils');
  // An empty mcp_servers table is merged into the user's config and disabled nothing.
  assert.deepEqual(JSON.parse(textOnlyEnv('codex').CODEX_CONFIG), { ...TEXT_ONLY }, 'no servers: none listed (an unknown name fails the thread)');
  const toml = [
    'model = "x"',
    '# [mcp_servers.commented]',
    '[mcp_servers.ai-video-studio]',
    'command = "node"',
    'args = ["a=b", "[mcp_servers.not_a_table]"]',
    '[mcp_servers.ai-video-studio.env]',
    'TOKEN_VAR = "x"',
    '[mcp_servers."quoted.name"]  # note',
    'url = "http://localhost/mcp"',
    '[mcp_servers]',
    'inline = { command = "x" }',
    '[profiles.work.mcp_servers.profile_only]',
    'command = "y"',
    '[other]',
    'mcp_servers = 1',
  ].join('\n') + '\nmcp_servers.top.command = "z"\n';
  assert.deepEqual(codexMcpServerNames(toml), ['ai-video-studio', 'quoted.name', 'inline']);
  assert.deepEqual(codexMcpServerNames('mcp_servers.top.command = "z"'), ['top']);
  assert.deepEqual(JSON.parse(textOnlyEnv('codex', { codexConfigText: toml }).CODEX_CONFIG), {
    mcp_servers: { 'ai-video-studio': { enabled: false }, 'quoted.name': { enabled: false }, inline: { enabled: false } },
    ...TEXT_ONLY,
  });
  assert.deepEqual(textOnlyEnv('claude-code'), {});
  assert.deepEqual(textOnlyEnv('antigravity'), {});
});

const agentUtils = require('./agent-utils');

// Review 4, #18: the Claude Agent SDK starts CLAUDE_CODE_EXECUTABLE without a shell, so an npm
// claude.cmd shim (spawn EINVAL) is replaced by the script or program it runs.
const NPM_SHIM = [
  '@ECHO off',
  'GOTO start',
  ':find_dp0',
  'SET dp0=%~dp0',
  'EXIT /b',
  ':start',
  'SETLOCAL',
  'CALL :find_dp0',
  '',
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ') ELSE (',
  '  SET "_prog=node"',
  '  SET PATHEXT=%PATHEXT:;.JS;=;%',
  ')',
  '',
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*',
].join('\r\n');

test('cmdShimTarget: an npm shim resolves to the CLI script next to it, never to node.exe', () => {
  const cli = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js';
  const deps = { readFile: () => NPM_SHIM, exists: (file) => file === cli || /node\.exe$/i.test(file) };
  assert.equal(agentUtils.cmdShimTarget('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd', deps), cli);
  assert.equal(agentUtils.directExecutable('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd', 'win32', deps), cli);
});

test('cmdShimTarget: absolute targets and .exe work; unknown shims and other files are left alone', () => {
  const exe = 'D:\\tools\\claude\\claude.exe';
  assert.equal(agentUtils.cmdShimTarget('D:\\bin\\claude.cmd', { readFile: () => `@echo off\r\n"${exe}" %*`, exists: (f) => f === exe }), exe);
  assert.equal(agentUtils.cmdShimTarget('D:\\bin\\claude.cmd', { readFile: () => '@echo off\r\nclaude-real %*', exists: () => true }), null);
  assert.equal(agentUtils.cmdShimTarget('D:\\bin\\claude.cmd', { readFile: () => NPM_SHIM, exists: () => false }), null, 'a target that is not on disk is not used');
  assert.equal(agentUtils.directExecutable('D:\\bin\\claude.cmd', 'win32', { readFile: () => 'x', exists: () => false }), 'D:\\bin\\claude.cmd', 'unresolved: unchanged');
  assert.equal(agentUtils.directExecutable('C:\\bin\\claude.exe', 'win32'), 'C:\\bin\\claude.exe');
  assert.equal(agentUtils.directExecutable('/usr/local/bin/claude', 'linux'), '/usr/local/bin/claude');
});

test('writerActivity keeps text, thoughts, tool calls and plans; mergeActivity joins pieces', () => {
  const { writerActivity, mergeActivity } = agentUtils;
  assert.deepEqual(writerActivity({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } }), { kind: 'text', text: 'Hi' });
  assert.deepEqual(writerActivity({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hm' } }), { kind: 'thought', text: 'hm' });
  assert.deepEqual(writerActivity({ sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Read', status: 'pending', rawInput: { secret: 1 } }), { kind: 'tool', id: 'c1', title: 'Read', status: 'pending' });
  assert.deepEqual(writerActivity({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'failed' }), { kind: 'tool', id: 'c1', status: 'failed' });
  assert.deepEqual(writerActivity({ sessionUpdate: 'plan', entries: [{ content: 'a', status: 'pending', priority: 'high' }] }), { kind: 'plan', entries: [{ content: 'a', status: 'pending' }] });
  assert.equal(writerActivity({ sessionUpdate: 'current_mode_update', currentModeId: 'x' }), null);
  assert.equal(writerActivity({ sessionUpdate: 'agent_message_chunk', content: { type: 'image' } }), null);
  assert.deepEqual(mergeActivity([{ kind: 'text', text: 'a' }, { kind: 'text', text: 'b' }, { kind: 'thought', text: 'c' }, { kind: 'text', text: 'd' }]), [{ kind: 'text', text: 'ab' }, { kind: 'thought', text: 'c' }, { kind: 'text', text: 'd' }]);
});

test('Antigravity text-only flags come only from what agy acp --help lists (R5-5)', () => {
  const help = 'Usage:\n  agy acp [flags]\n\nFlags:\n      --agent string\n      --sandbox                 Run with terminal sandbox restrictions enabled\n      --disable-telemetry       Disable telemetry for this server\n      --include-default-customizations   Include built-in skills and plugins (default true)\n';
  assert.deepEqual(agentUtils.antigravityTextOnlyFlags(help), ['--sandbox', '--disable-telemetry', '--include-default-customizations=false']);
  assert.deepEqual(agentUtils.antigravityTextOnlyFlags('Flags:\n      --sandboxed-shell\n      --agent string'), [], 'a longer flag name is not a match');
  assert.deepEqual(agentUtils.antigravityTextOnlyFlags(null), [], 'no help (old agy, probe failed): no extra flags');
});

test('a chat of Codex asks the user, or does not start (#260)', () => {
  const { chatEnv, chatModePlan } = require('./agent-utils');
  assert.deepEqual(chatModePlan('codex', { currentModeId: 'auto', availableModes: [{ id: 'auto' }, { id: 'read-only' }] }), { switchTo: 'read-only' });
  assert.deepEqual(chatModePlan('codex', { currentModeId: 'read-only' }), {});
  for (const modes of [undefined, { currentModeId: 'auto', availableModes: [{ id: 'auto' }] }]) assert.match(chatModePlan('codex', modes).error, /was not started/);
  assert.deepEqual(chatModePlan('claude-code', undefined), {});
  assert.deepEqual([chatEnv('codex'), chatEnv('claude-code')], [{ INITIAL_AGENT_MODE: 'read-only' }, {}]);
});

test('Codex servers in one inline table are turned off too, and what cannot be read stops the turn (#273)', () => {
  const { textOnlyEnv, codexMcpServerNames } = require('./agent-utils');
  assert.deepEqual(codexMcpServerNames('mcp_servers = { docs = { command = "x", args = ["a=b", "}"] }, "b.c" = { url = "y" } } # mine'), ['docs', 'b.c']);
  assert.deepEqual(codexMcpServerNames('mcp_servers = {}'), []);
  assert.throws(() => codexMcpServerNames('mcp_servers = { docs = { command = "x" }'), /could not turn them off/);
  assert.throws(() => codexMcpServerNames('"mcp\\u005fservers".docs.command = "x"'), /could not turn them off/);
  for (const text of ['[mcp_servers."\\u0066oo"]', 'mcp_servers = { "\\u0066oo" = { command = "x" } }', 'mcp_servers."a\\"b".command = "x"']) assert.throws(() => codexMcpServerNames(text), /could not turn them off/, text);
  assert.deepEqual(codexMcpServerNames('[projects."C:\\\\Users\\\\u"]\ntrust_level = "trusted"\n[mcp_servers."a]b"]\ncommand = "x"'), ['a]b'], 'the folders of Windows are no servers');
  const config = JSON.parse(textOnlyEnv('codex').CODEX_CONFIG);
  assert.deepEqual([config.project_doc_max_bytes, config.project_root_markers, config.features.shell_tool], [0, [], false]);
});
