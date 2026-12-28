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

/** The installed app, and the one that is being developed. */
const ORIGINS = ['file://', 'http://localhost:5173', 'http://127.0.0.1:5173'];
/** Newest first: the app had other names (electron/user-data-migration.js). */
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

/** `around`: where the projects are outside this container. */
export const createDesktopSettings = ({ folders, keys, around }: { folders: string[]; keys: Keys; around?: HostFolder | null }) => {
  const read = async () => {
    for (const folder of folders) {
      const pages = await readLocalStorage(join(folder, 'Local Storage', 'leveldb'), ORIGINS);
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
    }
    return null;
  };
  return {
    /** What there is, without a value. */
    look: async (): Promise<DesktopSettings> => {
      const there = await read();
      return there ? { folder: there.folder, preferences: Object.keys(there.preferences), keys: there.found } : { folder: null, preferences: [], keys: [], looked: folders };
    },
    /** The preferences go to the page, which keeps them. The keys that were chosen stay in the server. */
    take: async ({ preferences, keys: chosen }: { preferences?: unknown; keys?: unknown }) => {
      const there = await read();
      if (!there) throw new Error('The settings of the desktop app are not there any more.');
      const wanted = Array.isArray(chosen) ? KEY_OWNERS.filter((owner) => chosen.includes(owner) && there.found.includes(owner)) : [];
      const given = preferences === true ? { ...there.preferences } : {};
      if (around && given.recent_projects_v1) given.recent_projects_v1 = recentIn(around, given.recent_projects_v1);
      if (Object.entries(given).reduce((sum, [name, value]) => sum + name.length + value.length, 0) > MOST_LETTERS) throw new Error('These settings are larger than a browser can keep.');
      const refused: Array<{ provider: KeyOwner; reason: string }> = [];
      for (const provider of wanted) await keys.set(provider, there.keyOf(provider)).catch((error: Error) => { refused.push({ provider, reason: error.message }); });
      return { preferences: given, refused };
    },
  };
};
