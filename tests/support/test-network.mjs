/** The environment of a test run: the network guard, an empty home, no keys; and what was refused. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), 'network-guard.cjs');
/** Keys and sign-ins of the user, and proxies: a local one would hide where a request goes. */
const PRIVATE = /key|token|secret|passw|credential|proxy|codex|claude|anthropic|openai|gemini|google|aws|azure/i;

export const testNetworkEnv = (env = process.env) => {
  const folder = mkdtempSync(join(tmpdir(), 'studio-tests-'));
  for (const name of ['home', 'tmp']) mkdirSync(join(folder, name));
  const home = join(folder, 'home');
  const temp = join(folder, 'tmp');
  return {
    ...Object.fromEntries(Object.entries(env).filter(([name]) => !PRIVATE.test(name) && !/^XDG_/.test(name))),
    // The local agents would find the user's sign-in in the real home.
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TMPDIR: temp, TMP: temp, TEMP: temp,
    NODE_OPTIONS: `--require ${JSON.stringify(GUARD)}`,
    TEST_NETWORK_LOG: join(folder, 'network.log'),
  };
};

/** Reads the log once and deletes the folder of the run. */
export const networkAttempts = ({ TEST_NETWORK_LOG: log }) => {
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  rmSync(dirname(log), { recursive: true, force: true, maxRetries: 5 });
  return [...new Set(lines)];
};
