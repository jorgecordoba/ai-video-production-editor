/**
 * Builds the text of one interchange file (FCPXML, OTIO, Nuke, Natron, VFX
 * handoff manifest, OCIO manifest) from delivery settings and the timeline,
 * for the Export page, which downloads it, and for agents (MCP: export_ai_interchange).
 */
import type { MediaItem, TimelineClip, TimelineTrack } from '../../types';
import { sequenceFromTimeline, type TimelineSequenceInput } from '../../utils/sequence';
import { clipFileUrl, desktopSequenceSources } from '../../utils/sequenceSources';
import type { ExportColorProfile, ExportContainer, ExportVideoCodec } from '../../utils/exportSettings';
import { buildFcpxml } from '../../utils/fcpxmlExport';
import { buildOpenTimelineIO } from '../../utils/openTimelineIOExport';
import { buildOpenColorIOManifest, type OpenColorIOConfigId } from '../../utils/openColorIO';
import { buildVfxHandoffManifest } from '../../utils/vfxHandoffManifest';
import { buildNatronPythonScriptFromVfxHandoffManifest, buildNukeScriptFromVfxHandoffManifest } from '../../utils/vfxScriptExport';
import { constrainVideo, hostFolderFor, sanitizeStem, INTERCHANGE_FORMATS, type DeliverySettings, type InterchangeFormat } from './deliveryModel';

export type InterchangeFile = { format: InterchangeFormat; fileName: string; mimeType: string; text: string; note: string };

export async function buildInterchangeFile(
  format: InterchangeFormat,
  settings: DeliverySettings,
  project: { mediaItems: MediaItem[]; timelineClips: TimelineClip[]; timelineTracks: TimelineTrack[]; markers?: TimelineSequenceInput['markers']; projectPath?: string | null; /** Stops measuring files. */ cancelled?: () => boolean },
): Promise<InterchangeFile> {
  const meta = INTERCHANGE_FORMATS.find((entry) => entry.id === format);
  if (!meta) throw new Error(`Unknown interchange format ${format}.`);
  const { mediaItems: media, timelineClips: clips, timelineTracks: tracks } = project;
  const video = constrainVideo(settings.video);
  const projectName = sanitizeStem(settings.filename);
  const fileName = `${projectName}.${meta.ext}`;
  const base = {
    projectName,
    filename: `${projectName}.${video.codec === 'prores' ? 'mov' : video.container}`,
    fps: video.fps,
    width: video.width,
    height: video.height,
    colorProfile: video.colorProfile as ExportColorProfile,
    bitDepth: video.bitDepth,
    videoCodec: video.codec as ExportVideoCodec,
    container: (video.codec === 'prores' ? 'mov' : video.container) as ExportContainer,
    ocioConfigId: settings.interchange.ocioConfigId as OpenColorIOConfigId,
    ocioConfigPath: settings.interchange.ocioConfigPath,
  };
  if (format !== 'ocio-manifest' && clips.length === 0) throw new Error('The timeline is empty.');
  const timeline = { projectName, fps: video.fps, width: video.width, height: video.height, mediaItems: media, timelineClips: clips, timelineTracks: tracks };
  const vfx = () => buildVfxHandoffManifest({ ...base, handleFrames: settings.interchange.vfxHandleFrames, mediaItems: media, timelineClips: clips, timelineTracks: tracks });
  switch (format) {
    case 'nuke':
      return { format, fileName, mimeType: 'text/plain', text: buildNukeScriptFromVfxHandoffManifest(vfx()), note: 'Nuke script with Read nodes, handles and OCIO notes.' };
    case 'natron':
      return { format, fileName, mimeType: 'text/x-python', text: buildNatronPythonScriptFromVfxHandoffManifest(vfx()), note: 'Natron Python script with project settings and Read nodes.' };
    case 'vfx-manifest':
      return { format, fileName, mimeType: 'application/json', text: vfx(), note: 'VFX handoff manifest (Resolve, Nuke, Natron, OpenRV, Blender).' };
    case 'ocio-manifest':
      return { format, fileName, mimeType: 'application/json', text: buildOpenColorIOManifest(base), note: 'OCIO / ACES colour manifest.' };
    case 'otio':
    case 'fcpxml':
    default: {
      const host = hostFolderFor(settings.interchange, project.projectPath).trim();
      const fileUrl = clipFileUrl(project.projectPath, host);
      const sources = desktopSequenceSources(project.projectPath);
      const look: typeof sources.look = async (media) => (project.cancelled?.() ? { exists: false, duration: null } : sources.look(media));
      const sequence = await sequenceFromTimeline({ ...timeline, projectName: settings.filename || projectName, markers: project.markers }, { ...sources, look });
      const outside = host && [...sequence.video, ...sequence.audio].some((track) => track.clips.some((clip) => !clip.path));
      const notes = [...sequence.notes, ...(host ? [`Its files point to ${host}.`] : []), ...(outside ? ['Files outside the project folder keep the path of this computer.'] : [])];
      if (format === 'otio') {
        const loud = [...sequence.video, ...sequence.audio].some((track) => track.clips.some((clip) => clip.volume !== 1));
        return { format, fileName, mimeType: 'application/vnd.opentimelineio+json', text: buildOpenTimelineIO(sequence, fileUrl), note: ['OpenTimelineIO for DaVinci Resolve 18.5 and later, and other editors.', ...notes, ...(loud ? ['The format has no volumes: set them there.'] : [])].join(' ') };
      }
      return { format, fileName, mimeType: 'application/xml', text: buildFcpxml(sequence, fileUrl), note: ['FCPXML 1.10 for DaVinci Resolve and Final Cut Pro.', ...notes].join(' ') };
    }
  }
}
