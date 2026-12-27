/**
 * The cloud link of a project (provider and remote file) lives in project.json, so it can come from
 * someone else. This computer remembers the links the user has accepted; any other one is asked
 * about before something is uploaded (#78).
 */
import type { ProjectSyncConfig } from '../types';
import { showable } from './showable.ts';

const STORAGE_KEY = 'avs_known_cloud_links';
const MAX_LINKS = 500;
type LinkStorage = Pick<Storage, 'getItem' | 'setItem'>;

const text = (value: unknown) => (typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value));

const REMOTE_FIELDS = ['remotePath', 'remoteFolderId', 'remoteFileId', 'remoteRev', 'remoteModifiedAt'] as const;
const FIELDS_OF: Record<string, readonly string[]> = {
  dropbox: ['remotePath', 'remoteRev', 'remoteModifiedAt'],
  'google-drive': ['remoteFolderId', 'remoteFileId', 'remoteModifiedAt'],
};

/** Only the remote fields of its own provider: others would come into use, never shown, when the provider changes. */
export const ownCloudLink = (sync: ProjectSyncConfig): ProjectSyncConfig => {
  const next = { ...sync };
  const own = typeof sync.provider === 'string' && Object.hasOwn(FIELDS_OF, sync.provider) ? FIELDS_OF[sync.provider] : null;
  if (!own) delete next.provider; // not one the app knows
  for (const field of REMOTE_FIELDS) if (!own?.includes(field)) delete next[field];
  // The app only makes paths like this one: any other would write over some other file of the user's Dropbox.
  if (next.remotePath !== undefined && !(typeof next.remotePath === 'string' && /^\/(?!.*\/\.\.?\/)[^\x00-\x1f]+\/project\.json$/i.test(next.remotePath))) delete next.remotePath;
  return next;
};

/** What a finished upload or check says about the remote file, on the settings as they are now: the user may have changed them meanwhile. */
export const withCloudResult = (current: ProjectSyncConfig, result: ProjectSyncConfig): ProjectSyncConfig => {
  if (current.provider !== result.provider) return current;
  const next = { ...result, autoSync: current.autoSync, rootPath: current.rootPath };
  // The same object when nothing changed: a new one starts an autosave, and that another upload.
  return Array.from(new Set([...Object.keys(current), ...Object.keys(next)])).every((key) => current[key as keyof ProjectSyncConfig] === next[key as keyof ProjectSyncConfig]) ? current : next;
};

/** Settings changed by the user: another provider starts without a remote file. */
export const changeCloudLink = (previous: ProjectSyncConfig, next: ProjectSyncConfig): ProjectSyncConfig => {
  if (previous.provider === next.provider) return next;
  const clean = { ...next };
  for (const field of REMOTE_FIELDS) delete clean[field];
  return clean;
};

/**
 * The project folder counts: a Dropbox path can be guessed, and a link accepted for one project
 * says nothing about another one that names the same place. Without a remote file yet, the cloud
 * folder is named after the project, so the name counts too.
 */
const linkKey = (sync: ProjectSyncConfig, projectName: string, folder: string) => {
  const remote = [sync.remoteFolderId, sync.remoteFileId, sync.remotePath].map(text);
  return JSON.stringify([folder.replace(/\\/g, '/').replace(/\/+$/, ''), text(sync.provider), ...remote, remote.some(Boolean) ? '' : projectName]);
};

const readLinks = (storage: LinkStorage): string[] => {
  try {
    const list = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.filter((entry) => typeof entry === 'string') : [];
  } catch {
    return [];
  }
};

export const isKnownCloudLink = (sync: ProjectSyncConfig, projectName: string, folder: string, storage: LinkStorage = localStorage) =>
  !sync.provider || readLinks(storage).includes(linkKey(sync, projectName, folder));

export const rememberCloudLink = (sync: ProjectSyncConfig, projectName: string, folder: string, storage: LinkStorage = localStorage) => {
  if (isKnownCloudLink(sync, projectName, folder, storage)) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify([...readLinks(storage), linkKey(sync, projectName, folder)].slice(-MAX_LINKS)));
  } catch {
    // Storage full or off: the question comes back the next time.
  }
};

const shown = (value: unknown) => showable(text(value));

/** Where the project would be uploaded, for the user to recognise it. */
export const describeCloudLink = (sync: ProjectSyncConfig, projectName: string): string[] => {
  const name = showable(projectName) || 'untitled-project';
  if (sync.provider === 'dropbox') return [`Dropbox: ${shown(sync.remotePath) || `a folder named “${name}”`}`];
  const lines = [sync.remoteFolderId
    ? `Google Drive folder: https://drive.google.com/drive/folders/${shown(sync.remoteFolderId)}`
    : `Google Drive: a folder named “${name}”`];
  if (sync.remoteFileId) lines.push(`Google Drive file: https://drive.google.com/file/d/${shown(sync.remoteFileId)}`);
  return lines;
};
