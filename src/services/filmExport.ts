/**
 * The export of the film (#108): its settings, kept on this computer, and the one that is running. Outside the page, so
 * that it goes on when the user leaves it and agents can use it too.
 */
import type { MediaItem } from '../types';
import { backend } from '../backend/client.ts';
import { handoffOf, type FilmProject, type ResolveFormat } from '../utils/resolveFiles.ts';
import { DEFAULT_FILM_SETTINGS, filmName, normalizeFilmSettings, type FilmSettings } from '../utils/filmSettings.ts';
import { isLeftOutside, savedFileUrl } from './projectService.ts';
import { startTask } from './taskCenter.ts';

export type FilmJob = {
  /** Of which project. */
  projectPath?: string;
  status: 'idle' | 'running' | 'done' | 'cancelled' | 'error';
  percent: number;
  outputPath?: string;
  seconds?: number;
  error?: string;
};
export type FilmState = { settings: FilmSettings; job: FilmJob };

const STORAGE_KEY = 'avpe.film.v1';
const saved = (): FilmSettings => {
  try { return normalizeFilmSettings(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')); } catch { return DEFAULT_FILM_SETTINGS; }
};

let state: FilmState = { settings: saved(), job: { status: 'idle', percent: 0 } };
let runningId = '';
const listeners = new Set<() => void>();
const change = (next: Partial<FilmState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

export const getFilmState = () => state;
export const subscribeFilm = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const setFilmSettings = (patch: Partial<FilmSettings>) => {
  change({ settings: normalizeFilmSettings({ ...state.settings, ...patch }) });
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings)); } catch { /* it lasts until the app closes */ }
};

/** What was imported after opening the project plays from memory or from another folder: its file is where the last save put it. */
export const withSavedFiles = (items: MediaItem[], projectPath?: string | null): MediaItem[] => (projectPath ? items.map((item) => {
  const url = savedFileUrl(projectPath, item.url);
  return url ? { ...item, url } : item;
}) : items);

/** The timeline for DaVinci Resolve, in the deliver folder of its project. */
export const writeResolveFile = async (format: ResolveFormat, project: FilmProject, includeText = false): Promise<{ fileName: string; path: string; note: string; text?: string }> => {
  const write = backend().handoff?.write;
  if (!write || !project.projectPath) throw new Error('Files for other editors need a saved project.');
  const { timelineClips, timelineTracks, markers, projectPath } = project;
  const { name, hostFolder, ...size } = handoffOf(state.settings, project);
  const { files: [path], notes: [note], texts } = await write({ folderPath: projectPath, project: { mediaItems: withSavedFiles(project.mediaItems, projectPath), timelineClips, timelineTracks, markers }, formats: [format], settings: { filename: name, ...size }, hostFolder, ...(includeText ? { includeText } : {}) });
  return { fileName: path.split('/').pop()!, path, note, ...(texts ? { text: texts[0] } : {}) };
};

const api = () => backend().project;
export const canExportFilm = () => Boolean(api()?.exportFilm);

/** Originals that came with the project and are outside it: the server asks before the film is made with them (#268). */
const originalsOutside = (items: MediaItem[]) => [...new Set(items.flatMap(({ url, sourceUrl }) => (sourceUrl && sourceUrl !== url && isLeftOutside(sourceUrl) ? [sourceUrl] : [])))];

/** Exports the timeline as it is now. It never throws: how it ended is in the state it returns. */
export const exportFilm = async (project: FilmProject): Promise<FilmJob> => {
  if (runningId) return { status: 'error', percent: 0, error: 'A film is already being exported.' };
  const files = api();
  const projectPath = project.projectPath ?? undefined;
  const end = (ended: FilmJob) => { const job = { ...ended, projectPath }; change({ job }); return job; };
  if (!files?.exportFilm) return end({ status: 'error', percent: 0, error: 'The MP4 export needs the local server (npm start).' });
  if (!project.projectPath) return end({ status: 'error', percent: 0, error: 'Save the project first: the film goes to its exports folder.' });
  const { filename, width, height, fps, quality } = state.settings;
  const name = filmName(filename, project.projectName, project.projectPath);
  const jobId = runningId = `film-${Date.now()}`;
  const task = startTask({ label: `Export · ${name}.mp4`, kind: 'export', provider: 'ffmpeg', message: 'Starting…', progress: 0 });
  change({ job: { status: 'running', percent: 0, projectPath } });
  const stopListening = files.onExportProgress?.((progress) => {
    if (progress.jobId !== jobId || runningId !== jobId) return;
    change({ job: { status: 'running', percent: progress.percent, projectPath } });
    task.update({ progress: progress.percent / 100, message: `${Math.round(progress.percent)} %` });
  });
  try {
    const { timelineClips, timelineTracks } = project;
    const mediaItems = withSavedFiles(project.mediaItems, project.projectPath);
    const outside = originalsOutside(mediaItems);
    const result = await files.exportFilm({ folderPath: project.projectPath, project: { mediaItems, timelineClips, timelineTracks }, settings: { filename: name, width, height, fps, quality }, jobId, ...(outside.length ? { outside } : {}) });
    if (result.ok) {
      task.complete(`Saved: ${result.outputPath}`);
      return end({ status: 'done', percent: 100, outputPath: result.outputPath, seconds: result.seconds });
    }
    if (result.cancelled) {
      task.cancel();
      return end({ status: 'cancelled', percent: 0 });
    }
    throw new Error(result.error || 'The film could not be exported.');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    task.fail(message);
    return end({ status: 'error', percent: 0, error: message });
  } finally {
    runningId = '';
    stopListening?.();
  }
};

export const cancelFilm = async (): Promise<boolean> => Boolean(runningId && (await api()?.cancelExport?.({ jobId: runningId }))?.ok);
