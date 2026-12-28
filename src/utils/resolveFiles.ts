/** The timeline as files for DaVinci Resolve and other editors. The service that writes them in the project is server/services/resolve-handoff.js. */
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { buildFcpxml } from './fcpxmlExport.ts';
import { filmName, hostFolderFor, type FilmSettings } from './filmSettings.ts';
import { isPlainDiskPath, trimFolderPath } from './fileUrl.ts';
import { onHost, type HostFolder } from './hostFolder.ts';
import { buildOpenTimelineIO } from './openTimelineIOExport.ts';
import { sequenceFromTimeline, type Sequence, type SequenceSources, type TimelineSequenceInput } from './sequence.ts';
import { clipFileUrl, desktopSequenceSources } from './sequenceSources.ts';

export type ResolveFormat = 'fcpxml' | 'otio';
export const RESOLVE_FORMATS: readonly ResolveFormat[] = ['fcpxml', 'otio'];
export type ResolveFile = { fileName: string; mimeType: string; text: string; note: string };
export type FilmProject = { mediaItems: MediaItem[]; timelineClips: TimelineClip[]; timelineTracks: TimelineTrack[]; markers?: TimelineSequenceInput['markers']; projectPath?: string | null; projectName?: string | null };

/** The files a sequence uses, each once, and where the computer with the editor looks for them. */
const pathsOf = (sequence: Sequence, folder: string | null | undefined, host: string, fileUrl: ReturnType<typeof clipFileUrl>) => {
  const root = trimFolderPath(host || folder || '');
  const slash = isPlainDiskPath(root) && !root.startsWith('/') ? '\\' : '/';
  const files = new Map<string, { name: string; kind: MediaItem['type']; inProject: string | null; path: string | null; address: string; clips: number }>();
  for (const clip of [...sequence.video, ...sequence.audio].flatMap((track) => track.clips)) {
    const address = fileUrl(clip);
    const known = files.get(address);
    if (known) { known.clips += 1; continue; }
    files.set(address, { name: clip.name, kind: clip.kind, inProject: clip.path, path: clip.path && root ? `${root.replace(/[\\/]+$/, '')}/${clip.path}`.replace(/[\\/]/g, slash) : null, address, clips: 1 });
  }
  return [...files.values()];
};

type Handoff = { name: string; width: number; height: number; fps: number; hostFolder: string; /** For files outside the project. */ around?: HostFolder | null };
/** Of a project in `folder`, whose media `sources` finds and measures. `paths` is the text of the list of its files. */
export async function buildHandoff(formats: readonly ResolveFormat[], { name, width, height, fps, hostFolder, around }: Handoff, project: FilmProject, folder: string | null | undefined, sources: SequenceSources): Promise<{ files: ResolveFile[]; paths: string }> {
  const { mediaItems, timelineClips, timelineTracks, markers } = project;
  if (!timelineClips.length) throw new Error('The timeline is empty.');
  const host = hostFolder.trim();
  const fileUrl = clipFileUrl(folder, host, around);
  const sequence = await sequenceFromTimeline({ projectName: name, fps, width, height, mediaItems, timelineClips, timelineTracks, markers }, sources);
  const clips = [...sequence.video, ...sequence.audio].flatMap((track) => track.clips);
  const notes = [
    ...sequence.notes,
    ...(host ? [`Its files point to ${host}.`] : []),
    // Around a container, `host` can be the folder there, and then the others are on that computer too.
    ...(host && host !== onHost(around, folder) && clips.some((clip) => !clip.path) ? ['Files outside the project folder keep the path of this computer.'] : []),
  ];
  const hasVolumes = clips.some((clip) => clip.volume !== 1);
  const files = formats.map((format): ResolveFile => (format === 'fcpxml'
    ? { fileName: `${name}.fcpxml`, mimeType: 'application/xml', text: buildFcpxml(sequence, fileUrl), note: ['FCPXML 1.10 for DaVinci Resolve and Final Cut Pro.', ...notes].join(' ') }
    : {
      fileName: `${name}.otio`, mimeType: 'application/vnd.opentimelineio+json', text: buildOpenTimelineIO(sequence, fileUrl),
      note: ['OpenTimelineIO for DaVinci Resolve 18.5 and later, and other editors.', ...notes, ...(hasVolumes ? ['The format has no volumes: set them there.'] : [])].join(' '),
    }));
  return { files, paths: JSON.stringify({ version: 1, sequence: name, framesPerSecond: Number((sequence.rate.num / sequence.rate.den).toFixed(3)), projectFolder: host || folder || null, files: pathsOf(sequence, folder, host, fileUrl) }, null, 2) };
}

/** What the page and the agents ask of a project for its Resolve files. */
export const handoffOf = (settings: FilmSettings, project: FilmProject): Handoff => ({
  name: filmName(settings.filename, project.projectName, project.projectPath), width: settings.width, height: settings.height, fps: settings.fps, hostFolder: hostFolderFor(settings, project.projectPath),
});

/** One file, made by the page: for a project that has no folder yet. */
export const buildResolveFile = async (format: ResolveFormat, settings: FilmSettings, project: FilmProject): Promise<ResolveFile> =>
  (await buildHandoff([format], handoffOf(settings, project), project, project.projectPath, desktopSequenceSources(project.projectPath))).files[0];
