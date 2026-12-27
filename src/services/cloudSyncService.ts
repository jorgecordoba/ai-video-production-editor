import { newerProjectVersion } from '../utils/projectVersion.ts';
import type { ProjectSyncConfig, ProjectSyncProvider } from '../types';
import { getValidCloudAuth } from './cloudAuthService.ts';
import { limitedFetch } from '../utils/limitedFetch.ts';

type CloudSyncResult = {
  sync: ProjectSyncConfig;
  modifiedAt?: string;
  rev?: string;
};

type CloudSyncDownload = {
  content: string;
  sync: ProjectSyncConfig;
  modifiedAt?: string;
  rev?: string;
};

const DROPBOX_ROOT = '/AI Video Production Editor';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

const sanitizeName = (value: string) => value.replace(/[\x00-\x1f]/g, '').trim().replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+$/, '_') || 'untitled-project';

const ensureDropboxPath = (sync: ProjectSyncConfig, projectName: string) => {
  if (sync.remotePath) return sync.remotePath;
  const safeName = sanitizeName(projectName || 'untitled-project');
  return `${DROPBOX_ROOT}/${safeName}/project.json`;
};

const getDropboxRootPath = (sync: ProjectSyncConfig, projectName: string) => {
  const projectPath = ensureDropboxPath(sync, projectName);
  return projectPath.replace(/\/project\.json$/i, '');
};

