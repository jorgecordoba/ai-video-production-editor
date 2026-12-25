const test = require('node:test');
const assert = require('node:assert/strict');
const { agentEnv: build } = require('./agent-env');

const agentEnv = (id, source, options = {}) => build(id, { source, platform: 'linux', ...options });

const source = {
  PATH: '/bin', HOME: '/home/me', https_proxy: 'http://proxy', LC_ALL: 'C', XDG_RUNTIME_DIR: '/run', SystemRoot: 'C:\\Windows',
  GITHUB_TOKEN: 's', DATABASE_URL: 's', AWS_SECRET_ACCESS_KEY: 's', NODE_OPTIONS: '--require x', ELECTRON_RUN_AS_NODE: '1',
  ANTHROPIC_API_KEY: 'a', CLAUDE_CONFIG_DIR: 'c', OPENAI_API_KEY: 'o', CODEX_HOME: 'x', GEMINI_API_KEY: 'g',
};
const system = ['HOME', 'LC_ALL', 'PATH', 'SystemRoot', 'XDG_RUNTIME_DIR', 'https_proxy'];

test('an agent gets the system variables and its own, never another tool\'s secrets (#20)', () => {
  assert.deepEqual(Object.keys(agentEnv('claude-code', source)).sort(), [...system, 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR'].sort());
  assert.deepEqual(Object.keys(agentEnv('codex', source)).sort(), [...system, 'OPENAI_API_KEY', 'CODEX_HOME'].sort());
  assert.deepEqual(Object.keys(agentEnv('antigravity', source)).sort(), [...system, 'GEMINI_API_KEY'].sort());
  assert.deepEqual(Object.keys(agentEnv('notebooklm', { ...source, UV_CACHE_DIR: 'u' })).sort(), [...system, 'UV_CACHE_DIR'].sort());
  assert.deepEqual(Object.keys(agentEnv(null, source)).sort(), [...system].sort());
});

test('Claude Code on a cloud account gets that cloud\'s variables only when set up so', () => {
  assert.equal(agentEnv('claude-code', { ...source, CLAUDE_CODE_USE_BEDROCK: '1' }).AWS_SECRET_ACCESS_KEY, 's');
  assert.equal(agentEnv('claude-code', { ...source, CLAUDE_CODE_USE_BEDROCK: '0' }).AWS_SECRET_ACCESS_KEY, undefined);
  assert.equal(agentEnv('codex', { ...source, CLAUDE_CODE_USE_BEDROCK: '1' }).AWS_SECRET_ACCESS_KEY, undefined);
});

test('the user can name more variables to pass on', () => {
  const env = agentEnv('codex', { ...source, AVS_AGENT_ENV: 'GITHUB_TOKEN, MY_KEY' });
  assert.equal(env.GITHUB_TOKEN, 's');
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(agentEnv(null, { ...source, AVS_AGENT_ENV: 'GITHUB_TOKEN' }).GITHUB_TOKEN, undefined);
});

test('"FALSE" does not turn a cloud on', () => {
  for (const off of ['FALSE', ' ', 'off']) assert.equal(agentEnv('claude-code', { ...source, CLAUDE_CODE_USE_BEDROCK: off }).AWS_SECRET_ACCESS_KEY, undefined, off);
});

test('Windows: one PATH, whatever its capitals', () => {
  const env = { ...agentEnv('codex', { Path: 'C:\\old', codex_config: '{}', avs_agent_env: 'my_key', My_Key: 'k', Secret: 's' }, { platform: 'win32' }), PATH: 'C:\\new' };
  assert.deepEqual(env, { PATH: 'C:\\new', CODEX_CONFIG: '{}', MY_KEY: 'k' });
});
