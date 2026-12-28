import type { MediaItem, TimelineTrack } from '../types';
import type { OpenTimelineIOImportMode } from '../utils/openTimelineIOImport';
import type { ShotTakeForTimeline, ShotTakeUrls } from '../utils/takesToTimeline';
import { applyOpenTimelineIOImportToProject, parseOpenTimelineIOToTimeline } from '../utils/openTimelineIOImport';
import { filesLeftOutside, keepOutsideFiles } from '../services/projectService';
import { fileAddress } from '../utils/fileUrl';
import { normalizeMarkers } from '../utils/markers';
import { addClip, canAddTrack, clipToSplit, duplicateClip, itemsById, kindOfTrack, removeClip, splitClip, trackFor } from '../utils/basicTimeline';
import {
    clipsAtTrackEnd,
    describeTimelineHandoff,
    describeTimelineReplace,
    earlierTakeMediaIds,
    libraryItemsForTakes,
    replaceClipsMedia,
    shotsWithEarlierTakesOnTimeline,
    withLibraryItems,
} from '../utils/takesToTimeline';
import { takesOf } from '../utils/shotTakes';
import {
    changeTracks,
    getProjectSession,
    getTimelineClips,
    getTimelineTracks,
    INITIAL_TRACKS,
    projectStore,
    setMediaItems,
    setMediaItemsInWholeHistory,
    setTimeline,
    setTimelineClips,
    setTimelineTracks,
} from '../project/session.ts';
import { askAboutOutsideFiles } from '../project/lifecycle/questions.ts';
import { app, setActiveTrackId, setActiveWorkspace, setIsPlaying, setPlayheadPosition, setSelectedClipId } from './appState.ts';
import { derived, latest } from '../state/store.ts';

/** Suffix that keeps timeline track ids unique within one millisecond. */
export let timelineTrackSeq = 0;

export let timelineIdSeq = 0;

// --- Media & Timeline Helpers ---
export const MIN_TIMELINE_CLIP_DURATION = 0.05;

export const createTimelineTrack = (type: 'video' | 'audio', existingTracks: TimelineTrack[]): TimelineTrack => {
    const hasTargetedTrack = existingTracks.some(
        (track) => track.type === type && track.isTargeted && !track.isLocked,
    );
    return {
        // Counter suffix: several tracks can be created within one millisecond.
        id: `${type}-${Date.now()}-${(timelineTrackSeq += 1).toString(36)}`,
        type,
        isLocked: false,
        isMuted: false,
        isTargeted: !hasTargetedTrack,
        isSolo: false,
    };
};

export const handleImportTimelineOtio = async (file: File, mode: OpenTimelineIOImportMode = 'replace') => {
    if (file.size > 50 * 1024 * 1024) throw new Error('This file is too large to be a timeline.');
    const session = getProjectSession();
    const imported = parseOpenTimelineIOToTimeline(await file.text());
    if (session !== getProjectSession()) throw new Error('Another project was opened meanwhile: the timeline was not imported.');
    const { mediaItems, timelineClips, timelineTracks } = latestEditStateRef.current;
    if (mode === 'replace' && timelineClips.length > 0) {
        const shouldReplace = window.confirm(`Replace the current timeline with "${imported.projectName}" from ${file.name}? Media already in the bin will be reused by URL.`);
        if (!shouldReplace) {
            return 'OTIO import cancelled.';
        }
    }

    const applied = applyOpenTimelineIOImportToProject({
        mode,
        currentMediaItems: mediaItems,
        currentTimelineTracks: timelineTracks,
        currentTimelineClips: timelineClips,
        imported,
    });

    // A file made elsewhere can name any file of this computer: a save copies none of them until the user says so (#78).
    keepOutsideFiles(applied.mediaItems, mediaItems);
    askAboutOutsideFiles(filesLeftOutside().filter((url) => applied.mediaItems.some((item) => fileAddress(item.url) === url)));
    setMediaItems(applied.mediaItems);

    setTimeline((prev) => ({
        clips: applied.timelineClips,
        tracks: applied.timelineTracks.length > 0 ? applied.timelineTracks : INITIAL_TRACKS,
        markers: normalizeMarkers([...(mode === 'replace' ? [] : prev.markers), ...applied.markers]),
        montage: prev.montage + 1,
    }));
    setSelectedClipId(null);
    setActiveTrackId(applied.activeTrackId || INITIAL_TRACKS[0]?.id || null);
    setPlayheadPosition(0);
    setIsPlaying(false);
    setActiveWorkspace('EDIT');

    const warningText = applied.warnings.length > 0 ? ` ${applied.warnings.length} warning(s).` : '';
    return `${applied.summary}${warningText}`;
};

// --- Edit operations of the basic timeline: each one is an undo step ---
export const getMediaById = derived(() => {
    const { mediaItems } = projectStore.get();
    return itemsById(mediaItems);
});

