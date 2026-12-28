/** The timeline as a file for DaVinci Resolve and other editors, for the Export page and for agents. */
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { buildFcpxml } from './fcpxmlExport';
import { filmName, hostFolderFor, type FilmSettings } from './filmSettings';
import { buildOpenTimelineIO } from './openTimelineIOExport';
import { sequenceFromTimeline, type TimelineSequenceInput } from './sequence';
import { clipFileUrl, desktopSequenceSources } from './sequenceSources';

export type ResolveFormat = 'fcpxml' | 'otio';
export type ResolveFile = { fileName: string; mimeType: string; text: string; note: string };
export type FilmProject = { mediaItems: MediaItem[]; timelineClips: TimelineClip[]; timelineTracks: TimelineTrack[]; markers?: TimelineSequenceInput['markers']; projectPath?: string | null; projectName?: string | null };

export async function buildResolveFile(format: ResolveFormat, settings: FilmSettings, project: FilmProject): Promise<ResolveFile> {
  const { mediaItems, timelineClips, timelineTracks, markers, projectPath } = project;
  if (!timelineClips.length) throw new Error('The timeline is empty.');
  const projectName = filmName(settings.filename, project.projectName, projectPath);
  const host = hostFolderFor(settings, projectPath).trim();
  const fileUrl = clipFileUrl(projectPath, host);
  const sequence = await sequenceFromTimeline({ projectName, fps: settings.fps, width: settings.width, height: settings.height, mediaItems, timelineClips, timelineTracks, markers }, desktopSequenceSources(projectPath));
  const clips = [...sequence.video, ...sequence.audio].flatMap((track) => track.clips);
  const notes = [
    ...sequence.notes,
    ...(host ? [`Its files point to ${host}.`] : []),
    ...(host && clips.some((clip) => !clip.path) ? ['Files outside the project folder keep the path of this computer.'] : []),
  ];
  if (format === 'fcpxml') {
    return { fileName: `${projectName}.fcpxml`, mimeType: 'application/xml', text: buildFcpxml(sequence, fileUrl), note: ['FCPXML 1.10 for DaVinci Resolve and Final Cut Pro.', ...notes].join(' ') };
  }
  const hasVolumes = clips.some((clip) => clip.volume !== 1);
  return {
    fileName: `${projectName}.otio`, mimeType: 'application/vnd.opentimelineio+json', text: buildOpenTimelineIO(sequence, fileUrl),
    note: ['OpenTimelineIO for DaVinci Resolve 18.5 and later, and other editors.', ...notes, ...(hasVolumes ? ['The format has no volumes: set them there.'] : [])].join(' '),
  };
}
