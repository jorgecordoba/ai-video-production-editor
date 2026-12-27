import type { RunwayDraftTake, ShotPrompt } from '../types';

type VideoTakes = Pick<ShotPrompt, 'videoUrl' | 'videoVersions' | 'selectedVideoIndex'>;

/**
 * A shot's takes as one list: its versions plus the shown take when the list lacks it. Projects
 * saved by upstream keep the shown take (a project file) apart from videoVersions (raw URLs), so
 * on load the shown take is often missing from the list.
 */
export const takesOf = (shot: VideoTakes) => {
  const versions = (shot.videoVersions || []).filter(Boolean);
  return shot.videoUrl && !versions.includes(shot.videoUrl) ? [...versions, shot.videoUrl] : versions;
};

/** Append a take (unless it is already there) and select it; earlier takes, and the shown one, stay. */
export const withVideoVersion = <T extends VideoTakes>(shot: T, url: string): T => {
  const versions = takesOf(shot);
  if (!versions.includes(url)) versions.push(url);
  return { ...shot, videoUrl: url, videoVersions: versions, selectedVideoIndex: versions.indexOf(url) };
};

/**
 * Append several takes (skipping ones already there) and select `selected`. Builds on takesOf,
 * so a shown take missing from videoVersions (projects saved by upstream) is kept.
 */
export const withVideoVersions = <T extends VideoTakes>(shot: T, urls: string[], selected: string): T => {
  const versions = takesOf(shot);
  for (const url of [...urls, selected]) if (url && !versions.includes(url)) versions.push(url);
  return { ...shot, videoUrl: selected, videoVersions: versions, selectedVideoIndex: versions.indexOf(selected) };
};

/**
 * Show one of the shot's takes (Use take, review "select best"). Works over takesOf and stores that
 * list, so the take shown before, when it was missing from videoVersions (upstream projects), stays
 * a take instead of dropping out (review 5, R5-2). A URL that is not a take of the shot is ignored.
 */
export const selectTake = <T extends VideoTakes>(shot: T, url: string): T => {
  const versions = takesOf(shot);
  const index = versions.indexOf(url);
  if (index < 0) return shot;
  return { ...shot, videoVersions: versions, selectedVideoIndex: index, videoUrl: url };
};

/** Index of the shown take in takesOf(shot) (the last one when nothing is shown). */
export const shownTakeIndex = (shot: VideoTakes) => {
  const versions = takesOf(shot);
  const index = shot.videoUrl ? versions.indexOf(shot.videoUrl) : -1;
  return index >= 0 ? index : Math.max(0, versions.length - 1);
};

/**
 * Show the previous (-1) or next (+1) take. Walks takesOf, and stores that list, so a shown take
 * missing from videoVersions (upstream projects) stays a take instead of being replaced.
 */
export const stepTake = <T extends VideoTakes>(shot: T, delta: number): T => {
  const versions = takesOf(shot);
  if (!versions.length) return shot;
  const index = Math.min(versions.length - 1, Math.max(0, shownTakeIndex(shot) + delta));
  return { ...shot, videoVersions: versions, selectedVideoIndex: index, videoUrl: versions[index] };
};

/**
 * What to do with a Library video before it becomes a take:
 * - keep: already a file on disk (file:// or a plain path), it survives a reload;
 * - copy: a blob:, data: or remote URL, copy it into the open project folder first;
 * - warn: same, but no project folder is open, so it is attached as is and may not survive a reload.
 */
export type LibraryVideoDurability = 'keep' | 'copy' | 'warn';

export const libraryVideoDurability = (url: string, hasProjectFolder: boolean): LibraryVideoDurability => {
  const value = url.trim();
  if (/^file:/i.test(value) || /^[a-z]:[\\/]/i.test(value) || value.startsWith('/') || value.startsWith('\\\\')) return 'keep';
  if (/^(blob|data|https?):/i.test(value)) return hasProjectFolder ? 'copy' : 'warn';
  // Unknown schemes (e.g. project-relative paths) are left alone.
  return 'keep';
};