export const newClipId = () => `clip-${Date.now()}-${(timelineIdSeq += 1).toString(36)}`;

export const isLockedTrack = (trackId?: string) => {
    const timelineTracks = getTimelineTracks();
    return timelineTracks.some((track) => track.id === trackId && track.isLocked);
};

/** Puts a clip of a media item on the timeline: on the track in use, at its end, unless a place is given. */
export const placeOnTimeline = (media: MediaItem, at: { trackId?: string; startTime?: number; sourceIn?: number; sourceOut?: number } = {}): string | null => {
    const { activeTrackId } = app.get();
    // An import is awaited first: the timeline of now, not that of the click.
    const { timelineTracks: tracks } = latestEditStateRef.current;
    const kind = kindOfTrack(media);
    const track = at.trackId ? tracks.find((entry) => entry.id === at.trackId) : trackFor(tracks, kind, activeTrackId);
    const problem = !track ? (at.trackId ? 'The track no longer exists.' : `No unlocked ${kind} track: unlock or add one first.`)
        : track.isLocked ? 'Unlock the track first.'
            : track.type !== kind ? (kind === 'audio' ? 'Sounds go on an audio track.' : 'Videos and images go on a video track.') : null;
    if (!track || problem) {
        alert(problem);
        return null;
    }
    const id = newClipId();
    setTimelineClips((prev) => addClip(prev, media, track.id, id, { start: at.startTime, sourceIn: at.sourceIn, sourceOut: at.sourceOut }));
    setActiveTrackId(track.id);
    setSelectedClipId(id);
    return id;
};

export const splitAtPlayhead = (clipId: string | null | undefined): boolean => {
    const { playheadPosition } = app.get();
    const timelineClips = getTimelineClips();
    const mediaById = getMediaById();
    const clip = timelineClips.find((entry) => entry.id === clipId);
    const next = clip && !isLockedTrack(clip.trackId) ? splitClip(timelineClips, clip.id, playheadPosition, newClipId(), mediaById) : null;
    if (next) setTimelineClips(next);
    return Boolean(next);
};

/** The selected clip, or else the one under the playhead, first on the track in use. */
export const splitHere = () => {
    const { playheadPosition, selectedClipId, activeTrackId } = app.get();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    splitAtPlayhead(clipToSplit(timelineClips, timelineTracks, playheadPosition, selectedClipId, activeTrackId)?.id);
};

export const deleteClip = (clipId: string | null, close = false): boolean => {
    const { selectedClipId } = app.get();
    const timelineClips = getTimelineClips();
    const clip = timelineClips.find((entry) => entry.id === clipId);
    if (!clip || isLockedTrack(clip.trackId)) return false;
    setTimelineClips(removeClip(timelineClips, clip.id, close));
    if (selectedClipId === clip.id) setSelectedClipId(null);
    return true;
};

export const duplicateSelectedClip = () => {
    const { selectedClipId } = app.get();
    const timelineClips = getTimelineClips();
    const clip = timelineClips.find((entry) => entry.id === selectedClipId);
    if (!clip || isLockedTrack(clip.trackId)) return;
    const id = newClipId();
    setTimelineClips(duplicateClip(timelineClips, clip.id, id));
    setSelectedClipId(id);
};

export const toggleSelectedClip = () => {
    const { selectedClipId } = app.get();
    const timelineClips = getTimelineClips();
    const clip = timelineClips.find((entry) => entry.id === selectedClipId);
    if (clip && !isLockedTrack(clip.trackId)) setTimelineClips(timelineClips.map((entry) => (entry.id === clip.id ? { ...entry, disabled: !entry.disabled } : entry)));
};

/** At most three of each kind; null when there are already that many. */
export const addTimelineTrack = (type: 'video' | 'audio'): string | null => {
    const timelineTracks = getTimelineTracks();
    if (!canAddTrack(timelineTracks, type)) return null;
    const track = createTimelineTrack(type, timelineTracks);
    setTimelineTracks([...timelineTracks, track]);
    setActiveTrackId(track.id);
    return track.id;
};

export const removeTimelineTrack = (trackId: string) => {
    const { activeTrackId } = app.get();
    const timelineTracks = getTimelineTracks();
    const timelineClips = getTimelineClips();
    const track = timelineTracks.find((entry) => entry.id === trackId);
    // Only an empty track goes, and never the last of its kind.
    if (!track || timelineClips.some((clip) => clip.trackId === trackId) || timelineTracks.filter((entry) => entry.type === track.type).length < 2) return;
    const next = timelineTracks.filter((entry) => entry.id !== trackId);
    setTimelineTracks(next);
    if (activeTrackId === trackId) setActiveTrackId(next[0].id);
};

export const updateTimelineTrack = (trackId: string, updates: Partial<Omit<TimelineTrack, 'id' | 'type'>>) => changeTracks((track) => (track.id === trackId ? { ...track, ...updates } : track));

