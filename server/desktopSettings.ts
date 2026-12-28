/** Settings of the desktop app for the browser version (#122): only when the user asks for them. The page never gets a key. */
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DesktopSettings } from '../src/backend/client.ts';
import { separateHuggingFaceToken } from '../src/backend/pageKeys.ts';
import { KEY_OWNERS, PROVIDER_KEYS, type KeyOwner } from '../src/backend/providerKeys.ts';
import { DESKTOP_PREFERENCES } from '../src/utils/desktopPreferences.ts';
import { readLocalStorage } from './desktopStorage.ts';
import { fromHost, type HostFolder } from '../src/utils/hostFolder.ts';
import type { Keys } from './keys.ts';
import { readChoice, writeChoice } from './services/mock/mock-gate.js';
import { createPaidJobs } from './services/paid-jobs.js';

/** The installed app, and the one that is being developed. */
const ORIGINS = ['file://', 'http://localhost:5173', 'http://127.0.0.1:5173'];
/** Newest first: the app had other names. */
const NAMES = ['ai-video-studio', 'ai-video-production-editor', 'AI Video Production Editor'];
/** What a browser keeps for one page, in letters. */
const MOST_LETTERS = 4_000_000;

export const desktopFolders = (env: NodeJS.ProcessEnv, platform = process.platform, home = homedir()) => {
  if (env.STUDIO_DESKTOP_DATA) return [env.STUDIO_DESKTOP_DATA];
  const base = platform === 'win32' ? env.APPDATA ?? join(home, 'AppData', 'Roaming') : platform === 'darwin' ? join(home, 'Library', 'Application Support') : env.XDG_CONFIG_HOME ?? join(home, '.config');
  return NAMES.map((name) => join(base, name));
};

/** The recent projects of the computer around the container, by their paths in it. The others cannot be opened there. */
const recentIn = (around: HostFolder, text: string) => {
  let entries: unknown;
  try { entries = JSON.parse(text); } catch { return '[]'; }
  return JSON.stringify((Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const path = typeof entry?.path === 'string' ? fromHost(around, entry.path) : null;
    return path ? [{ ...entry, path }] : [];
  }));
};

/** `around`: where the projects are outside this container. `dataFolder`: the one of this server. */
export const createDesktopSettings = ({ folders, keys, around, dataFolder }: { folders: string[]; keys: Keys; around?: HostFolder | null; dataFolder: string }) => {
  const paid = createPaidJobs({ dataFolder });
  const paidIn = (folder: string) => paid.leftIn(folder, (path: string) => (around ? fromHost(around, path) : path));
  /** It was in the mock mode, and this server is not going to be. */
  const isMockOnlyThere = (folder: string) => readChoice(folder) === 'mock' && readChoice(dataFolder) !== 'mock';
  const read = async (): Promise<{ folder: string; preferences: Record<string, string>; found: KeyOwner[]; problem?: string; keyOf: (owner: KeyOwner) => string } | null> => {
    for (const folder of folders) {
      let problem: Error | undefined;
      const pages = await readLocalStorage(join(folder, 'Local Storage', 'leveldb'), ORIGINS).catch((error: Error) => { problem = error; return null; });
      for (const values of pages?.values() ?? []) {
        separateHuggingFaceToken({ getItem: (name) => values.get(name) ?? null, setItem: (name, value) => { values.set(name, value); } });
        const preferences: Record<string, string> = Object.fromEntries(DESKTOP_PREFERENCES.flatMap((name) => (values.has(name) ? [[name, values.get(name)!]] : [])));
        // Damaged, or of another shape: the token of Hugging Face may still be inside.
        if (/hfToken/i.test(preferences.local_models_settings_v1 ?? '')) delete preferences.local_models_settings_v1;
        const secrets = KEY_OWNERS.flatMap((owner) => values.get(PROVIDER_KEYS[owner])?.trim() || []);
        for (const [name, text] of Object.entries(preferences)) if (secrets.some((secret) => text.includes(secret) || text.includes(JSON.stringify(secret).slice(1, -1)))) delete preferences[name];
        const found = KEY_OWNERS.filter((owner) => values.get(PROVIDER_KEYS[owner])?.trim());
        if (Object.keys(preferences).length || found.length) return { folder, preferences, found, keyOf: (owner: KeyOwner) => values.get(PROVIDER_KEYS[owner])! };
      }
      // Its settings are gone or damaged: what may have been paid is not lost with them.
      const { jobs, sending } = await paidIn(folder);
      if (jobs.length || sending || isMockOnlyThere(folder)) return { folder, preferences: {}, found: [], problem: problem?.message, keyOf: () => '' };
      if (problem) throw problem;
    }
    return null;
  };
  return {
    /** What there is, without a value. */
    look: async (): Promise<DesktopSettings> => {
      const there = await read();
      if (there) {
        const { jobs, sending } = await paidIn(there.folder);
        return { folder: there.folder, preferences: Object.keys(there.preferences), keys: there.found, paidRequests: jobs.length, stillSending: sending, isMock: isMockOnlyThere(there.folder), ...(there.problem ? { problem: there.problem } : {}) };
      }
      return { folder: null, preferences: [], keys: [], looked: folders };
    },
    /** The preferences go to the page, which keeps them. The keys that were chosen stay in the server, and the paid requests without an end always come: nobody may pay for them again (#123). */
    take: async ({ preferences, keys: chosen, mock }: { preferences?: unknown; keys?: unknown; mock?: unknown }) => {
      const there = await read();
      if (!there) throw new Error('The settings of the desktop app are not there any more.');
      const wanted = Array.isArray(chosen) ? KEY_OWNERS.filter((owner) => chosen.includes(owner) && there.found.includes(owner)) : [];
      const given = preferences === true ? { ...there.preferences } : {};
      if (around && given.recent_projects_v1) given.recent_projects_v1 = recentIn(around, given.recent_projects_v1);
      if (Object.entries(given).reduce((sum, [name, value]) => sum + name.length + value.length, 0) > MOST_LETTERS) throw new Error('These settings are larger than a browser can keep.');
      // Before the keys: with them, work can be paid again.
      const { jobs, sending } = await paidIn(there.folder);
      if (sending) throw new Error('The desktop app may be sending a paid request now, so nothing was brought. Close it and try again. If it is closed, wait an hour.');
      await paid.bring(jobs);
      if (mock === true && isMockOnlyThere(there.folder)) writeChoice(dataFolder, 'mock');
      const refused: Array<{ provider: KeyOwner; reason: string }> = [];
      for (const provider of wanted) await keys.set(provider, there.keyOf(provider)).catch((error: Error) => { refused.push({ provider, reason: error.message }); });
      return { preferences: given, refused };
    },
  };
};