/** "16:9" → 1.777…, "2.39:1" → 2.39, "235:100" → 2.35, "2.39" → 2.39; null when unreadable. */
export const aspectRatioValue = (ratio: string): number | null => {
  const [w, h = '1'] = ratio.split(':');
  const value = Number(w) / Number(h);
  return Number.isFinite(value) && value > 0 ? value : null;
};

/** Warning text when the video's shape differs from the shot's aspect ratio by more than 3 %. */
export const aspectMismatchWarning = (videoWidth: number, videoHeight: number, shotRatio: string): string | null => {
  const target = aspectRatioValue(shotRatio);
  if (!target || !(videoWidth > 0) || !(videoHeight > 0)) return null;
  const actual = videoWidth / videoHeight;
  if (Math.abs(actual - target) / target <= 0.03) return null;
  return `This video is ${videoWidth}×${videoHeight} (${actual.toFixed(2)}:1); the shot is ${shotRatio}.`;
};

/** Attach a Library video as the selected take and note where it came from in the shot's analysis notes. */
export const attachLibraryTake = <T extends VideoTakes & { analysisNotes?: string[] }>(shot: T, url: string, libraryName: string): T => {
  const next = withVideoVersion(shot, url);
  const take = (next.selectedVideoIndex ?? 0) + 1;
  const note = `Take v${take} attached from the Library: "${libraryName}".`;
  const notes = (shot.analysisNotes || []).filter((entry) => entry !== note);
  return { ...next, analysisNotes: [...notes, note] };
};

/**
 * A take whose media could not be read while saving. Either way it stays in project.json as a
 * pending take (its original URL) and is retried on every save; only the user removes it.
 * - transient: offline, timeout, 408/425/429/5xx: it will probably load later.
 * - permanent: dead blob: URL, unreadable local file, 401/403/404/410: it will not come back.
 * `url` is the take's real URL (used to remove it); `label` is a log-safe version of it.
 */
export type SkippedTake = { shot: number; take: number; url: string; label: string; reason: string; kind: 'transient' | 'permanent' };

/** A take saved by URL because it could not be read; `index` is its place among the shot's takes. */
export type PendingTake = { url: string; index: number };

/** What a manual save does when takes could not be read (asked before anything is written). */
/** How many takes are worth another try on their own: web files that failed for now, not expired links or local files. */
export const takesToRetry = (pending: SkippedTake[]): number =>
  pending.filter((take) => take.kind === 'transient' && /^https?:/i.test(take.url)).length;

export type TakeFailureDecision = 'retry' | 'keep' | 'remove' | 'cancel';

const PERMANENT_HTTP_STATUS = new Set([401, 403, 404, 410]);

/** Decide whether a take that failed to load may still work later. */
export const classifyTakeFailure = (url: string, error: unknown, online = true): SkippedTake['kind'] => {
  // The file is there, behind a link that leaves the project (a media folder on another disk): never suggest removing it (#78).
  if (/is a link to a file outside the project folder/.test(error instanceof Error ? error.message : String(error ?? ''))) return 'transient';
  // A blob: URL lives only as long as the page that made it; a local file that can't be read is gone.
  if (url.startsWith('blob:') || url.startsWith('file:')) return 'permanent';
  if (!online) return 'transient';
  const message = error instanceof Error ? error.message : String(error ?? '');
  const status = /Failed to fetch asset: (\d{3})/.exec(message);
  if (status) return PERMANENT_HTTP_STATUS.has(Number(status[1])) ? 'permanent' : 'transient';
  // No HTTP answer at all (network error, DNS, timeout): try again on the next save.
  return 'transient';
};

/**
 * The drive or volume a file:// URL is on, as a disk path ("E:/", "//server/share/",
 * "/Volumes/Disk/", "/media/me/Disk/", "/mnt/disk/", "/run/media/me/Disk/"), or null for
 * the system disk. A take there that cannot be read may only be on a drive that is unplugged
 * (review 6, L5): if the drive itself is missing, the take is not lost.
 */
