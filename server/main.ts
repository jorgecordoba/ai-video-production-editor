/** Starts the local server: `node dist-server/main.js [--root FOLDER]… [--port N] [--no-open]`. */
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { startStudioServer } from './studioServer.ts';

const HELP = `AI Video Studio, local server

  --root FOLDER   A folder where projects may be. Repeat it for more. Also STUDIO_ROOTS, separated by "${process.platform === 'win32' ? ';' : ':'}".
                  Without any: your home folder.
  --port N        4310 by default. Also STUDIO_PORT.
  --data FOLDER   Where the app keeps its settings. Also STUDIO_DATA.
  --no-open       Do not open the browser.
  --no-agents     Without the agents of this computer (Claude Code, Codex, Antigravity) nor /mcp. Also STUDIO_AGENTS=off.
                  In a container they are off unless STUDIO_AGENTS=on.`;

/** An isolated server has none: their programs and sign-ins are in the computer around it. */
const hasAgents = () => {
  const chosen = (process.env.STUDIO_AGENTS ?? '').trim().toLowerCase();
  if (chosen) return ['on', '1', 'true', 'yes'].includes(chosen);
  return !process.env.KUBERNETES_SERVICE_HOST && !['/.dockerenv', '/run/.containerenv'].some((mark) => existsSync(mark));
};

const defaultData = () => (process.platform === 'win32' ? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'ai-video-studio-server')
  : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', 'ai-video-studio-server')
    : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'ai-video-studio-server'));

/** The program that opens an address or a folder, never through a shell. */
const openWithSystem = (target: string) => new Promise<string>((done) => {
  const [program, ...args] = process.platform === 'win32' ? ['explorer.exe', target] : [process.platform === 'darwin' ? 'open' : 'xdg-open', target];
  const child = spawn(program, args, { detached: true, stdio: 'ignore' });
  child.once('error', () => done('No program to open it was found on this computer.'));
  child.once('spawn', () => { child.unref(); done(''); });
});

const main = async () => {
  const { values } = parseArgs({ options: { root: { type: 'string', multiple: true }, port: { type: 'string' }, data: { type: 'string' }, 'no-open': { type: 'boolean' }, 'no-agents': { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) return console.log(HELP);
  const named = values.root ?? process.env.STUDIO_ROOTS?.split(process.platform === 'win32' ? ';' : ':').filter(Boolean) ?? [];
  const port = Number(values.port ?? process.env.STUDIO_PORT ?? 4310);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port is a number from 0 to 65535.');
  const roots = named.length ? named : [homedir()];
  const agents = !values['no-agents'] && hasAgents();
  const dataFolder = resolve(values.data ?? process.env.STUDIO_DATA ?? defaultData());
  const server = await startStudioServer({
    dataFolder,
    roots,
    port,
    dist: join(__dirname, '..', 'dist'),
    openPath: openWithSystem,
    agents,
  }).catch((error) => { throw error.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Is the app running already? Choose another one with --port.`) : error; });

  const invite = () => {
    const address = server.startAddress();
    console.log(`\nOpen this address in your browser. It works once:\n  ${address}`);
    return address;
  };
  console.log(`AI Video Studio is at ${server.origin}, only for this computer.\nProjects can be in: ${roots.map((folder) => resolve(folder)).join(', ')}`);
  console.log(agents ? `Agents of this computer can use it at ${server.origin}/mcp (Settings → Claude & Codex).` : 'Agents of this computer are off.');
  invite();
  const page = join(dataFolder, `start-${randomBytes(6).toString('hex')}.html`);
  const forgetPage = () => rmSync(page, { force: true });
  if (!values['no-open'] && existsSync(join(__dirname, '..', 'dist', 'index.html'))) {
    // Not the address itself: other users of this computer can see how a program was started.
    writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>AI Video Studio</title><meta http-equiv="refresh" content="0;url=${server.startAddress()}">`, { mode: 0o600, flag: 'wx' });
    setTimeout(forgetPage, 60_000).unref();
    void openWithSystem(page);
    console.log('If the browser does not open the app by itself, use the address above.'); // one installed as a Snap cannot read that file
  }
  if (process.stdin.isTTY) {
    console.log('Press Enter for another address, Ctrl+C to stop.');
    process.stdin.on('data', invite);
  }
  let isStopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
    if (isStopping) process.exit(1);
    isStopping = true;
    forgetPage();
    void server.close().finally(() => process.exit(0));
  });
};

process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
main().catch((error) => { console.error(error.message); process.exit(1); });
