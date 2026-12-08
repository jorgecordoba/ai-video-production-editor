import type { ShotPrompt } from '../types';

type VideoTakes = Pick<ShotPrompt, 'videoUrl' | 'videoVersions' | 'selectedVideoIndex'>;

/** Append a take (unless it is already there) and select it; earlier takes stay untouched. */
export const withVideoVersion = <T extends VideoTakes>(shot: T, url: string): T => {
  const versions = [...(shot.videoVersions && shot.videoVersions.length ? shot.videoVersions : shot.videoUrl ? [shot.videoUrl] : [])];
  if (!versions.includes(url)) versions.push(url);
  return { ...shot, videoUrl: url, videoVersions: versions, selectedVideoIndex: versions.indexOf(url) };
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