export const fileUrlVolumeRoot = (url: string): string | null => {
  if (!url.startsWith('file:')) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  const path = decodeURIComponent(parsed.pathname);
  if (parsed.host) {
    const share = path.split('/').filter(Boolean)[0];
    return share ? `//${parsed.host}/${share}/` : null;
  }
  const drive = /^\/([A-Za-z]):\//.exec(path);
  if (drive) return `${drive[1].toUpperCase()}:/`;
  const mount = /^\/(Volumes\/[^/]+|media\/[^/]+\/[^/]+|run\/media\/[^/]+\/[^/]+|mnt\/[^/]+)\//.exec(path);
  return mount ? `/${mount[1]}/` : null;
};

/** Put pending takes back among the saved ones, at their original places. */
export const restorePendingTakes = (saved: string[], pending?: PendingTake[]) => {
  if (!pending?.length) return saved;
  const out = [...saved];
  for (const take of [...pending].sort((a, b) => a.index - b.index)) {
    if (!out.includes(take.url)) out.splice(Math.min(Math.max(take.index, 0), out.length), 0, take.url);
  }
  return out;
};

/** Remove the given takes from their shots; a shot whose shown take goes shows its newest remaining take. */
export const removeShotTakes = <T extends VideoTakes & { shot: number }>(shots: T[], takes: Array<{ shot: number; url: string }>): T[] => {
  if (!takes.length) return shots;
  return shots.map((shot) => {
    const gone = new Set(takes.filter((take) => take.shot === shot.shot).map((take) => take.url));
    if (!gone.size) return shot;
    // Over takesOf (review 5, R5-2): the shown take of an upstream project may be missing from videoVersions.
    const versions = takesOf(shot).filter((url) => !gone.has(url));
    const videoUrl = shot.videoUrl && !gone.has(shot.videoUrl) ? shot.videoUrl : versions[versions.length - 1];
    return {
      ...shot,
      videoVersions: versions.length ? versions : undefined,
      videoUrl,
      selectedVideoIndex: videoUrl ? versions.indexOf(videoUrl) : undefined,
    };
  });
};