/** Headers only carry plain letters: "Año 1" goes as an escape. */
export const dropboxArg = (value: unknown) => JSON.stringify(value).replace(/[\u007f-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** No cloud file yet: the project was never pushed. Its name alone must not link it to a copy that is already there (#79). */
export const isCloudLinked = (sync: ProjectSyncConfig) => Boolean(sync.provider === 'dropbox' ? sync.remotePath : sync.remoteFolderId || sync.remoteFileId);

const dropboxRequest = async (endpoint: string, accessToken: string, body?: any) => {
  const response = await limitedFetch(`https://api.dropboxapi.com/2/${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw Object.assign(new Error(`Dropbox API error: ${(msg || response.statusText).slice(0, 300)}`), { status: response.status });
  }
  return response.json();
};

const uploadDropboxFile = async (path: string, accessToken: string, content: string) => {
  const response = await limitedFetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Dropbox-API-Arg': dropboxArg({ path, mode: 'overwrite', autorename: false, mute: true }),
      'Content-Type': 'application/octet-stream',
    },
    body: content,
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(`Dropbox upload failed: ${(msg || response.statusText).slice(0, 300)}`);
  }
  return response.json();
};

const downloadDropboxFile = async (path: string, accessToken: string) => {
  const response = await limitedFetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Dropbox-API-Arg': dropboxArg({ path }),
    },
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(`Dropbox download failed: ${(msg || response.statusText).slice(0, 300)}`);
  }
  return response.text();
};

const getDropboxMetadata = async (path: string, accessToken: string) => {
  return dropboxRequest('files/get_metadata', accessToken, { path });
};

const driveRequest = async (
  endpoint: string,
  accessToken: string,
  opts?: { method?: string; query?: Record<string, string>; body?: any }
) => {
  const query = opts?.query ? `?${new URLSearchParams(opts.query).toString()}` : '';
  const response = await limitedFetch(`https://www.googleapis.com/drive/v3/${endpoint}${query}`, {
    method: opts?.method || 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(`Google Drive API error: ${(msg || response.statusText).slice(0, 300)}`);
  }
  return response.json();
};

/** A text inside a Drive search: a quote or a backslash in a name must not change the search. */
export const driveText = (value: string) => value.replace(/[\\']/g, '\\$&');

/** A Drive id that comes from project.json goes into addresses and searches: only what an id can hold (#78). */
export const driveId = (value: unknown) => {
  if (typeof value !== 'string' || !/^[\w-]{1,200}$/.test(value)) throw new Error('The Google Drive link saved in this project is not valid. Choose the provider again in the project settings.');
  return value;
};

const ensureDriveFolder = async (
  sync: ProjectSyncConfig,
  projectName: string,
  accessToken: string,
  createIfMissing: boolean
) => {
  if (sync.remoteFolderId) return { sync, folderId: driveId(sync.remoteFolderId) };
  const safeName = sanitizeName(projectName || 'untitled-project');
  const existingId = await findDriveFile(safeName, 'root', accessToken, DRIVE_FOLDER_MIME);
  if (existingId) {
    return {
      sync: { ...sync, remoteFolderId: existingId },
      folderId: existingId,
    };
  }
  if (!createIfMissing) {
    throw new Error('Cloud folder not configured. Push first.');
  }
  const payload = await driveRequest('files', accessToken, {
    method: 'POST',
    body: {
      name: safeName,
      mimeType: DRIVE_FOLDER_MIME,
    },
  });
  return {
    sync: { ...sync, remoteFolderId: payload.id },
    folderId: payload.id,
  };
};

const findDriveFile = async (name: string, parentId: string, accessToken: string, mimeType?: string) => {
  const typeFilter = mimeType ? ` and mimeType='${mimeType}'` : '';
  const query = `name='${driveText(name)}' and '${driveText(parentId)}' in parents and trashed=false${typeFilter}`;
  const result = await driveRequest('files', accessToken, {
    query: { q: query, fields: 'files(id,name)' },
  });
  return result.files?.[0]?.id || null;
};

const ensureDriveFile = async (
  sync: ProjectSyncConfig,
  folderId: string,
  accessToken: string,
  createIfMissing: boolean
) => {
  if (sync.remoteFileId) return { sync, fileId: driveId(sync.remoteFileId) };
  const existingId = await findDriveFile('project.json', folderId, accessToken);
  if (existingId) {
    return { sync: { ...sync, remoteFileId: existingId }, fileId: existingId };
  }
  if (!createIfMissing) {
    throw new Error('Cloud file not found. Push first.');
  }
  const payload = await driveRequest('files', accessToken, {
    method: 'POST',
    body: {
      name: 'project.json',
      parents: [folderId],
      mimeType: 'application/json',
    },
  });
  return {
    sync: { ...sync, remoteFileId: payload.id },
    fileId: payload.id,
  };
};

const ensureDriveFolderPath = async (
  rootId: string,
  segments: string[],
  accessToken: string,
  createIfMissing: boolean,
  cache: Map<string, string>,
) => {
  let currentId = rootId;
  for (const segment of segments) {
    const key = `${currentId}/${segment}`;
    if (cache.has(key)) {
      currentId = cache.get(key)!;
      continue;
    }
    const existingId = await findDriveFile(segment, currentId, accessToken, DRIVE_FOLDER_MIME);
    if (existingId) {
      cache.set(key, existingId);
      currentId = existingId;
      continue;
    }
    if (!createIfMissing) {
      throw new Error('Cloud folder path not found. Push first.');
    }
    const payload = await driveRequest('files', accessToken, {
      method: 'POST',
      body: {
        name: segment,
        parents: [currentId],
        mimeType: DRIVE_FOLDER_MIME,
      },
    });
    cache.set(key, payload.id);
    currentId = payload.id;
  }
  return currentId;
};

const uploadDriveFile = async (fileId: string, accessToken: string, content: string) => {
  const response = await limitedFetch(`https://www.googleapis.com/upload/drive/v3/files/${driveId(fileId)}?uploadType=media&fields=modifiedTime`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: content,
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(`Google Drive upload failed: ${(msg || response.statusText).slice(0, 300)}`);
  }
  return response.json();
};

const downloadDriveFile = async (fileId: string, accessToken: string) => {
  const response = await limitedFetch(`https://www.googleapis.com/drive/v3/files/${driveId(fileId)}?alt=media`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(`Google Drive download failed: ${(msg || response.statusText).slice(0, 300)}`);
  }
  return response.text();
};

const getDriveMetadata = async (fileId: string, accessToken: string) => {
  return driveRequest(`files/${driveId(fileId)}`, accessToken, {
    query: { fields: 'id,modifiedTime,version' },
  });
};

export const uploadProjectJsonToCloud = async (
  provider: ProjectSyncProvider,
  sync: ProjectSyncConfig,
  projectName: string,
  content: string,
): Promise<CloudSyncResult> => {
  const auth = await getValidCloudAuth(provider);
  if (!auth?.accessToken) {
    throw new Error('Cloud provider is not connected.');
  }

  if (provider === 'dropbox') {
    const path = ensureDropboxPath(sync, projectName);
    const payload = await uploadDropboxFile(path, auth.accessToken, content);
    return {
      sync: {
        ...sync,
        remotePath: path,
        remoteRev: payload.rev,
        remoteModifiedAt: payload.server_modified,
        lastSyncAt: new Date().toISOString(),
      },
      modifiedAt: payload.server_modified,
      rev: payload.rev,
    };
  }

  const folderResult = await ensureDriveFolder(sync, projectName, auth.accessToken, true);
  const fileResult = await ensureDriveFile(folderResult.sync, folderResult.folderId, auth.accessToken, true);
  const payload = await uploadDriveFile(fileResult.fileId, auth.accessToken, content);
  return {
    sync: {
      ...fileResult.sync,
      remoteModifiedAt: payload.modifiedTime,
      lastSyncAt: new Date().toISOString(),
    },
    modifiedAt: payload.modifiedTime,
  };
};

export const fetchCloudProjectMeta = async (
  provider: ProjectSyncProvider,
  sync: ProjectSyncConfig,
  projectName: string,
): Promise<CloudSyncResult | null> => {
  if (!isCloudLinked(sync)) return null;
  const auth = await getValidCloudAuth(provider);
  if (!auth?.accessToken) {
    throw new Error('Cloud provider is not connected.');
  }

  if (provider === 'dropbox') {
    const path = ensureDropboxPath(sync, projectName);
    const payload = await getDropboxMetadata(path, auth.accessToken);
    return {
      sync: { ...sync, remotePath: path, remoteRev: payload.rev, remoteModifiedAt: payload.server_modified },
      modifiedAt: payload.server_modified,
      rev: payload.rev,
    };
  }

  const folderResult = await ensureDriveFolder(sync, projectName, auth.accessToken, false);
  const fileResult = await ensureDriveFile(folderResult.sync, folderResult.folderId, auth.accessToken, false);
  const meta = await getDriveMetadata(fileResult.fileId, auth.accessToken);
  return {
    sync: { ...fileResult.sync, remoteModifiedAt: meta.modifiedTime },
    modifiedAt: meta.modifiedTime,
  };
};

export const downloadProjectJsonFromCloud = async (
  provider: ProjectSyncProvider,
  sync: ProjectSyncConfig,
  projectName: string,
): Promise<CloudSyncDownload> => {
  const auth = await getValidCloudAuth(provider);
  if (!auth?.accessToken) {
    throw new Error('Cloud provider is not connected.');
  }

  if (provider === 'dropbox') {
    const path = ensureDropboxPath(sync, projectName);
    const content = await downloadDropboxFile(path, auth.accessToken);
    const meta = await getDropboxMetadata(path, auth.accessToken);
    return {
      content,
      sync: { ...sync, remotePath: path, remoteRev: meta.rev, remoteModifiedAt: meta.server_modified },
      modifiedAt: meta.server_modified,
      rev: meta.rev,
    };
  }

  const folderResult = await ensureDriveFolder(sync, projectName, auth.accessToken, false);
  const fileResult = await ensureDriveFile(folderResult.sync, folderResult.folderId, auth.accessToken, false);
  const content = await downloadDriveFile(fileResult.fileId, auth.accessToken);
  const meta = await getDriveMetadata(fileResult.fileId, auth.accessToken);
  return {
    content,
    sync: { ...fileResult.sync, remoteModifiedAt: meta.modifiedTime },
    modifiedAt: meta.modifiedTime,
  };
};

/** Before an upload: a cloud copy that a newer app saved is not replaced with this older format (#96). */
export const assertCloudNotNewer = async (provider: ProjectSyncProvider, sync: ProjectSyncConfig, projectName: string) => {
  let content: string;
  try { content = (await downloadProjectJsonFromCloud(provider, sync, projectName)).content; } catch (error) {
    if (/not[_ ]found/i.test(String(error))) return; // not there yet
    throw error;
  }
  let saved: unknown;
  try { saved = JSON.parse(content); } catch { return; } // damaged: the upload puts it right
  const version = newerProjectVersion(saved);
  if (version !== null) throw new Error(`The project in the cloud was saved by a newer version of this app (project format ${version}). It was not replaced. Update the app to sync it.`);
};

/** Media files up to this size: they pass through memory. */
export const MAX_CLOUD_FILE = 1024 ** 3;
/** Dropbox takes 150 MB in one request; larger files go in parts. */
const DROPBOX_PART = 64 * 1024 * 1024;

export type LocalFile = { size: number; md5: string; dropbox: string };
/** Far more than a project has: a folder shared by someone else could hold anything. */
const MAX_LISTED = 50_000;
const checkListed = (count: number) => {
  if (count > MAX_LISTED) throw new Error(`The cloud folder of this project has more than ${MAX_LISTED} files. Choose another one.`);
};
type CloudFile = { size: number; hash: string; id?: string };

const isNotFound = (error: unknown) => (error as { status?: number }).status === 409 && /not_found/.test(String(error));

const DROPBOX_CONTENT = 'https://content.dropboxapi.com/2/files';

const dropboxContent = async (endpoint: string, accessToken: string, arg: unknown, body: Uint8Array) => {
  const response = await limitedFetch(`${DROPBOX_CONTENT}/${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Dropbox-API-Arg': dropboxArg(arg),
      'Content-Type': 'application/octet-stream',
    },
    body: body as BodyInit,
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(`Dropbox asset upload failed: ${(msg || response.statusText).slice(0, 300)}`);
  }
  return response.json();
};

const uploadDropboxAsset = async (path: string, token: () => Promise<string>, data: Uint8Array) => {
  const commit = { path, mode: 'overwrite', autorename: false, mute: true };
  if (data.byteLength <= DROPBOX_PART) return dropboxContent('upload', await token(), commit, data);
  const { session_id } = await dropboxContent('upload_session/start', await token(), { close: false }, data.subarray(0, DROPBOX_PART));
  let offset = DROPBOX_PART;
  for (; data.byteLength - offset > DROPBOX_PART; offset += DROPBOX_PART) {
    await dropboxContent('upload_session/append_v2', await token(), { cursor: { session_id, offset }, close: false }, data.subarray(offset, offset + DROPBOX_PART));
  }
  return dropboxContent('upload_session/finish', await token(), { cursor: { session_id, offset }, commit }, data.subarray(offset));
};

/** Every media file of the cloud copy, by its path in the project. Dropbox ignores upper and lower case. */
const listDropboxFiles = async (rootPath: string, accessToken: string) => {
  const files = new Map<string, CloudFile>();
  // By parts, not by length: some letters change length in lower case.
  const depth = rootPath.split('/').filter(Boolean).length + 1;
  let listed = 0;
  let page;
  try {
    page = await dropboxRequest('files/list_folder', accessToken, { path: `${rootPath}/media`, recursive: true, limit: 2000 });
  } catch (error) {
    // Nothing uploaded yet.
    if (isNotFound(error)) return files;
    throw error;
  }
  for (;;) {
    for (const entry of page.entries || []) {
      if (entry['.tag'] === 'file') files.set(entry.path_lower.split('/').slice(depth).join('/'), { size: entry.size, hash: entry.content_hash });
    }
    listed += Math.max(1, page.entries?.length || 0);
    checkListed(listed);
    if (!page.has_more) return files;
    page = await dropboxRequest('files/list_folder/continue', accessToken, { cursor: page.cursor });
  }
};

const listDriveFiles = async (rootId: string, accessToken: string, folders: Map<string, string>) => {
  const files = new Map<string, CloudFile>();
  const mediaId = await findDriveFile('media', rootId, accessToken, DRIVE_FOLDER_MIME);
  const pending = mediaId ? [{ id: mediaId, path: 'media' }] : [];
  if (mediaId) folders.set(`${rootId}/media`, mediaId);
  const seen = new Set<string>();
  let listed = 0;
  for (let folder = pending.shift(); folder; folder = pending.shift()) {
    if (seen.has(folder.id)) continue;
    seen.add(folder.id);
    let pageToken = '';
    do {
      const page = await driveRequest('files', accessToken, {
        query: {
          q: `'${driveText(folder.id)}' in parents and trashed=false`,
          fields: 'nextPageToken,files(id,name,mimeType,size,md5Checksum)',
          pageSize: '1000',
          ...(pageToken ? { pageToken } : {}),
        },
      });
      for (const file of page.files || []) {
        // Drive allows it in a name: it would pass for a file of another folder.
        if (/[\\/]/.test(file.name)) continue;
        const path = `${folder.path}/${file.name}`;
        if (file.mimeType === DRIVE_FOLDER_MIME) {
          // Drive allows two with the same name: the first one is the one uploads use.
          if (folders.has(`${folder.id}/${file.name}`)) continue;
          folders.set(`${folder.id}/${file.name}`, file.id);
          pending.push({ id: file.id, path });
          // Documents and shortcuts have no size: they are not files of the project.
        } else if (!files.has(path) && /^\d+$/.test(file.size ?? '')) files.set(path, { size: Number(file.size), hash: file.md5Checksum || '', id: file.id });
      }
      listed += Math.max(1, page.files?.length || 0);
      checkListed(listed);
      pageToken = page.nextPageToken || '';
    } while (pageToken);
  }
  return files;
};

/** The size the user was told, with room for the text of an error. */
const downloadLimit = (file?: CloudFile) => Math.min(MAX_CLOUD_FILE, Math.max(file?.size ?? 0, 64 * 1024));
const checkReceived = (data: ArrayBuffer, file?: CloudFile) => {
  if (data.byteLength !== file?.size) throw new Error('The file changed in the cloud during the pull. Pull again.');
  return new Uint8Array(data);
};

export type CloudCopy = {
  sync: ProjectSyncConfig;
  /** The cloud has this file with this content. */
  has: (path: string, local: LocalFile) => boolean;
  /** Its size in the cloud, or null when it is not there. */
  size: (path: string) => number | null;
  upload: (path: string, data: Uint8Array) => Promise<void>;
  download: (path: string) => Promise<Uint8Array>;
};

/** The media files of a cloud copy, listed once: a push uploads only what changed, a pull downloads only what differs (#79). */
export const openCloudCopy = async (provider: ProjectSyncProvider, sync: ProjectSyncConfig, projectName: string, createIfMissing: boolean): Promise<CloudCopy> => {
  // Asked for each file: a long push can outlive a sign-in.
  const token = async () => {
    const auth = await getValidCloudAuth(provider);
    if (!auth?.accessToken) throw new Error('Cloud provider is not connected.');
    return auth.accessToken;
  };
  if (provider === 'dropbox') {
    const rootPath = getDropboxRootPath(sync, projectName);
    const files = await listDropboxFiles(rootPath, await token());
    const find = (path: string) => files.get(path.toLowerCase());
    return {
      sync: { ...sync, remotePath: ensureDropboxPath(sync, projectName) },
      has: (path, local) => Boolean(local.dropbox) && find(path)?.size === local.size && find(path)?.hash === local.dropbox,
      size: (path) => find(path)?.size ?? null,
      upload: async (path, data) => { await uploadDropboxAsset(`${rootPath}/${path}`, token, data); },
      download: async (path) => {
        const response = await limitedFetch(`${DROPBOX_CONTENT}/download`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await token()}`, 'Dropbox-API-Arg': dropboxArg({ path: `${rootPath}/${path}` }) },
        }, { maxBytes: downloadLimit(find(path)) });
        if (!response.ok) throw new Error(`Dropbox asset download failed: ${(await response.text().catch(() => '') || response.statusText).slice(0, 300)}`);
        return checkReceived(await response.arrayBuffer(), find(path));
      },
    };
  }
  const { sync: linked, folderId } = await ensureDriveFolder(sync, projectName, await token(), createIfMissing);
  const folders = new Map<string, string>();
  const files = await listDriveFiles(folderId, await token(), folders);
  return {
    sync: linked,
    has: (path, local) => Boolean(local.md5) && files.get(path)?.size === local.size && files.get(path)?.hash === local.md5,
    size: (path) => files.get(path)?.size ?? null,
    upload: async (path, data) => {
      const accessToken = await token();
      const parts = path.split('/');
      const name = parts.pop()!;
      const existing = files.get(path)?.id;
      const id = existing ?? (await driveRequest('files', accessToken, {
        method: 'POST',
        body: { name, parents: [await ensureDriveFolderPath(folderId, parts, accessToken, true, folders)] },
      })).id;
      // If the content fails to arrive, the next try writes to this same file.
      if (!existing) files.set(path, { size: 0, hash: '', id });
      const response = await limitedFetch(`https://www.googleapis.com/upload/drive/v3/files/${driveId(id)}?uploadType=media`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/octet-stream' },
        body: data as BodyInit,
      });
      if (!response.ok) throw new Error(`Google Drive asset upload failed: ${(await response.text().catch(() => '') || response.statusText).slice(0, 300)}`);
    },
    download: async (path) => {
      const id = files.get(path)?.id;
      if (!id) throw new Error(`Cloud asset not found: ${path}`);
      const response = await limitedFetch(`https://www.googleapis.com/drive/v3/files/${driveId(id)}?alt=media`, {
        headers: { Authorization: `Bearer ${await token()}` },
      }, { maxBytes: downloadLimit(files.get(path)) });
      if (!response.ok) throw new Error(`Google Drive asset download failed: ${(await response.text().catch(() => '') || response.statusText).slice(0, 300)}`);
      return checkReceived(await response.arrayBuffer(), files.get(path));
    },
  };
};

