/**
 * The environment of the agent CLIs (#20). They used to inherit everything the app was started with,
 * so a token exported for another tool (GITHUB_TOKEN, a database password) reached the agent and every
 * command it runs. They get what a program needs to run, plus their own settings.
 */
const SYSTEM = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LANGUAGE', 'TZ', 'TERM', 'COLORTERM', 'TMPDIR', 'TMP', 'TEMP',
  // Windows
  'USERPROFILE', 'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'ALLUSERSPROFILE', 'PUBLIC',
  'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432',
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT', 'OS', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PSMODULEPATH',
  // Linux and macOS: desktop session and keyring, where the CLIs keep their sign-in
  'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'DESKTOP_SESSION', 'GNOME_KEYRING_CONTROL', '__CF_USER_TEXT_ENCODING', 'BROWSER',
  'WSL_DISTRO_NAME', 'WSL_INTEROP', 'WSLENV',
  // Company networks
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_SYSTEM_CA', 'NODE_USE_ENV_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'REQUESTS_CA_BUNDLE', 'CURL_CA_BUNDLE',
  // Node version managers: an npm-installed CLI needs them to start
  'NVM_DIR', 'NVM_BIN', 'NVM_HOME', 'NVM_SYMLINK', 'VOLTA_HOME', 'FNM_DIR', 'FNM_MULTISHELL_PATH', 'ASDF_DIR', 'ASDF_DATA_DIR', 'MISE_DATA_DIR', 'PNPM_HOME', 'BUN_INSTALL',
]);
const SYSTEM_PREFIXES = ['LC_', 'XDG_'];

/** Each agent's own settings and sign-in variables. */
const AGENT_PREFIXES = {
  'claude-code': ['ANTHROPIC_', 'CLAUDE_'],
  codex: ['OPENAI_', 'CODEX_', 'AZURE_OPENAI_'],
  notebooklm: ['NOTEBOOKLM_', 'UV_'], // the NotebookLM MCP server (mcp-client.js), run with uv
  antigravity: ['ANTIGRAVITY_', 'AGY_', 'GEMINI_', 'GOOGLE_', 'CLOUDSDK_', 'GCLOUD_'],
};
/** Claude Code through a cloud account signs in with that cloud's variables, only when it is set up so. */
const CLOUD_PREFIXES = {
  CLAUDE_CODE_USE_BEDROCK: ['AWS_'],
  CLAUDE_CODE_USE_VERTEX: ['GOOGLE_', 'CLOUDSDK_', 'CLOUD_ML_', 'GCLOUD_', 'VERTEX_'],
  CLAUDE_CODE_USE_FOUNDRY: ['AZURE_'],
};

/** Extra names the user wants to pass on, for a custom sign-in or an MCP server of their own: AVS_AGENT_ENV="MY_KEY,OTHER". */
const extraNames = (source) => new Set(String(source.AVS_AGENT_ENV || '').split(/[\s,;]+/).filter(Boolean).map((name) => name.toUpperCase()));

const isOn = (value) => !/^(|0|false|no|off)$/i.test(String(value ?? '').trim());

/**
 * `agentId` null: only what a program needs (version checks). On Windows, where names ignore case, they come back in capitals:
 * a "Path" left next to the PATH the caller sets would make it unclear which one counts.
 */
const agentEnv = (agentId, { source = process.env, platform = process.platform } = {}) => {
  const all = platform === 'win32' ? Object.fromEntries(Object.entries(source).map(([name, value]) => [name.toUpperCase(), value])) : source;
  const prefixes = [...SYSTEM_PREFIXES, ...(AGENT_PREFIXES[agentId] || [])];
  if (agentId === 'claude-code') {
    for (const [flag, cloud] of Object.entries(CLOUD_PREFIXES)) if (isOn(all[flag])) prefixes.push(...cloud);
  }
  const added = agentId ? extraNames(all) : new Set();
  return Object.fromEntries(Object.entries(all).filter(([name, value]) => {
    const upper = name.toUpperCase(); // http_proxy counts as HTTP_PROXY
    return value !== undefined && (SYSTEM.has(upper) || added.has(upper) || prefixes.some((prefix) => upper.startsWith(prefix)));
  }));
};

const SECRET_NAME = /(^|[_-]|API|ACCESS|PRIVATE|SECRET)KEYS?([_-]|\d|$)|TOKENS?([_-]|\d|$)|SECRET|PASSW|PASSPHRASE|CREDENTIAL|COOKIE|WEBHOOK|(^|[_-])(PASS|PWD|AUTH|OAUTH2?|PAT|DSN|JWT|BEARER|CREDS|NETRC|KUBECONFIG)([_-]|$)|^PGPASS|^GPG_AGENT_INFO$/i;
/** user:password@ inside an address, as in DATABASE_URL. A proxy or a package index needs its own to work. */
const SECRET_VALUE = /:\/\/[^/\s:@]*:[^/\s@]+@|(^|[;\s])(password|pwd)=|^(ghp_|github_pat_|glpat-|sk-|xox[bp]-|hf_|AIza|AKIA|ASIA)[\w-]{12}|-----BEGIN /i;
const NEEDS_SIGN_IN = /PROXY$|INDEX_URL$/i;

/**
 * For programs the user installed (ComfyUI, Python tools, OFX plug-ins): everything except what looks like a secret.
 * They need graphics card, Python and licence variables nobody can list. AVS_AGENT_ENV adds names here too (HF_TOKEN).
 */
const programEnv = (source = process.env) => {
  const added = extraNames({ AVS_AGENT_ENV: Object.entries(source).find(([name]) => name.toUpperCase() === 'AVS_AGENT_ENV')?.[1] });
  return Object.fromEntries(Object.entries(source).filter(([name, value]) => added.has(name.toUpperCase())
    || name.toUpperCase() === 'PWD'
    || !(SECRET_NAME.test(name) || (SECRET_VALUE.test(String(value)) && !NEEDS_SIGN_IN.test(name)))));
};

module.exports = { agentEnv, programEnv };
