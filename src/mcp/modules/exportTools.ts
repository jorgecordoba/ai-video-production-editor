/**
 * MCP tools: the Export page. One MP4 of the whole timeline, and its files for DaVinci Resolve. Everything is made on this
 * computer: nothing is spent.
 */
import { removedFromClips, removedNotice } from '../../playback/basicClip.ts';
import { FILM_QUALITIES, FILM_RATES, hostFolderFor, jobOf, type FilmSettings } from '../../utils/filmSettings.ts';
import type { FilmProject, ResolveFormat } from '../../utils/resolveFiles.ts';
import type { FilmJob, FilmState } from '../../services/filmExport.ts';
import { createServiceLoader } from '../serviceLoader.ts';
import { registerStudioToolModule, str, type StudioToolContext, type StudioToolModule } from '../toolModules.ts';

type ExportLib = {
  getFilmState: () => FilmState;
  setFilmSettings: (patch: Partial<FilmSettings>) => void;
  canExportFilm: () => boolean;
  exportFilm: (project: FilmProject) => Promise<FilmJob>;
  cancelFilm: () => Promise<boolean>;
  writeResolveFile: (format: ResolveFormat, project: FilmProject, includeText?: boolean) => Promise<{ fileName: string; path: string; note: string; text?: string }>;
  buildResolveFile: typeof import('../../utils/resolveFiles.ts').buildResolveFile;
};
export const exportLib = createServiceLoader<ExportLib>(async () => {
  const [film, resolve] = await Promise.all([import('../../services/filmExport.ts'), import('../../utils/resolveFiles.ts')]);
  return { ...film, buildResolveFile: resolve.buildResolveFile };
});

const FORMATS: ResolveFormat[] = ['fcpxml', 'otio'];

const projectOf = (ctx: StudioToolContext): FilmProject => {
  const { mediaItems, timelineClips, timelineTracks, projectPath, projectName, extras } = ctx.getState();
  return { mediaItems, timelineClips, timelineTracks, markers: extras.markers as FilmProject['markers'], projectPath, projectName };
};
/** Of the open project only. The folder that the user typed for the other computer is only read. */
const shown = (lib: ExportLib, ctx: StudioToolContext) => {
  const { settings, job: last } = lib.getFilmState();
  const { projectPath } = ctx.getState();
  const { projectPath: _of, ...job } = jobOf(last, projectPath);
  const hostFolder = hostFolderFor(settings, projectPath);
  const { filename, width, height, fps, quality } = settings;
  return { settings: { filename, width, height, fps, quality, ...(hostFolder ? { hostFolder } : {}) }, job };
};
const leftOut = (ctx: StudioToolContext) => {
  const { timelineClips, mediaItems } = ctx.getState();
  const notice = removedNotice(removedFromClips(timelineClips, mediaItems));
  return notice ? { notice: `${notice}.` } : {};
};

export const EXPORT_TOOL_MODULE: StudioToolModule = {
  id: 'export',
  label: 'Deliver (Export)',
  tools: [
    {
      name: 'export_get',
      description: 'Read the export settings (filename, size, frames per second, quality) and the export that is running or that ended last (status, percent, outputPath, error).',
      parameters: { type: 'object', properties: {} },
      handler: async (_args, ctx) => ({ ...shown(await exportLib.get(), ctx), ...leftOut(ctx) }),
    },
    {
      name: 'export_settings_set',
      description: `Change the export settings. width and height in even pixels, from 16 to 8192. fps: ${FILM_RATES.join(', ')}. An empty filename uses the name of the project.`,
      writes: true,
      parameters: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: 'Without a folder or extension.' },
          width: { type: 'integer', minimum: 16, maximum: 8192 },
          height: { type: 'integer', minimum: 16, maximum: 8192 },
          fps: { type: 'number', enum: FILM_RATES },
          quality: { type: 'string', enum: FILM_QUALITIES.map(({ id }) => id) },
        },
      },
      handler: async (args, ctx) => {
        const lib = await exportLib.get();
        const patch: Record<string, unknown> = {};
        for (const key of ['filename', 'width', 'height', 'fps', 'quality']) if (args[key] !== undefined) patch[key] = args[key];
        if (!Object.keys(patch).length) throw new Error('Pass filename, width, height, fps or quality.');
        for (const key of ['width', 'height']) {
          const side = patch[key];
          if (side !== undefined && (typeof side !== 'number' || !(side >= 16 && side <= 8192) || side % 2)) throw new Error(`${key} must be an even number from 16 to 8192.`);
        }
        if (patch.fps !== undefined && !FILM_RATES.includes(patch.fps as number)) throw new Error(`fps must be one of ${FILM_RATES.join(', ')}.`);
        if (patch.quality !== undefined && !FILM_QUALITIES.some(({ id }) => id === patch.quality)) throw new Error('quality must be high, standard or small.');
        if (patch.filename !== undefined && typeof patch.filename !== 'string') throw new Error('filename must be a text.');
        lib.setFilmSettings(patch as Partial<FilmSettings>);
        return shown(lib, ctx);
      },
    },
    {
      name: 'export_film',
      description: 'Export the whole timeline as one MP4 into the exports folder of the project. It goes on in the background: read export_get for its progress. An existing film is never overwritten.',
      writes: true,
      parameters: { type: 'object', properties: {} },
      handler: async (_args, ctx) => {
        const lib = await exportLib.get();
        const project = projectOf(ctx);
        if (!project.timelineClips.length) throw new Error('The timeline is empty.');
        if (!project.projectPath) throw new Error('Save the project first: the film goes to its exports folder.');
        if (!lib.canExportFilm()) throw new Error('The MP4 export needs the local server (npm start).');
        if (lib.getFilmState().job.status === 'running') throw new Error('A film is already being exported.');
        void lib.exportFilm(project);
        return { ...shown(lib, ctx), ...leftOut(ctx) };
      },
    },
    {
      name: 'export_cancel',
      description: 'Stop the export that is running. Its unfinished file is deleted.',
      writes: true,
      parameters: { type: 'object', properties: {} },
      handler: async () => ({ cancelled: await (await exportLib.get()).cancelFilm() }),
    },
    {
      name: 'export_resolve_file',
      description: 'Make a file of the timeline for DaVinci Resolve and other editors, with the current export settings: fcpxml, or otio (Resolve 18.5 and later). It is written to the deliver folder of the project, with a list of the files it uses (.paths.json); includeText also returns it.',
      writes: true,
      parameters: { type: 'object', properties: { format: { type: 'string', enum: FORMATS }, includeText: { type: 'boolean' } }, required: ['format'] },
      handler: async (args, ctx) => {
        const format = str(args, 'format') as ResolveFormat;
        if (!FORMATS.includes(format)) throw new Error(`format must be one of ${FORMATS.join(', ')}.`);
        const lib = await exportLib.get();
        const project = projectOf(ctx);
        const { projectPath } = project;
        if (!projectPath) {
          const { fileName, note, text } = await lib.buildResolveFile(format, lib.getFilmState().settings, project);
          return { format, fileName, note, path: null, text };
        }
        const { fileName, path, note, text } = await lib.writeResolveFile(format, project, args.includeText === true); // in the project it was asked for, whichever is open now
        return { format, fileName, note, path: `${projectPath.replace(/[/\\]$/, '')}/${path}`, ...(text === undefined ? {} : { text }) };
      },
    },
  ],
};

registerStudioToolModule(EXPORT_TOOL_MODULE);
