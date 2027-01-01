import { fileAddress } from './fileUrl.ts';
import { visible } from './showable.ts';

/**
 * The sites that a project loads its pictures, videos and sounds from (#269). Opening it contacts them, and they learn when
 * and from which connection: for a project of somebody else the user is asked first. What was already in the project when it
 * was saved here, or opened with a yes, is not asked again.
 */
const STORAGE_KEY = 'avs_project_sites_v1';
const MOST_PROJECTS = 200;
const MEDIA_FIELD = /^url$|(Url|Urls|Versions|Uri)$/;

/** Where an item came from is said in these, and nothing is loaded from them. */
const ONLY_SAID = /^(source|origin|sourcePage|status|response|cancel)Url$/;

/** Links of the old Collaboration page, which nothing shows any more (#103). */
const ONLY_LINKS = /^(meeting|storage)Links$/;

/** What the page may load from another computer (PAGE_POLICY in server/studioServer.ts): any https address, with any port. */
const siteOf = (address: string) => { try { const { protocol, host } = new URL(address); return protocol === 'https:' ? host : ''; } catch { return ''; } };

/** Whether the page would ask another computer for this address, read as a browser does: "https:a.example/x" is one too. */
export const isOnTheWeb = (address: string) => {
  if (fileAddress(address) !== address) return false; // a file of an open project
  try { const { protocol, host } = new URL(address, 'http://page.invalid/'); return /^https?:$/.test(protocol) && host !== 'page.invalid'; } catch { return false; }
};

/** The sites in the media fields of `value`, however deep. */
export const sitesOf = (value: unknown): string[] => {
  const found = new Set<string>();
  const pending: Array<[entry: unknown, isMedia: boolean]> = [[value, false]];
  while (pending.length) {
    const [entry, isMedia] = pending.pop()!;
    if (typeof entry === 'string') {
      const site = isMedia && !/^(data|blob|file):/i.test(entry) && fileAddress(entry) === entry ? siteOf(entry) : '';
      if (site) found.add(site);
    } else if (entry && typeof entry === 'object') {
      for (const [key, child] of Object.entries(entry)) if (!ONLY_LINKS.test(key)) pending.push([child, Array.isArray(entry) ? isMedia : !ONLY_SAID.test(key) && (isMedia || MEDIA_FIELD.test(key))]);
    }
  }
  return [...found].sort();
};

type Kept = Array<[folder: string, sites: string[]]>;
type SiteStorage = Pick<Storage, 'getItem' | 'setItem'>;
const read = (storage: SiteStorage): Kept => {
  try {
    const list: unknown = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.filter((entry): entry is Kept[number] => Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1])) : [];
  } catch { return []; }
};
const nameOf = (folder: string) => { const name = folder.replace(/\\/g, '/').replace(/\/+$/, ''); return /^([a-z]:|\/\/)/i.test(name) ? name.toLowerCase() : name; };

export const rememberSites = (folder: string, sites: string[], storage: SiteStorage = localStorage) => {
  const name = nameOf(folder);
  const kept = read(storage);
  const before = kept.find(([one]) => one === name)?.[1] ?? [];
  if (sites.every((site) => before.includes(site))) return;
  const all = [...new Set([...before, ...sites])];
  try { storage.setItem(STORAGE_KEY, JSON.stringify([...kept.filter(([one]) => one !== name), [name, all]].slice(-MOST_PROJECTS))); } catch { /* full or off: asked again the next time */ }
};

const SHOWN = 20;
/** Before anything of the project is shown. False: the user does not want to contact its new sites, so it is not opened. */
export const allowSites = (folder: string, project: unknown, ask: (text: string) => boolean, storage: SiteStorage = localStorage): boolean => {
  const name = nameOf(folder);
  const known = new Set(read(storage).find(([one]) => one === name)?.[1]);
  const sites = sitesOf(project).filter((site) => !known.has(site));
  if (!sites.length) return true;
  const list = sites.slice(0, SHOWN).map((site) => visible(site)).join('\n');
  if (!ask(`This project loads pictures, videos or sounds from the internet:\n\n${list}${sites.length > SHOWN ? `\nand ${sites.length - SHOWN} more` : ''}\n\n${sites.length === 1 ? 'This site' : 'These sites'} will see when you open it, and your IP address. If someone else made this project, open it only if you trust them.\n\nOpen the project?`)) return false;
  rememberSites(folder, sites, storage);
  return true;
};
