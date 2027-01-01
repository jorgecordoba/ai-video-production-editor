const test = require('node:test');
const assert = require('node:assert/strict');
const { agentEnv: build, programEnv } = require('./agent-env');

const agentEnv = (id, source, options = {}) => build(id, { source, platform: 'linux', ...options });

const source = {
  PATH: '/bin', HOME: '/home/me', https_proxy: 'http://proxy', LC_ALL: 'C', XDG_RUNTIME_DIR: '/run', SystemRoot: 'C:\\Windows',
  GITHUB_TOKEN: 's', DATABASE_URL: 's', AWS_SECRET_ACCESS_KEY: 's', NODE_OPTIONS: '--require x',
  ANTHROPIC_API_KEY: 'a', CLAUDE_CONFIG_DIR: 'c', OPENAI_API_KEY: 'o', CODEX_HOME: 'x', GEMINI_API_KEY: 'g',
};
const system = ['HOME', 'LC_ALL', 'PATH', 'SystemRoot', 'XDG_RUNTIME_DIR', 'https_proxy'];

test('an agent gets the system variables and its own, never another tool\'s secrets (#20)', () => {
  assert.deepEqual(Object.keys(agentEnv('claude-code', source)).sort(), [...system, 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR'].sort());
  assert.deepEqual(Object.keys(agentEnv('codex', source)).sort(), [...system, 'OPENAI_API_KEY', 'CODEX_HOME'].sort());
  assert.deepEqual(Object.keys(agentEnv('antigravity', source)).sort(), [...system, 'GEMINI_API_KEY'].sort());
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

test('a program the user installed gets everything except what looks like a secret (#20)', () => {
  const kept = {
    PATH: '/bin', HOME: '/home/me', PWD: '/x', CUDA_VISIBLE_DEVICES: '0', PYTHONPATH: '/p', TOKENIZERS_PARALLELISM: 'false', HF_HOME: '/hf', foundry_LICENSE: '4101@host', XAUTHORITY: '/x',
    GNOME_KEYRING_CONTROL: '/k', HTTPS_PROXY: 'http://u:p@proxy', PIP_INDEX_URL: 'https://u:p@pypi.local', KEYBOARD_LAYOUT: 'es', OFX_PLUGIN_PATH: '/ofx',
  };
  const secrets = {
    SSH_AUTH_SOCK: '/s', DOCKER_AUTH_CONFIG: 's', API_KEY1: 's', KUBECONFIG: '/k', SLACK_WEBHOOK_URL: 's', PGPASSFILE: '/p', CONN: 'Server=x;Password=y', MISC: 'ghp_abcdefghijklmnop',
    GITHUB_TOKEN: 's', HF_TOKEN: 's', OPENAI_API_KEY: 's', AWS_SECRET_ACCESS_KEY: 's', AWS_ACCESS_KEY_ID: 's', DB_PASSWORD: 's', PGPASSWORD: 's', APIKEY: 's', npm_config__auth: 's', GH_PAT: 's',
    GOOGLE_APPLICATION_CREDENTIALS: 's', DATABASE_URL: 'postgres://u:p@h/db', REDIS: 'redis://:p@h', MY_KEYS: 's',
  };
  assert.deepEqual(programEnv({ ...kept, ...secrets }), kept);
  assert.equal(programEnv({ ...secrets, AVS_AGENT_ENV: 'hf_token' }).HF_TOKEN, 's', 'the user can add one');
});

test('connection strings and tokens without a known name are secrets too (#273)', () => {
  const secrets = { AZURE_STORAGE_CONNECTION_STRING: 'x', DB_CONN_STR: 'x', STORE: 'DefaultEndpointsProtocol=https;AccountName=a;AccountKey=b', PG: 'postgresql://h/db?user=u&password=p', REPO: 'https://abcdef@host/x', A: 'gho_abcdefghijklmnop', B: 'npm_abcdefghijklmnop', C: 'sk_live_abcdefghijklmnop' };
  const kept = { PATH: '/bin', CONNECTIONS: '4', HOMEPAGE: 'https://host/a?b=c', MAIL: 'me@host' };
  assert.deepEqual(programEnv({ ...secrets, ...kept }), kept);
});
