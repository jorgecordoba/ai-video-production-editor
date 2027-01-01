/**
 * MCP tools: the timeline of the Edit page. Markers, playhead, and the same edits a person makes: add, move, trim, split,
 * delete, enable, volume and tracks. Times are seconds of the timeline.
 */
import { hasRemovedLook, hasRemovedRamp, isRemovedTitle, volumeOfTrack } from '../../playback/basicClip.ts';
import {
    addClip, canAddTrack, editPoints, itemsById, kindOfTrack, MOST_TRACKS, moveClip, removeClip, setClipVolume, splitClip, trackFor, trackLabel, trimClip,
} from '../../utils/basicTimeline.ts';
import {
    addMarker, MARKER_COLORS, nextMarker, normalizeMarkers, previousMarker, removeMarker, updateMarker, type MarkerColorId, type SequenceMarker,
} from '../../utils/markers.ts';
import { parseTimecodeInput } from '../../utils/timecodeInput.ts';
import { numArg, registerStudioToolModule, str, type StudioToolContext, type StudioToolModule } from '../toolModules.ts';
import type { TimelineClip, TimelineTrack } from '../../types.ts';

const TIMELINE_FPS = 24;
const COLOR_IDS = MARKER_COLORS.map((entry) => entry.id);

const markersOf = (ctx: StudioToolContext): SequenceMarker[] => normalizeMarkers(ctx.getState().extras.markers);
/** Only what the user sees of it: another field of a project from someone else could hold hidden instructions (#273). */
const shownMarker = ({ id, time, name, color, comment, duration }: SequenceMarker) => ({ id, time, name, color, comment, duration });
const saveMarkers = (ctx: StudioToolContext, markers: SequenceMarker[]) => ctx.actions.setExtra('markers', markers);
const sequenceEnd = (ctx: StudioToolContext) => ctx.getState().timelineClips.reduce((max, clip) => Math.max(max, clip.end), 0);
const LONGEST = 24 * 3600;
const inDay = (seconds: number) => {
    if (!(seconds <= LONGEST)) throw new Error('Times go up to 24 hours.');
    return Math.max(0, seconds);
};
/** The later clips make room for a new one: none may end after the limit. */
const saveClips = (ctx: StudioToolContext, clips: TimelineClip[]) => {
    const before = new Set(ctx.getState().timelineClips);
    for (const clip of clips) if (!before.has(clip)) inDay(clip.end);
    ctx.actions.setTimelineClips(clips);
};
/** A damaged project may hold a text where a number goes: agents do not read it. */
const numberOr = <T,>(value: unknown, other: T) => (typeof value === 'number' && Number.isFinite(value) ? value : other);
const makeId = () => `clip-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

/** Seconds from a number, a plain number string ("16", "5.5" = seconds) or a timecode ("00:00:05:12", "+12" frames …). */
const timeArg = (args: Record<string, unknown>, key: string, ctx: StudioToolContext, fallback?: number): number => {
    const value = args[key];
    if (typeof value === 'number' && Number.isFinite(value)) return inDay(value);
    if (typeof value === 'string' && value.trim()) {
        // Agents send "16" or "5.5" meaning seconds. The timecode field would read bare digits as
        // typed frames ("16" = 16 frames, "5.5" = 5 s 5 frames), so plain numbers are seconds here.
        const plain = /^\s*(\d+(?:[.,]\d+)?)\s*$/.exec(value);
        if (plain) return inDay(Math.round(Number(plain[1].replace(',', '.')) * TIMELINE_FPS) / TIMELINE_FPS);
        const parsed = parseTimecodeInput(value, TIMELINE_FPS, ctx.getState().playheadPosition);
        if (parsed === null) throw new Error(`Cannot read time "${value}" (use seconds or hh:mm:ss:ff).`);
        return inDay(parsed);
    }
    if (fallback !== undefined) return fallback;
    throw new Error(`Parameter "${key}" is required (seconds or timecode).`);
};

const colorArg = (args: Record<string, unknown>): MarkerColorId | undefined => {
    if (args.color === undefined) return undefined;
    if (!COLOR_IDS.includes(args.color as MarkerColorId)) throw new Error(`Unknown colour ${String(args.color)} (use ${COLOR_IDS.join(', ')}).`);
    return args.color as MarkerColorId;
};

/** The track, if it can be changed. */
const openTrack = (ctx: StudioToolContext, trackId: string): TimelineTrack => {
    const { timelineTracks } = ctx.getState();
    const track = timelineTracks.find((entry) => entry.id === trackId || trackLabel(timelineTracks, entry.id) === trackId.toUpperCase());
    if (!track) throw new Error(`Track ${trackId} not found (see timeline_list_clips).`);
    if (track.isLocked) throw new Error(`Track ${trackLabel(timelineTracks, track.id)} is locked.`);
    return track;
};
/** The clip named, or the selected one, if its track can be changed. */
const openClip = (ctx: StudioToolContext, clipId: unknown): TimelineClip => {
    const state = ctx.getState();
    const id = typeof clipId === 'string' && clipId ? clipId : state.selectedClipId;
    const clip = state.timelineClips.find((entry) => entry.id === id);
    if (!clip) throw new Error(id ? `Clip ${id} not found (see timeline_list_clips).` : 'Pass clipId: no clip is selected.');
    openTrack(ctx, clip.trackId);
    return clip;
};
const placeOf = (clips: TimelineClip[], id: string) => {
    const { trackId, start, end, sourceIn, sourceOut } = clips.find((clip) => clip.id === id)!;
    return { clipId: id, trackId, start, end, sourceIn, sourceOut };
};
const CLIP_ID = { type: 'string', description: 'Default: the selected clip.' } as const;
const TIME = { type: 'string', description: 'Seconds ("5.5") or timecode "00:00:05:12".' } as const;

export const TIMELINE_TOOL_MODULE: StudioToolModule = {
    id: 'timeline',
    label: 'Timeline (Edit)',
    tools: [
        /* ── Markers ── */
        {
            name: 'timeline_marker_list',
            description: `List sequence markers (id, time in seconds, name, color, comment, duration). Colors: ${COLOR_IDS.join(', ')}.`,
            parameters: { type: 'object', properties: {} },
            // Only what the app shows: a field of another version could hold hidden instructions (#95).
            handler: (_args, ctx) => ({ fps: TIMELINE_FPS, markers: markersOf(ctx).map(shownMarker) }),
        },
        {
            name: 'timeline_marker_add',
            description: 'Add a sequence marker (like pressing M). time = seconds or timecode, defaults to the playhead. A marker on the same frame is reused.',
            writes: true,
            parameters: {
                type: 'object',
                properties: {
                    time: { type: 'string', description: 'Seconds (e.g. "5.5") or timecode "00:00:05:12"; default: playhead.' },
                    name: { type: 'string' },
                    color: { type: 'string', enum: COLOR_IDS },
                    comment: { type: 'string' },
                    duration: { type: 'number', description: 'Range length in seconds (0 = point marker).' },
                },
            },
            handler: (args, ctx) => {
                const time = timeArg(args, 'time', ctx, ctx.getState().playheadPosition);
                const result = addMarker(markersOf(ctx), time, {
                    fps: TIMELINE_FPS,
                    name: typeof args.name === 'string' ? args.name : undefined,
                    color: colorArg(args),
                    comment: typeof args.comment === 'string' ? args.comment : undefined,
                });
                let markers = result.markers;
                if (args.duration !== undefined) markers = updateMarker(markers, result.marker.id, { duration: numArg(args, 'duration') }, TIMELINE_FPS);
                saveMarkers(ctx, markers);
                return { created: result.created, marker: shownMarker(markers.find((marker) => marker.id === result.marker.id) ?? result.marker) };
            },
        },
        {
            name: 'timeline_marker_update',
            description: 'Change name, color, comment, time or duration of a marker.',
            writes: true,
            parameters: {
                type: 'object',
                properties: {
                    markerId: { type: 'string' },
                    name: { type: 'string' },
                    color: { type: 'string', enum: COLOR_IDS },
                    comment: { type: 'string' },
                    time: { type: 'string', description: 'Seconds or timecode.' },
                    duration: { type: 'number' },
                },
                required: ['markerId'],
            },
            handler: (args, ctx) => {
                const markerId = str(args, 'markerId');
                const markers = markersOf(ctx);
                if (!markers.some((marker) => marker.id === markerId)) throw new Error(`Marker ${markerId} not found.`);
                const next = updateMarker(markers, markerId, {
                    name: typeof args.name === 'string' ? args.name : undefined,
                    comment: typeof args.comment === 'string' ? args.comment : undefined,
                    color: colorArg(args),
                    time: args.time !== undefined ? timeArg(args, 'time', ctx) : undefined,
                    duration: args.duration !== undefined ? numArg(args, 'duration') : undefined,
                }, TIMELINE_FPS);
                saveMarkers(ctx, next);
                return { marker: shownMarker(next.find((marker) => marker.id === markerId)!) };
            },
        },
        {
            name: 'timeline_marker_remove',
            description: 'Delete a sequence marker.',
            writes: true,
            parameters: { type: 'object', properties: { markerId: { type: 'string' } }, required: ['markerId'] },
            handler: (args, ctx) => {
                const markerId = str(args, 'markerId');
                const markers = markersOf(ctx);
                const next = removeMarker(markers, markerId);
                if (next === markers) throw new Error(`Marker ${markerId} not found.`);
                saveMarkers(ctx, next);
                return { removed: markerId, count: next.length };
            },
        },
        {
            name: 'timeline_marker_goto',
            description: 'Move the playhead to the next / previous marker or to a marker id.',
            parameters: { type: 'object', properties: { direction: { type: 'string', enum: ['next', 'previous'] }, markerId: { type: 'string' } } },
            handler: (args, ctx) => {
                const markers = markersOf(ctx);
                const time = ctx.getState().playheadPosition;
                const target = typeof args.markerId === 'string'
                    ? markers.find((marker) => marker.id === args.markerId) ?? null
                    : args.direction === 'previous' ? previousMarker(markers, time, TIMELINE_FPS) : nextMarker(markers, time, TIMELINE_FPS);
                if (!target) return { moved: false, playhead: time };
                ctx.actions.setPlayhead(target.time);
                return { moved: true, playhead: target.time, marker: shownMarker(target) };
            },
        },

        /* ── Reading and moving about ── */
        {
            name: 'timeline_list_clips',
            description: 'List the tracks and the clips on the timeline (id, media name and type, track, start/end/duration in seconds, source in/out, speed, volume, selected, enabled). removedLook marks clips of older projects with effects, colour, text, keyframes or transitions: they stay in the project, but only the plain picture is shown and exported. Disabled clips (enabled: false) keep their place but are not played or exported. Optional: trackId, or a time in seconds to get only the clips under it.',
            parameters: {
                type: 'object',
                properties: {
                    trackId: { type: 'string', description: 'Only this track.' },
                    time: { type: 'number', description: 'Only clips under this time, in seconds.' },
                },
            },
            handler: (args, ctx) => {
                const state = ctx.getState();
                const at = args.time !== undefined && args.time !== '' ? timeArg(args, 'time', ctx) : null;
                const trackId = typeof args.trackId === 'string' && args.trackId ? args.trackId : null;
                const mediaById = new Map(state.mediaItems.map((item) => [item.id, item]));
                const order = new Map(state.timelineTracks.map((track, index) => [track.id, index]));
                const clips = state.timelineClips
                    .filter((clip) => (!trackId || clip.trackId === trackId) && (at === null || (clip.start <= at && at < clip.end)))
                    .sort((a, b) => (order.get(a.trackId) ?? 99) - (order.get(b.trackId) ?? 99) || a.start - b.start)
                    .map((clip) => {
                        const media = mediaById.get(clip.mediaId);
                        return {
                            id: clip.id,
                            name: media?.name ?? clip.mediaId,
                            mediaType: isRemovedTitle(clip, media) ? 'title' : media?.type ?? null,
                            trackId: clip.trackId,
                            start: numberOr(clip.start, null),
                            end: numberOr(clip.end, null),
                            duration: numberOr(Number(clip.end) - Number(clip.start), null),
                            sourceIn: numberOr(clip.sourceIn, 0),
                            sourceOut: numberOr(clip.sourceOut, null),
                            speed: numberOr(clip.speed, 1),
                            volume: numberOr(clip.volume, 1),
                            selected: clip.id === state.selectedClipId,
                            enabled: clip.disabled !== true,
                            ...(hasRemovedLook(clip) || hasRemovedRamp(clip) ? { removedLook: true } : {}),
                        };
                    });
                return {
                    playhead: state.playheadPosition,
                    selectedClipId: state.selectedClipId,
                    tracks: state.timelineTracks.map((track) => ({ id: track.id, label: trackLabel(state.timelineTracks, track.id), type: track.type === 'audio' ? 'audio' : 'video', locked: Boolean(track.isLocked), muted: Boolean(track.isMuted), solo: track.isSolo === true, volume: volumeOfTrack(track) })),
                    clips,
                };
            },
        },
        {
            name: 'timeline_select_clip',
            description: 'Select a timeline clip (like clicking it): by clipId, or by time (seconds) for the topmost video clip under that time (optional trackId). moveTo = "start" also moves the playhead to the clip start.',
            parameters: {
                type: 'object',
                properties: {
                    clipId: { type: 'string' },
                    time: { type: 'number', description: 'Pick the clip under this time (seconds) instead of an id.' },
                    trackId: { type: 'string' },
                    moveTo: { type: 'string', enum: ['none', 'start'] },
                },
            },
            handler: (args, ctx) => {
                const state = ctx.getState();
                let clip = typeof args.clipId === 'string' && args.clipId ? state.timelineClips.find((entry) => entry.id === args.clipId) : undefined;
                if (!clip && args.time !== undefined && args.time !== '') {
                    const at = timeArg(args, 'time', ctx);
                    const trackId = typeof args.trackId === 'string' && args.trackId ? args.trackId : null;
                    // Topmost first: video tracks are listed bottom-up (V1 first), so prefer the highest index.
                    const order = new Map(state.timelineTracks.map((track, index) => [track.id, index]));
                    const videoTracks = new Set(state.timelineTracks.filter((track) => track.type === 'video').map((track) => track.id));
                    clip = state.timelineClips
                        .filter((entry) => entry.start <= at && at < entry.end && (trackId ? entry.trackId === trackId : videoTracks.has(entry.trackId)))
                        .sort((a, b) => (order.get(b.trackId) ?? 0) - (order.get(a.trackId) ?? 0))[0];
                }
                if (!clip) throw new Error(args.clipId ? `Clip ${String(args.clipId)} not found.` : 'Pass clipId, or a time with a clip under it (see timeline_list_clips).');
                ctx.actions.selectClip(clip.id);
                if (args.moveTo === 'start') ctx.actions.setPlayhead(clip.start);
                return { selectedClipId: clip.id, trackId: clip.trackId, start: clip.start, end: clip.end };
            },
        },
        {
            name: 'timeline_set_playhead',
            description: 'Set the playhead: seconds (16 or "16", "2.5"), timecode "00:00:05:12", relative "+12" / "-12" frames or "-1:00", or "2.5s".',
            parameters: { type: 'object', properties: { time: { type: 'string' } }, required: ['time'] },
            handler: (args, ctx) => {
                const time = Math.min(Math.max(0, sequenceEnd(ctx)), timeArg(args, 'time', ctx));
                ctx.actions.setPlayhead(time);
                return { playhead: time };
            },
        },
        {
            name: 'timeline_goto_edit_point',
            description: 'Jump to the previous / next cut (Up / Down arrow). Optional trackIds limit the cuts considered.',
            parameters: { type: 'object', properties: { direction: { type: 'string', enum: ['next', 'previous'] }, trackIds: { type: 'array', items: { type: 'string' } } }, required: ['direction'] },
            handler: (args, ctx) => {
                const state = ctx.getState();
                const ids = Array.isArray(args.trackIds) ? (args.trackIds as unknown[]).filter((id): id is string => typeof id === 'string') : undefined;
                const cuts = editPoints(ids?.length ? state.timelineClips.filter((clip) => ids.includes(clip.trackId)) : state.timelineClips);
                const target = args.direction === 'previous' ? cuts.filter((cut) => cut < state.playheadPosition - 0.001).at(-1) : cuts.find((cut) => cut > state.playheadPosition + 0.001);
                if (target === undefined) return { moved: false, playhead: state.playheadPosition };
                ctx.actions.setPlayhead(target);
                return { moved: true, playhead: target };
            },
        },

        /* ── Edits ── */
        {
            name: 'timeline_add_clip',
            description: 'Add a media item of the project to the timeline (ids: media_list_project). start defaults to the end of its track; clips that are in the way move on. sourceIn / sourceOut choose a part of the file.',
            writes: true,
            parameters: {
                type: 'object',
                properties: {
                    mediaId: { type: 'string' }, trackId: { type: 'string', description: 'Track id or label (V1, A2). Default: the first open track of its kind.' },
                    start: TIME, sourceIn: { type: 'number', minimum: 0 }, sourceOut: { type: 'number', minimum: 0 },
                },
                required: ['mediaId'],
            },
            handler: (args, ctx) => {
                const { mediaItems, timelineTracks, timelineClips } = ctx.getState();
                const mediaId = str(args, 'mediaId');
                const item = mediaItems.find((entry) => entry.id === mediaId);
                if (!item) throw new Error(`No project media with id "${mediaId}".`);
                const kind = kindOfTrack(item);
                const track = typeof args.trackId === 'string' && args.trackId ? openTrack(ctx, args.trackId) : trackFor(timelineTracks, kind);
                if (!track) throw new Error(`There is no unlocked ${kind} track.`);
                if (track.type !== kind) throw new Error(`"${item.name}" goes on ${kind === 'audio' ? 'an audio' : 'a video'} track.`);
                const id = makeId();
                const clips = addClip(timelineClips, item, track.id, id, {
                    start: args.start !== undefined ? timeArg(args, 'start', ctx) : undefined,
                    sourceIn: args.sourceIn !== undefined ? inDay(numArg(args, 'sourceIn')) : undefined,
                    sourceOut: args.sourceOut !== undefined ? inDay(numArg(args, 'sourceOut')) : undefined,
                });
                saveClips(ctx, clips);
                return placeOf(clips, id);
            },
        },
        {
            name: 'timeline_move_clip',
            description: 'Move a clip to another time and, optionally, another track of its kind. Clips that are in the way move on.',
            writes: true,
            parameters: { type: 'object', properties: { clipId: CLIP_ID, start: TIME, trackId: { type: 'string' } }, required: ['start'] },
            handler: (args, ctx) => {
                const clip = openClip(ctx, args.clipId);
                const { timelineTracks, timelineClips } = ctx.getState();
                const track = typeof args.trackId === 'string' && args.trackId ? openTrack(ctx, args.trackId) : timelineTracks.find((entry) => entry.id === clip.trackId)!;
                if (track.type !== timelineTracks.find((entry) => entry.id === clip.trackId)?.type) throw new Error('A clip only moves to a track of the same kind.');
                const clips = moveClip(timelineClips, clip.id, timeArg(args, 'start', ctx), track.id);
                saveClips(ctx, clips);
                return placeOf(clips, clip.id);
            },
        },
        {
            name: 'timeline_trim_clip',
            description: 'Move the start (in) or the end (out) of a clip to a time of the timeline, as far as its file and its neighbour allow. Returns where it ended up.',
            writes: true,
            parameters: { type: 'object', properties: { clipId: CLIP_ID, edge: { type: 'string', enum: ['start', 'end'] }, time: TIME }, required: ['edge', 'time'] },
            handler: (args, ctx) => {
                const clip = openClip(ctx, args.clipId);
                if (args.edge !== 'start' && args.edge !== 'end') throw new Error('edge must be start or end.');
                const { timelineClips, mediaItems } = ctx.getState();
                const clips = trimClip(timelineClips, clip.id, args.edge, timeArg(args, 'time', ctx), itemsById(mediaItems));
                saveClips(ctx, clips);
                return placeOf(clips, clip.id);
            },
        },
        {
            name: 'timeline_split_clip',
            description: 'Cut a clip in two at a time (default: the playhead).',
            writes: true,
            parameters: { type: 'object', properties: { clipId: CLIP_ID, time: TIME } },
            handler: (args, ctx) => {
                const clip = openClip(ctx, args.clipId);
                const { timelineClips, mediaItems, playheadPosition } = ctx.getState();
                const id = makeId();
                const clips = splitClip(timelineClips, clip.id, timeArg(args, 'time', ctx, playheadPosition), id, itemsById(mediaItems));
                if (!clips) throw new Error('That time is not inside the clip.');
                saveClips(ctx, clips);
                return { first: placeOf(clips, clip.id), second: placeOf(clips, id) };
            },
        },
        {
            name: 'timeline_delete_clip',
            description: 'Remove a clip from the timeline (its media stays in the project). closeGap: what comes after it on its track takes its place.',
            writes: true,
            parameters: { type: 'object', properties: { clipId: CLIP_ID, closeGap: { type: 'boolean' } } },
            handler: (args, ctx) => {
                const clip = openClip(ctx, args.clipId);
                saveClips(ctx, removeClip(ctx.getState().timelineClips, clip.id, args.closeGap === true));
                if (ctx.getState().selectedClipId === clip.id) ctx.actions.selectClip(null);
                return { removed: clip.id, closedGap: args.closeGap === true ? clip.end - clip.start : 0 };
            },
        },
        {
            name: 'timeline_clip_enable',
            description: 'Enable or disable a clip. A disabled clip keeps its place but is not played or exported, so the track below shows through. Omit enabled to toggle.',
            writes: true,
            parameters: { type: 'object', properties: { clipId: CLIP_ID, enabled: { type: 'boolean' } } },
            handler: (args, ctx) => {
                const clip = openClip(ctx, args.clipId);
                const enabled = typeof args.enabled === 'boolean' ? args.enabled : clip.disabled === true;
                ctx.actions.updateClip({ ...clip, disabled: enabled ? undefined : true });
                return { clipId: clip.id, enabled };
            },
        },
        {
            name: 'timeline_set_volume',
            description: 'Set how loud a clip or a whole track is, from 0 (silent) to 1 (as recorded). A clip is heard at its volume times that of its track.',
            writes: true,
            parameters: { type: 'object', properties: { clipId: CLIP_ID, trackId: { type: 'string', description: 'Track id or label: sets the track instead of a clip.' }, volume: { type: 'number', minimum: 0, maximum: 1 } }, required: ['volume'] },
            handler: (args, ctx) => {
                const volume = numArg(args, 'volume');
                if (volume < 0 || volume > 1) throw new Error('volume goes from 0 to 1.');
                if (typeof args.trackId === 'string' && args.trackId) {
                    const track = openTrack(ctx, args.trackId);
                    ctx.actions.setTimelineTracks(ctx.getState().timelineTracks.map((entry) => (entry.id === track.id ? { ...entry, volume } : entry)));
                    return { trackId: track.id, volume };
                }
                const clip = openClip(ctx, args.clipId);
                ctx.actions.updateClip(setClipVolume(clip, volume));
                return { clipId: clip.id, volume };
            },
        },
        {
            name: 'timeline_add_track',
            description: `Add a video or audio track, up to ${MOST_TRACKS} of each kind.`,
            writes: true,
            parameters: { type: 'object', properties: { type: { type: 'string', enum: ['video', 'audio'] } }, required: ['type'] },
            handler: (args, ctx) => {
                if (args.type !== 'video' && args.type !== 'audio') throw new Error('type must be video or audio.');
                const { timelineTracks } = ctx.getState();
                if (!canAddTrack(timelineTracks, args.type)) throw new Error(`There are already ${MOST_TRACKS} ${args.type} tracks.`);
                const track: TimelineTrack = { id: makeId().replace('clip', args.type), type: args.type, isLocked: false, isMuted: false };
                const tracks = [...timelineTracks, track];
                ctx.actions.setTimelineTracks(tracks);
                return { trackId: track.id, label: trackLabel(tracks, track.id) };
            },
        },
    ],
};

registerStudioToolModule(TIMELINE_TOOL_MODULE);