/** A short, log-safe label for a take URL (no query strings, no data: payloads). */
export const describeTakeUrl = (url: string) => {
  if (url.startsWith('data:')) return `${url.slice(0, url.indexOf(',') > 0 ? url.indexOf(',') : 30)},…`;
  const clean = url.split(/[?#]/)[0];
  return clean.length > 120 ? `${clean.slice(0, 117)}…` : clean;
};

/**
 * The file a shot keeps as its selected take: the selected take if it was saved, otherwise the
 * newest take that was. `savedPathByTake[i]` is null when take i could not be read.
 */
export const pickSavedTakePath = (savedPathByTake: Array<string | null>, selected: number): string | null => {
  if (selected >= 0 && savedPathByTake[selected]) return savedPathByTake[selected];
  for (let i = savedPathByTake.length - 1; i >= 0; i--) {
    if (savedPathByTake[i]) return savedPathByTake[i];
  }
  return null;
};

/**
 * One status line for a save with unreadable takes, e.g.
 * "Saved. 2 takes are waiting to be saved (shot 4); 1 take can no longer be read and stays until you remove it (shot 7)."
 */
export const describeSkippedTakes = (skipped: SkippedTake[]) => {
  const part = (list: SkippedTake[], one: string, many: string) => {
    const shots = [...new Set(list.map((entry) => entry.shot))].sort((a, b) => a - b);
    return `${list.length} ${list.length === 1 ? one : many} (shot${shots.length === 1 ? '' : 's'} ${shots.join(', ')})`;
  };
  const pending = skipped.filter((entry) => entry.kind === 'transient');
  const lost = skipped.filter((entry) => entry.kind === 'permanent');
  const parts = [
    pending.length ? part(pending, 'take is waiting to be saved', 'takes are waiting to be saved') : '',
    lost.length ? part(lost, 'take can no longer be read and stays until you remove it', 'takes can no longer be read and stay until you remove them') : '',
  ].filter(Boolean);
  return `Saved. ${parts.join('; ')}.`;
};

/**
 * Saving renames every take to the shot's own file, so a draft's original videoUrl stops matching
 * the take it belongs to. Record the file each draft's take was saved as; keep the previous
 * videoPath when the take was not saved this time.
 */
export const linkDraftsToSavedTakes = (drafts: RunwayDraftTake[] | undefined, savedPathByUrl: Map<string, string>) =>
  drafts?.map((draft) => {
    const videoPath = savedPathByUrl.get(draft.videoUrl) ?? draft.videoPath;
    return videoPath ? { ...draft, videoPath } : draft;
  });

/** On load, point each draft at its take's file again so the shot's take and the draft match. */
export const resolveDraftTakeUrls = (drafts: RunwayDraftTake[] | undefined, resolve: (path: string) => string | null | undefined) =>
  drafts?.map((draft) => (draft.videoPath ? { ...draft, videoUrl: resolve(draft.videoPath) || draft.videoUrl } : draft));

/**
 * The project-relative path of a file URL inside the project folder, or null. `folderUrl` is the
 * project folder as a file URL without a trailing slash (what the save and load code build).
 */
/** "file:///c:/x" and "file:///C:/x" are the same file on Windows (review 5, R5-4). */
const withUpperDrive = (url: string) => url.replace(/^file:\/\/\/([a-z])(:|%3A)/i, (_match, drive: string, colon: string) => `file:///${drive.toUpperCase()}${colon}`);

export const projectRelativePath = (url: string, folderUrl: string): string | null => {
  if (!folderUrl) return null;
  // A folder at a root ("file:///C:/", "file:///") already ends in a slash. The drive letter's
  // case does not count: a folder opened as "c:\…" and saved as "C:\…" is the same folder.
  const folder = withUpperDrive(folderUrl);
  const prefix = folder.endsWith('/') ? folder : `${folder}/`;
  url = withUpperDrive(url);
  if (!url.startsWith('file:')) return null;
  // Windows paths (a drive or a UNC share) ignore letter case: "C:/Users/Me/Film" and
  // "C:/users/me/film" are one folder, and its files must not be copied again (review 6, L4).
  const caseInsensitive = /^file:\/\/\/[A-Z](:|%3A)/i.test(prefix) || /^file:\/\/[^/]/.test(prefix);
  const head = url.slice(0, prefix.length);
  if (caseInsensitive ? head.toLowerCase() !== prefix.toLowerCase() : head !== prefix) return null;
  try {
    // Per segment: decodeURI would leave %23 (#) and %3F (?) encoded.
    const relative = url.slice(prefix.length).split(/[?#]/)[0].split('/').map(decodeURIComponent).join('/');
    return relative && !relative.split(/[\\/]/).includes('..') ? relative : null;
  } catch {
    return null;
  }
};

/** The K of a storyboard image file named ..._image_vK.ext, or 0. */
export const imageFileNumber = (path: string) => {
  const match = /_image_v(\d+)(?:_\d+)?\.[a-z0-9]+$/i.exec(path);
  return match ? Number(match[1]) : 0;
};

/** The K of a take file named ..._video_vK.ext, or 0. */
export const takeFileNumber = (path: string) => {
  const match = /_video_v(\d+)(?:_\d+)?\.[a-z0-9]+$/i.exec(path);
  return match ? Number(match[1]) : 0;
};

/**
 * Discard one take of a shot (#27): it leaves the take list (the shot shows its newest remaining
 * take, or none), and its Runway draft and "What was sent" record go with it. A draft whose 1080p
 * upscale is the discarded take stays "upscaled" (that upscale was paid; it is in the Library), so
 * it is not offered for a second paid upscale. The file itself is not deleted.
 */
export const discardShotTake = <T extends VideoTakes & Pick<ShotPrompt, 'shot' | 'runwayDrafts' | 'takeRecords'>>(shot: T, url: string): T => {
  if (!url || !takesOf(shot).includes(url)) return shot;
  const [next] = removeShotTakes([shot], [{ shot: shot.shot, url }]);
  const drafts = shot.runwayDrafts?.filter((draft) => draft.videoUrl !== url);
  const records = shot.takeRecords && Object.prototype.hasOwnProperty.call(shot.takeRecords, url)
    ? Object.fromEntries(Object.entries(shot.takeRecords).filter(([key]) => key !== url))
    : shot.takeRecords;
  return {
    ...next,
    runwayDrafts: drafts?.length ? drafts : undefined,
    takeRecords: records && Object.keys(records).length ? records : undefined,
  };
};
