/** What the Export page asks for (#108): one film of the whole timeline, or its files for DaVinci Resolve. */
import type { FilmJob } from '../services/filmExport';

export type FilmQuality = 'high' | 'standard' | 'small';
export type FilmSettings = {
  /** Without its extension. Empty: the name of the project. */
  filename: string;
  width: number;
  height: number;
  fps: number;
  quality: FilmQuality;
  /** The project folder as the computer with the editor sees it, and the project it was typed for. */
  hostFolder: string;
  hostFolderOf: string;
};

export const FILM_SIZES: ReadonlyArray<{ width: number; height: number; label: string }> = [
  { width: 1920, height: 1080, label: '1080p · 1920 × 1080' },
  { width: 3840, height: 2160, label: '4K · 3840 × 2160' },
  { width: 1280, height: 720, label: '720p · 1280 × 720' },
  { width: 1920, height: 816, label: 'Cinema 2.35 · 1920 × 816' },
  { width: 1080, height: 1920, label: 'Vertical · 1080 × 1920' },
  { width: 1080, height: 1350, label: 'Portrait 4:5 · 1080 × 1350' },
  { width: 1080, height: 1080, label: 'Square · 1080 × 1080' },
];
export const FILM_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
export const FILM_QUALITIES: ReadonlyArray<{ id: FilmQuality; label: string }> = [
  { id: 'high', label: 'High: for editing or publishing' },
  { id: 'standard', label: 'Standard' },
  { id: 'small', label: 'Small file: to share a draft' },
];
export const DEFAULT_FILM_SETTINGS: FilmSettings = { filename: '', width: 1920, height: 1080, fps: 24, quality: 'high', hostFolder: '', hostFolderOf: '' };

const text = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '');
const side = (value: unknown, standard: number) => {
  const pixels = Math.round(Number(value) / 2) * 2;
  return pixels >= 16 && pixels <= 8192 ? pixels : standard;
};
/** Any saved or asked value put in order. */
export const normalizeFilmSettings = (value: unknown): FilmSettings => {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof FilmSettings, unknown>>;
  return {
    filename: text(saved.filename, 120),
    width: side(saved.width, DEFAULT_FILM_SETTINGS.width),
    height: side(saved.height, DEFAULT_FILM_SETTINGS.height),
    fps: FILM_RATES.find((rate) => Math.abs(rate - Number(saved.fps)) < 0.006) ?? DEFAULT_FILM_SETTINGS.fps,
    quality: FILM_QUALITIES.find(({ id }) => id === saved.quality)?.id ?? DEFAULT_FILM_SETTINGS.quality,
    hostFolder: text(saved.hostFolder, 1000),
    hostFolderOf: text(saved.hostFolderOf, 4000),
  };
};

/** The folder typed for this project: the one of another film would lead to files of the same name. */
export const hostFolderFor = (settings: FilmSettings, projectPath: string | null | undefined) => (settings.hostFolderOf === (projectPath ?? '') ? settings.hostFolder : '');

/** The name a film gets: letters of any language, without what a file name cannot hold. */
export const filmName = (typed: string, projectName?: string | null, projectPath?: string | null): string => {
  const folder = (projectPath ?? '').replace(/[/\\]+$/, '').split(/[/\\]/).pop() ?? '';
  for (const name of [typed, projectName ?? '', folder]) {
    // Nor the marks that turn text around and make a name read as another.
    // eslint-disable-next-line no-control-regex
    const clean = name.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').slice(0, 120).replace(/[. ]+$/, '');
    if (clean) return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `Film ${clean}` : clean; // Windows keeps those names
  }
  return 'Film';
};

/** The export as an open project shows it: how one of another project ended is not its business. */
export const jobOf = (job: FilmJob, projectPath: string | null | undefined): FilmJob => {
  if (job.projectPath === (projectPath ?? undefined)) return job;
  return job.status === 'running' ? { status: 'running', percent: job.percent } : { status: 'idle', percent: 0 };
};