const cloudCopyNamed = async (provider: ProjectSyncProvider, name: string, accessToken: string): Promise<{ sync: ProjectSyncConfig; modifiedAt?: string } | null> => {
  if (provider === 'dropbox') {
    const remotePath = ensureDropboxPath({}, name);
    try {
      const meta = await getDropboxMetadata(remotePath, accessToken);
      return { sync: { remotePath, remoteRev: meta.rev, remoteModifiedAt: meta.server_modified }, modifiedAt: meta.server_modified };
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    try {
      await getDropboxMetadata(remotePath.replace(/\/project\.json$/, ''), accessToken);
      return { sync: { remotePath } };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }
  const remoteFolderId = await findDriveFile(sanitizeName(name), 'root', accessToken, DRIVE_FOLDER_MIME);
  if (!remoteFolderId) return null;
  const remoteFileId = await findDriveFile('project.json', remoteFolderId, accessToken);
  if (!remoteFileId) return { sync: { remoteFolderId } };
  const meta = await getDriveMetadata(remoteFileId, accessToken);
  return { sync: { remoteFolderId, remoteFileId, remoteModifiedAt: meta.modifiedTime }, modifiedAt: meta.modifiedTime };
};

/**
 * Before the first push of a project: the copy that already uses its name (also one half uploaded, without project.json),
 * and a free name for a new one (#79). Null when the name is free.
 */
export const findSameNameCopy = async (provider: ProjectSyncProvider, projectName: string) => {
  const auth = await getValidCloudAuth(provider);
  if (!auth?.accessToken) throw new Error('Cloud provider is not connected.');
  const name = projectName || 'untitled-project';
  const existing = await cloudCopyNamed(provider, name, auth.accessToken);
  if (!existing) return null;
  for (let number = 2; number < 100; number += 1) {
    const freeName = `${name} ${number}`;
    if (!(await cloudCopyNamed(provider, freeName, auth.accessToken))) return { ...existing, freeName };
  }
  throw new Error(`The cloud already has many projects named “${name}”. Rename this one first.`);
};
