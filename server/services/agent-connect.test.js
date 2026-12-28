const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

test('a connection of the old desktop app is told from one of this program, so it can be made again (#123)', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-connect-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const run = `const { status } = require(${JSON.stringify(path.join(__dirname, 'agent-connect.js'))}); console.log(JSON.stringify(status().clients.map(({ id, connected, isOld }) => [id, connected, isOld])))`;
  const look = () => {
    const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: home, STUDIO_CONNECT_FILE: path.join(home, 'studio-connect.json') };
    return JSON.parse(execFileSync(process.execPath, ['-e', run], { env, cwd: home, encoding: 'utf8' })).slice(0, 2);
  };
  const connect = (command, toml) => {
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'ai-video-studio': { type: 'stdio', command } } }));
    fs.writeFileSync(path.join(home, 'config.toml'), `[mcp_servers.other]\ncommand = "x"\n\n[mcp_servers.ai-video-studio] # Studio\nargs = ["a"]\n${toml}\n\n[mcp_servers.last]\ncommand = "y"\n`);
  };
  assert.deepEqual(look(), [['claude-code', false, false], ['codex', false, false]]);
  for (const toml of [`command = ${JSON.stringify(process.execPath)}`, `command = '${process.execPath}'`]) {
    connect(process.execPath, toml);
    assert.deepEqual(look(), [['claude-code', true, false], ['codex', true, false]]);
  }
  for (const toml of ['command = "/opt/AI Video Studio/ai-video-studio"', 'command = "C:\\\\Apps\\\\studio.exe"', '']) {
    connect('/opt/AI Video Studio/ai-video-studio', toml);
    assert.deepEqual(look(), [['claude-code', true, true], ['codex', true, true]]);
  }
});