// The Edit state as of the last render, for Filming's send that awaits durations first (#29 review).
export const latestEditStateRef = {
    get current() {
        const { mediaItems } = projectStore.now();
        const timelineClips = latest(getTimelineClips);
        const timelineTracks = latest(getTimelineTracks);
        return { mediaItems, timelineClips, timelineTracks };
    },
};

/**
 * Filming → Edit (#29): each take becomes a Library item (one already there is reused) and a clip
 * at the end of the targeted video track, for its real length. Returns the line to show; throws
 * when no video track can take it.
 */
export const handleSendTakesToTimeline = (takes: ShotTakeForTimeline[], opts: { openEdit?: boolean } = {}) => {
    if (!takes.length) throw new Error('No filmed take to send.');
    // Filming awaits the durations first: read the latest Edit state, not the one of the click.
    const latest = latestEditStateRef.current;
    const candidates = latest.timelineTracks.filter((track) => track.type === 'video' && !track.isLocked);
    const track = candidates.find((entry) => entry.isTargeted) || candidates[0];
    if (!track) throw new Error('No unlocked video track in Edit: add or unlock one first.');
    const stamp = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const makeId = (take: ShotTakeForTimeline, index: number) => `filming-take-${take.shot}-${stamp}-${index}`;
    const { items, mediaItems: nextMedia } = libraryItemsForTakes(takes, latest.mediaItems, makeId);
    const clips = clipsAtTrackEnd(latest.timelineClips, track.id, items, (index) => `clip-${stamp}-${index}`);

    // In every Library undo state: undoing in the Library must not leave the new clips without their video (#30 review).
    if (nextMedia !== latest.mediaItems) setMediaItemsInWholeHistory((prev) => withLibraryItems(prev, items));
    setTimelineClips((prev) => [...prev, ...clips]);
    setActiveTrackId(track.id);
    if (opts.openEdit) setActiveWorkspace('EDIT');
    return describeTimelineHandoff(takes.length, takes[0].label, clips[0]?.start ?? 0);
};

/** Every Filming shot's takes, for finding the clips of its earlier takes (#30). */
export const getShotTakeUrls = derived<ShotTakeUrls[]>(() => {
    const { shotPrompts } = projectStore.get();
    return shotPrompts.map((shot) => ({ shot: shot.shot, urls: takesOf(shot), shownUrl: shot.videoUrl || null }));
});

/** Shots whose earlier takes are on the timeline: their card offers "Replace on timeline" (#30). */
export const getTimelineEarlierTakes = derived(() => {
    const { mediaItems } = projectStore.get();
    const shotTakeUrls = getShotTakeUrls();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    return shotsWithEarlierTakesOnTimeline(shotTakeUrls, mediaItems, timelineClips, timelineTracks);
});

/**
 * Replace the clips of a shot's earlier takes with its shown take (#30), only on the user's click:
 * same place and look, trim reset, later clips of the track rippled. Returns the line to show.
 */
export const handleReplaceShotOnTimeline = (take: ShotTakeForTimeline) => {
    const latest = latestEditStateRef.current;
    const shots = getShotTakeUrls();
    const target = shots.find((entry) => entry.shot === take.shot);
    // The shown take changed while its length was read: nothing is replaced.
    if (!target || target.shownUrl !== take.url) throw new Error(`Shot ${take.label} changed meanwhile. Nothing was replaced.`);
    const earlier = earlierTakeMediaIds(target, shots, latest.mediaItems);
    if (!earlier.size) throw new Error(`No earlier take of shot ${take.label} is on the timeline.`);
    const stamp = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const { items, mediaItems: nextMedia } = libraryItemsForTakes([take], latest.mediaItems, () => `filming-take-${take.shot}-${stamp}-0`);
    const locked = new Set(latest.timelineTracks.filter((track) => track.isLocked).map((track) => track.id));
    const result = replaceClipsMedia(latest.timelineClips, earlier, items[0], locked);
    if (!result.replaced.length) return describeTimelineReplace(take.label, [], result.lockedSkipped);

    // In every Library undo state: undoing in the Library must not leave the replaced clip without its video.
    if (nextMedia !== latest.mediaItems) setMediaItemsInWholeHistory((prev) => withLibraryItems(prev, items));
    setTimelineClips(result.clips);
    return describeTimelineReplace(take.label, result.replaced.map((entry) => entry.start), result.lockedSkipped);
};

export const togglePlayback = () => {
    const { isPlaying, playheadPosition } = app.get();
    const timelineClips = getTimelineClips();
    const totalDuration = timelineClips.length > 0 ? Math.max(...timelineClips.map(c => c.end), 0) : 0;
    if (!isPlaying && totalDuration > 0 && playheadPosition >= totalDuration) {
        setPlayheadPosition(0);
    }
    setIsPlaying(prev => !prev);
};
