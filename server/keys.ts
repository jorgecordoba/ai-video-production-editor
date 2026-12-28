/**
 * The user's API keys (#119): in a file that only the user can read, or given where the server is started. No operation
 * returns one, and file-access.js refuses the file by its name.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chmod, lstat, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { KEPT_KEY, KEY_OWNERS, NOT_A_KEY, PROVIDER_KEYS, type KeyOwner, type KeyState } from '../src/backend/providerKeys.ts';

const FILE = 'provider-keys.json';
type Run = (program: string, args: string[]) => Promise<{ stdout: string }>;

/** It is written in the headers of requests, and looked for in answers: a short one would be found everywhere. */
const problemOf = (key: string) => (key.includes(KEPT_KEY) ? 'Clear the field first, then paste the new key.' : !/^[\x21-\x7e]{8,2000}$/.test(key) ? NOT_A_KEY : '');

/** STUDIO_FAL_API_KEY, or STUDIO_FAL_API_KEY_FILE with the path of a mounted secret. With "STUDIO_": a key that is there for another program is not spent. */
const keysOfEnvironment = (env: NodeJS.ProcessEnv) => {
  const found: Partial<Record<KeyOwner, string>> = {};
  for (const owner of KEY_OWNERS) {
    const name = `STUDIO_${PROVIDER_KEYS[owner].toUpperCase()}`;
    const file = env[`${name}_FILE`];
    const key = (file ? readFileSync(file, 'utf8') : env[name] ?? '').trim();
    // The programs that the server starts do not get it.
    delete env[name];
    delete env[`${name}_FILE`];
    if (!key) continue;
    if (problemOf(key)) throw new Error(`${file ? `${name}_FILE` : name}: ${problemOf(key)}`);
    found[owner] = key;
  }
  return found;
};

export const createKeys = async ({ folder, env, platform = process.platform, run = promisify(execFile) as unknown as Run }: { folder: string; env: NodeJS.ProcessEnv; platform?: NodeJS.Platform; run?: Run }) => {
  const path = join(folder, FILE);
  const given = keysOfEnvironment(env);

  /** Only for this user. On Windows the mode of a file says nothing: its list of permissions does. */
  const protect = async (file: string) => {
    if (platform !== 'win32') return chmod(file, 0o600);
    const system = (name: string) => join(env.SystemRoot ?? process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);
    const [sid] = /S-1-[\d-]+/.exec((await run(system('whoami.exe'), ['/user', '/fo', 'csv', '/nh'])).stdout) ?? [];
    if (!sid) throw new Error('Windows did not say who the user is, so the key was not saved.');
    await run(system('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${sid}:F`]);
  };

  let stored: Partial<Record<KeyOwner, string>> = {};
  const found = await lstat(path).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  if (found) {
    if (!found.isFile()) throw new Error(`${path} is not a file.`);
    await protect(path);
    let read: Record<string, unknown>;
    // Not started without them: the next save would erase the others.
    try { read = JSON.parse(await readFile(path, 'utf8')); } catch { throw new Error(`The API keys in ${path} cannot be read. Repair or delete that file.`); }
    for (const owner of KEY_OWNERS) { const key = read?.[owner]; if (typeof key === 'string' && !problemOf(key)) stored[owner] = key; }
  }

  const write = async (keys: typeof stored) => {
    const draft = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      const file = await open(draft, 'wx', 0o600);
      try {
        await protect(draft); // while it is empty
        await file.writeFile(JSON.stringify(keys));
        await file.sync();
      } finally { await file.close(); }
      await rename(draft, path);
    } catch (error) { await rm(draft, { force: true }); throw error; }
  };
  const status = (): KeyState => Object.fromEntries(KEY_OWNERS.filter((owner) => given[owner] || stored[owner]).map((owner) => [owner, given[owner] ? 'environment' : 'stored']));
  let last: Promise<unknown> = Promise.resolve();
  const change = (owner: unknown, key: string | null) => {
    const work = last.then(async () => {
      if (!KEY_OWNERS.includes(owner as KeyOwner)) throw new Error('There is no such provider.');
      const name = owner as KeyOwner;
      if (given[name]) throw new Error(`The ${name} key was given where the server is started: change it there.`);
      const { [name]: _old, ...others } = stored;
      const next = key === null ? others : { ...others, [name]: key };
      await write(next);
      stored = next;
      return status();
    });
    last = work.catch(() => undefined);
    return work;
  };

  return {
    status,
    get: (owner: KeyOwner) => given[owner] ?? stored[owner],
    set: async (owner: unknown, key: unknown) => {
      const text = typeof key === 'string' ? key.trim() : '';
      if (problemOf(text)) throw new Error(problemOf(text));
      return change(owner, text);
    },
    remove: (owner: unknown) => change(owner, null),
  };
};
export type Keys = Awaited<ReturnType<typeof createKeys>>;
