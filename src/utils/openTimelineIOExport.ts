/**
 * OpenTimelineIO of a sequence (#100), as version 0.15 and later of the official library write it: `Clip.2` with
 * `media_references`. DaVinci Resolve reads it since 18.5.
 */
import { timecodeStart } from './fcpxmlExport.ts';
import { sequenceRate, type Sequence, type SequenceClip, type SequenceMarker, type SequenceTrack } from './sequence.ts';

type FileUrl = (clip: Pick<SequenceClip, 'path' | 'url'>) => string;

const KEY = 'DEFAULT_MEDIA';
/** Whether the sound of a clip is written on a track of its own. */
const isHeard = (clip: SequenceClip) => clip.kind === 'video' && clip.file.hasAudio !== false && clip.volume > 0;
/** The colours the format names; ours on the left. */
const MARKER_COLORS = new Map(Object.entries({ green: 'GREEN', red: 'RED', violet: 'PURPLE', orange: 'ORANGE', yellow: 'YELLOW', white: 'WHITE', blue: 'BLUE', cyan: 'CYAN' }));

export const buildOpenTimelineIO = (sequence: Sequence, fileUrl: FileUrl): string => {
  const rate = sequence.rate.num / sequence.rate.den;
  const time = (frames: number) => ({ OTIO_SCHEMA: 'RationalTime.1', value: frames, rate });
  const range = (start: number, duration: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(start), duration: time(duration) });
  const item = (name: string, ours: Record<string, unknown>) => ({ name, metadata: { ai_video_editor: ours }, effects: [] as unknown[], markers: [] as unknown[], enabled: true });

  /** What there is of a file and where a clip starts in it, in the file's own frames and timecode, by which editors find it. */
  const mediaOf = (clip: SequenceClip) => {
    let own = sequence.rate;
    try { if (clip.file.fps) own = sequenceRate(clip.file.fps); } catch { /* a rate no editor has: that of the sequence */ }
    const ownRate = own.num / own.den;
    const { n, d } = timecodeStart(clip.file.timecode, own);
    const first = Math.round((n * own.num) / (d * own.den));
    const inOwn = (frames: number) => { const value = (frames / rate) * ownRate; return Math.abs(value - Math.round(value)) < 1e-6 ? Math.round(value) : value; };
    // A still has no length: it is as long as it is shown. A clip that reads the last part of a file, rounded up, is not cut.
    const needed = Math.ceil(inOwn(clip.kind === 'image' ? clip.duration : clip.sourceIn + clip.duration * clip.speed) - (clip.speed === 1 ? 1e-6 : clip.speed));
    const length = clip.kind === 'image' ? needed : Math.max(needed, Math.round((clip.file.duration ?? 0) * ownRate));
    const at = (value: number) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate: ownRate });
    return { from: at(first + inOwn(clip.sourceIn)), available: { OTIO_SCHEMA: 'TimeRange.1', start_time: at(first), duration: at(length) } };
  };
  const clipOf = (clip: SequenceClip, track: SequenceTrack) => {
    const media = mediaOf(clip);
    const made = item(clip.name, {
      clip_id: clip.id, media_id: clip.mediaId, track_id: track.id, timeline_start: (clip.start * sequence.rate.den) / sequence.rate.num,
      speed: clip.speed, volume: clip.volume, sound_apart: isHeard(clip), ...(clip.shot === undefined ? {} : { shot: clip.shot }),
    });
    if (clip.speed !== 1) made.effects.push({ OTIO_SCHEMA: 'LinearTimeWarp.1', name: 'Speed', effect_name: 'LinearTimeWarp', time_scalar: clip.speed, metadata: {}, enabled: true });
    return {
      OTIO_SCHEMA: 'Clip.2', ...made,
      source_range: { OTIO_SCHEMA: 'TimeRange.1', start_time: media.from, duration: time(clip.duration) },
      media_references: {
        [KEY]: {
          OTIO_SCHEMA: 'ExternalReference.1', name: clip.name, target_url: fileUrl(clip),
          available_range: media.available, available_image_bounds: null,
          metadata: { ai_video_editor: { media_id: clip.mediaId, media_type: clip.kind, ...(clip.path ? { project_path: clip.path } : {}) } },
        },
      },
      active_media_reference_key: KEY,
    };
  };
  const trackOf = (track: SequenceTrack, kind: 'Video' | 'Audio', more: Record<string, unknown> = {}) => {
    const children: unknown[] = [];
    let end = 0;
    for (const clip of track.clips) {
      if (clip.start > end) children.push({ OTIO_SCHEMA: 'Gap.1', ...item('Gap', {}), source_range: range(0, clip.start - end) });
      children.push(clipOf(clip, track));
      end = clip.start + clip.duration;
    }
    return { OTIO_SCHEMA: 'Track.1', ...item(track.name, { track_id: track.id, ...more }), kind, source_range: null, children };
  };
  /** A track holds either pictures or sounds here, so the sound of a video goes on a track of its own. */
  const soundOf = (track: SequenceTrack) => {
    const clips = track.clips.filter(isHeard);
    return clips.length ? [trackOf({ id: `${track.id}-sound`, name: `${track.name} sound`, clips }, 'Audio', { sound_of: track.id })] : [];
  };
  const markerOf = (marker: SequenceMarker) => ({
    OTIO_SCHEMA: 'Marker.2', name: marker.name, color: MARKER_COLORS.get(marker.color ?? '') ?? 'GREEN', comment: marker.comment ?? '',
    marked_range: range(marker.frame, marker.duration ?? 0), metadata: {},
  });

  return JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1',
    name: sequence.name,
    global_start_time: null,
    metadata: { ai_video_editor: { interchange: 'OpenTimelineIO', schema_version: 2, fps: rate, width: sequence.width, height: sequence.height } },
    tracks: {
      OTIO_SCHEMA: 'Stack.1', ...item('tracks', {}), source_range: null, markers: sequence.markers.map(markerOf),
      children: [...sequence.video.map((track) => trackOf(track, 'Video')), ...sequence.audio.map((track) => trackOf(track, 'Audio')), ...sequence.video.flatMap(soundOf)],
    },
  });
};
