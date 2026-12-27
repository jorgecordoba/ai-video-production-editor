/** Which media files a push uploads and a pull downloads (#79). */
import { MAX_CLOUD_FILE, type CloudCopy, type LocalFile } from './cloudSyncService.ts';
import { copyEach, type CopyFailure } from './projectAssetService.ts';

type Local = (path: string) => Promise<LocalFile | null>;
type Watch = {
  onProgress: (done: number, total: number, bytesLeft: number) => void;
  /** The rest is not wanted any more: ends with StoppedError. */
  isStopped?: () => boolean;
  /** Asked once, before the first download. */
  accept?: (files: number, bytes: number) => void;
};
export class StoppedError extends Error {}
const checkStopped = (watch: Watch) => { if (watch.isStopped?.()) throw new StoppedError('Stopped.'); };
type Result = { failed: CopyFailure[]; left: number; copied: string[] };

/** After these failures in a row the connection is gone. */
const MAX_IN_A_ROW = 5;
const TOO_LARGE = 'The file is larger than 1 GB, the limit of the cloud copy.';
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

const copyAll = async (files: Array<{ path: string; size: number }>, failed: CopyFailure[], copy: (path: string) => Promise<string | void>, watch: Watch): Promise<Result> => {
  const copied: string[] = [];
  let bytesLeft = files.reduce((sum, file) => sum + file.size, 0);
  const result = await copyEach(files.map((file) => file.path), async (path, index) => {
    if (watch.isStopped?.()) return 'Stopped.';
    watch.onProgress(index + 1, files.length, bytesLeft);
    bytesLeft -= files[index].size;
    const skipped = await copy(path);
    if (!skipped) copied.push(path);
    return skipped;
  }, MAX_IN_A_ROW);
  checkStopped(watch);
  return { failed: [...failed, ...result.failed], left: result.left, copied };
};

/** Uploads the files that are new or changed. One that cannot be read or uploaded does not stop the others (#78). */
export const pushFiles = async (cloud: CloudCopy, paths: string[], fingerprint: Local, read: (path: string) => Promise<Uint8Array | null>, watch: Watch): Promise<Result> => {
  const failed: CopyFailure[] = [];
  const changed: Array<{ path: string; size: number }> = [];
  for (const path of paths) {
    checkStopped(watch);
    try {
      const local = await fingerprint(path);
      if (!local) failed.push({ path, reason: 'The file is missing from the project folder.' });
      else if (cloud.has(path, local)) continue;
      else if (local.size > MAX_CLOUD_FILE) failed.push({ path, reason: TOO_LARGE });
      else changed.push({ path, size: local.size });
    } catch (error) {
      failed.push({ path, reason: reasonOf(error) });
    }
  }
  return copyAll(changed, failed, async (path) => {
    let data: Uint8Array | null;
    try {
      data = await read(path);
    } catch (error) {
      return reasonOf(error); // not a connection problem
    }
    if (!data) return 'The file is missing from the project folder.';
    if (data.byteLength > MAX_CLOUD_FILE) return TOO_LARGE;
    await cloud.upload(path, data);
  }, watch);
};

/** Downloads the files that are not here or are different, for the caller to put in place at the end. */
export const pullFiles = async (cloud: CloudCopy, paths: string[], fingerprint: Local, stage: (path: string, data: Uint8Array) => Promise<void>, watch: Watch): Promise<Result> => {
  const failed: CopyFailure[] = [];
  const wanted: Array<{ path: string; size: number }> = [];
  for (const path of paths) {
    checkStopped(watch);
    const size = cloud.size(path);
    if (size === null) {
      failed.push({ path, reason: 'The file is not in the cloud copy.' });
      continue;
    }
    if (size > MAX_CLOUD_FILE) {
      failed.push({ path, reason: TOO_LARGE });
      continue;
    }
    // One that is a link to outside is replaced (the link goes to conflicts/); in a linked folder, applying refuses it.
    const local = await fingerprint(path).catch(() => null);
    if (local && cloud.has(path, local)) continue;
    wanted.push({ path, size });
  }
  watch.accept?.(wanted.length, wanted.reduce((sum, file) => sum + file.size, 0));
  return copyAll(wanted, failed, async (path) => { await stage(path, await cloud.download(path)); }, watch);
};

export const describeBytes = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${Math.ceil(bytes / 1024)} KB`);
