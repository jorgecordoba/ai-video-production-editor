/**
 * Edit (#108): a basic editor to put the film together before it goes to DaVinci Resolve. Up to three video and three
 * audio tracks, cuts, in and out points, volumes, markers. No effects, titles, colour or keyframes.
 */
import { getPageBarLabel, type UIMode } from '../config/uiModes.ts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem, TimelineClip, TimelineTrack, WaveformCache } from '../types';
import { AddIcon, DownloadIcon, ExportIcon, FitViewIcon, MagnetIcon, MarkInIcon, PauseIcon, PlayIcon, ScissorsIcon, SkipBackIcon, SkipForwardIcon, StepBackIcon, StepForwardIcon, TrashIcon, UploadIcon, ZoomInIcon, ZoomOutIcon, CameraIcon } from '../components/icons';
import MediaImage from '../components/MediaImage';
import { isWindowOpen } from '../components/useDialogKeys';
import PreviewPlayer from '../components/PreviewPlayer';
import TimecodeField from '../components/TimecodeField';
import Timeline, { MEDIA_DRAG_TYPE } from '../components/Timeline';
import { beginTimelineGesture } from '../hooks/timelineGesture';
import { useFilmState } from '../hooks/useFilmState';
import { activeTracks, basicClip, isRemovedTitle, removedFromClips, removedNotice, sourceTimeAt } from '../playback/basicClip';
import { saveVideoFrameAsMedia } from '../services/videoFrameStill';
import { MOST_TRACKS, canAddTrack, clipAt, clipToSplit, editPoints, endOfTimeline, setClipVolume, trackLabel, trimClip, trimToSource } from '../utils/basicTimeline';
import { addMarker, MARKER_COLORS, nextMarker, previousMarker, removeMarker, updateMarker, type MarkerColorId, type SequenceMarker } from '../utils/markers';
import { DEFAULT_TIMELINE_FPS, formatTimecode } from '../utils/timecode';
import { frameErrorNotice, projectChangedFrameNotice, savedFrameNotice } from '../utils/videoFrameStill';
import './edit.css';

type EditWorkspaceProps = {
  mediaItems: MediaItem[];
  mediaById: ReadonlyMap<string, MediaItem>;
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  waveforms: WaveformCache;
  markers: SequenceMarker[];
  selectedClipId: string | null;
  activeTrackId: string | null;
  playhead: number;
  isPlaying: boolean;
  isSnapping: boolean;
  projectPath: string | null;
  onClipsChange: (clips: TimelineClip[]) => void;
  onSelectClip: (id: string | null) => void;
  onSelectTrack: (id: string) => void;
  onAddTrack: (type: 'video' | 'audio') => void;
  onUpdateTrack: (id: string, updates: Partial<Omit<TimelineTrack, 'id' | 'type'>>) => void;
  onRemoveTrack: (id: string) => void;
  onMarkersChange: (markers: SequenceMarker[]) => void;
  onSeek: (time: number) => void;
  onTogglePlayback: () => void;
  onToggleSnapping: () => void;
  /** At the end of the track in use, unless a place is given. */
  onPlaceMedia: (item: MediaItem, at?: { trackId: string; startTime: number }) => void;
  onSplit: () => void;
  onDelete: (close: boolean) => void;
  onDuplicate: () => void;
  onToggleClip: () => void;
  onAddGeneratedMedia: (item: MediaItem) => void;
  onImportFiles: (files: File[]) => void | Promise<void>;
  onImportOtio: (file: File) => Promise<string>;
  onOpenLibrary: () => void;
  onOpenExport: () => void;
  uiMode: UIMode;
};

const MEDIA_KINDS = [{ id: 'all', label: 'All' }, { id: 'video', label: 'Video' }, { id: 'image', label: 'Images' }, { id: 'audio', label: 'Audio' }] as const;
type MediaKind = (typeof MEDIA_KINDS)[number]['id'];
/** More are found by searching. */
const MOST_MEDIA_SHOWN = 200;
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && Boolean(target.closest('input:not([type="range"]), textarea, select, [contenteditable="true"]'));

const MediaList: React.FC<Pick<EditWorkspaceProps, 'mediaItems' | 'timelineClips' | 'onPlaceMedia' | 'onImportFiles' | 'onOpenLibrary' | 'uiMode'>> = ({ mediaItems, timelineClips, onPlaceMedia, onImportFiles, onOpenLibrary, uiMode }) => {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<MediaKind>('all');
  const fileRef = useRef<HTMLInputElement>(null);
  const used = useMemo(() => new Set(timelineClips.map((clip) => clip.mediaId)), [timelineClips]);
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    // What left a shot is only in the Library, under Archived; the empty pictures of old titles are nowhere.
    return mediaItems.filter((item) => (kind === 'all' || item.type === kind) && (!item.archived || item.archived.alreadyInLibrary || used.has(item.id)) && !/^text-overlay-/.test(item.id)
      && words.every((word) => (item.name || '').toLowerCase().includes(word))).reverse();
  }, [mediaItems, query, kind, used]);
  return (
    <aside className="nle-media" aria-label="Media of the project">
      <div className="nle-media__bar">
        <input type="search" className="app-input app-input--compact" placeholder="Search media" aria-label="Search media" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="button" className="toolbar-button toolbar-button--icon" title="Import files into the project" aria-label="Import files" data-automation-id="edit.media.import" onClick={() => fileRef.current?.click()}><UploadIcon className="w-4 h-4" /></button>
        <input ref={fileRef} type="file" multiple accept="video/*,audio/*,image/*,.mov,.mkv,.mxf" className="hidden" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) void onImportFiles(files); }} />
      </div>
      <div className="nle-media__kinds" role="radiogroup" aria-label="Kind of media">
        {MEDIA_KINDS.map((entry) => <button key={entry.id} type="button" role="radio" aria-checked={kind === entry.id} onClick={() => setKind(entry.id)}>{entry.label}</button>)}
      </div>
      <ul className="nle-media__list">
        {found.slice(0, MOST_MEDIA_SHOWN).map((item) => (
          <li
            key={item.id}
            className="nle-media__item"
            draggable
            onDragStart={(event) => { event.dataTransfer.setData(MEDIA_DRAG_TYPE, item.id); event.dataTransfer.effectAllowed = 'copy'; }}
            onDoubleClick={() => onPlaceMedia(item)}
            title={`${item.name}\nDrag it to a track, or double-click to add it at the end`}
            data-automation-id={`edit.media.${item.id}`}
          >
            <span className="nle-media__thumb">
              {item.type === 'image' ? <MediaImage item={item} alt="" loading="lazy" draggable={false} /> : item.type === 'video' ? <video src={item.url} preload="none" muted onMouseEnter={(event) => { if (!event.currentTarget.readyState) event.currentTarget.load(); }} /> : <span>♪</span>}
            </span>
            <span className="nle-media__text">
              <span className="nle-media__name">{item.name}</span>
              <span className="nle-media__meta">{item.type}{item.type !== 'image' && item.duration ? ` · ${item.duration.toFixed(1)} s` : ''}{used.has(item.id) ? ' · in use' : ''}</span>
            </span>
            <button type="button" className="toolbar-button toolbar-button--icon" title="Add at the end of the track" aria-label={`Add ${item.name} to the timeline`} onClick={() => onPlaceMedia(item)}><AddIcon className="w-4 h-4" /></button>
          </li>
        ))}
      </ul>
      {!found.length && <p className="nle-hint">{mediaItems.length ? 'Nothing matches.' : 'No media yet. Import files, or film a shot in Project › Filming.'}</p>}
      {found.length > MOST_MEDIA_SHOWN && <p className="nle-hint">Showing {MOST_MEDIA_SHOWN} of {found.length}: search to find the others.</p>}
      <button type="button" className="toolbar-button toolbar-button--text" onClick={onOpenLibrary}>{uiMode === 'beginner' ? `Open ${getPageBarLabel('ASSET_LIBRARY', uiMode)}` : 'Open the Library'}</button>
    </aside>
  );
};

const EditWorkspace: React.FC<EditWorkspaceProps> = (props) => {
  const { mediaItems, mediaById, timelineClips: clips, timelineTracks: tracks, markers, selectedClipId, playhead, isPlaying, projectPath, onSeek, onClipsChange, onMarkersChange, onAddGeneratedMedia } = props;
  const { settings: film } = useFilmState();
  const [zoom, setZoom] = useState<number | null>(null);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSavingFrame, setIsSavingFrame] = useState(false);
  const otioRef = useRef<HTMLInputElement>(null);
  const end = endOfTimeline(clips);
  const clip = clips.find((entry) => entry.id === selectedClipId) ?? null;
  const item = clip ? mediaById.get(clip.mediaId) : undefined;
  const track = clip ? tracks.find((entry) => entry.id === clip.trackId) : undefined;
  const isLocked = Boolean(track?.isLocked);
  const marker = markers.find((entry) => entry.id === selectedMarkerId) ?? null;
  const oldLooks = useMemo(() => removedNotice(removedFromClips(clips, mediaItems)), [clips, mediaItems]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** The video on top at the playhead: the one "Save frame" takes. */
  const shown = useMemo(() => {
    const isOn = activeTracks(tracks);
    for (const entry of tracks.filter(({ type }) => type === 'video').reverse()) {
      const found = clipAt(clips.filter(({ disabled }) => !disabled), entry.id, playhead + 0.0002);
      const media = found && mediaById.get(found.mediaId);
      const piece = found && media?.type === 'video' && isOn(entry.id, 'video') ? basicClip(found, media) : null;
      if (piece && media) return { media, time: sourceTimeAt(piece, playhead) };
    }
    return null;
  }, [clips, tracks, mediaById, playhead]);

  // Read after the capture: a project opened meanwhile must not receive the frame.
  const target = useRef({ add: onAddGeneratedMedia, projectPath });
  target.current = { add: onAddGeneratedMedia, projectPath };
  const saveFrame = async () => {
    if (!shown || isSavingFrame) return;
    const before = target.current;
    const { media, time } = shown;
    setIsSavingFrame(true);
    try {
      const saved = await saveVideoFrameAsMedia({ source: { id: media.id, name: media.name, url: media.url, originalUrl: media.sourceUrl, duration: media.duration }, time, projectPath: before.projectPath });
      if (target.current.add !== before.add || target.current.projectPath !== before.projectPath) {
        setNotice(projectChangedFrameNotice(saved.savedToDisk, before.projectPath));
        return;
      }
      before.add(saved.item);
      setNotice(savedFrameNotice({ name: saved.item.name, ...saved }));
    } catch (error) {
      setNotice(frameErrorNotice(error));
    } finally {
      setIsSavingFrame(false);
    }
  };

  const mark = () => {
    const added = addMarker(markers, playhead, { fps: DEFAULT_TIMELINE_FPS });
    if (added.created) onMarkersChange(added.markers);
    setSelectedMarkerId(added.marker.id);
    props.onSelectClip(null);
  };
  const goToMarker = (found: SequenceMarker | null) => { if (found) { setSelectedMarkerId(found.id); onSeek(found.time); } };

  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || isWindowOpen()) return;
    const key = event.key.toLowerCase();
    const run = key === 'm' ? (event.shiftKey ? () => goToMarker(nextMarker(markers, playhead)) : mark)
      : key === 'n' ? props.onToggleSnapping
        : key === 'f' ? () => { void saveFrame(); }
          : key === '+' || key === '=' ? () => zoomBy(1.5)
            : key === '-' ? () => zoomBy(1 / 1.5)
              : null;
    if (!run) return;
    event.preventDefault();
    if (!event.repeat || key !== 'f') run();
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const zoomBy = (factor: number) => setZoom((current) => Math.min(400, Math.max(0.5, (current ?? 800 / Math.max(10, end)) * factor)));
  const change = (next: TimelineClip) => onClipsChange(clips.map((entry) => (entry.id === next.id ? next : entry)));
  const goToCut = (forward: boolean) => {
    const points = editPoints(clips);
    const next = forward ? points.find((point) => point > playhead + 0.001) : points.filter((point) => point < playhead - 0.001).pop();
    if (next !== undefined) onSeek(next);
  };
  const frame = 1 / DEFAULT_TIMELINE_FPS;
  const canSplit = Boolean(clipToSplit(clips, tracks, playhead, selectedClipId, props.activeTrackId));
  const monitor = { width: Math.round((film.width / film.height) * 720), height: 720 };

  return (
    <div className="nle" data-automation-id="edit.page">
      {(oldLooks || notice) && (
        <div className="nle-notice" role="status" data-testid={notice ? 'edit-notice' : 'removed-notice'}>
          {notice ?? `From an older version: ${oldLooks}. They stay in the project file.`}
        </div>
      )}
      <div className="nle__top">
        <MediaList mediaItems={mediaItems} timelineClips={clips} onPlaceMedia={props.onPlaceMedia} onImportFiles={props.onImportFiles} onOpenLibrary={props.onOpenLibrary} uiMode={props.uiMode} />

        <section className="nle-monitor" aria-label="Monitor">
          <div className="nle-monitor__stage">
            <PreviewPlayer timelineClips={clips} timelineTracks={tracks} mediaItems={mediaItems} playheadPosition={playhead} isPlaying={isPlaying} canvasWidth={monitor.width} canvasHeight={monitor.height} />
            {!clips.length && <p className="nle-monitor__empty">Drag media to a track, or send takes here from Filming.</p>}
          </div>
          <div className="nle-monitor__bar">
            <TimecodeField value={playhead} max={end} onCommit={onSeek} automationId="edit.playhead.time" />
            <div className="nle-monitor__keys">
              <button type="button" className="toolbar-button toolbar-button--icon" title="Previous cut (↑)" aria-label="Previous cut" onClick={() => goToCut(false)}><SkipBackIcon className="w-4 h-4" /></button>
              <button type="button" className="toolbar-button toolbar-button--icon" title="One frame back (←)" aria-label="One frame back" onClick={() => onSeek(Math.max(0, playhead - frame))}><StepBackIcon className="w-4 h-4" /></button>
              <button type="button" className="toolbar-button toolbar-button--icon" title="Play or pause (Space)" aria-label={isPlaying ? 'Pause' : 'Play'} data-automation-id="edit.play" disabled={!clips.length} onClick={props.onTogglePlayback}>{isPlaying ? <PauseIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4" />}</button>
              <button type="button" className="toolbar-button toolbar-button--icon" title="One frame on (→)" aria-label="One frame on" onClick={() => onSeek(Math.min(end, playhead + frame))}><StepForwardIcon className="w-4 h-4" /></button>
              <button type="button" className="toolbar-button toolbar-button--icon" title="Next cut (↓)" aria-label="Next cut" onClick={() => goToCut(true)}><SkipForwardIcon className="w-4 h-4" /></button>
            </div>
            <button type="button" className="toolbar-button" title="Save this picture of the video as an image of the project (F)" data-automation-id="edit.saveFrame" disabled={!shown || isSavingFrame} onClick={() => { void saveFrame(); }}><CameraIcon className="w-4 h-4" /> {isSavingFrame ? 'Saving…' : 'Save frame'}</button>
          </div>
        </section>

        <aside className="nle-panel" aria-label="Selection">
          {clip ? (
            <div data-automation-id="edit.clip.panel">
              <h3>{isRemovedTitle(clip, item) ? 'Title from an older version' : item?.name ?? 'Missing file'}</h3>
              <dl>
                <dt>Track</dt><dd>{trackLabel(tracks, clip.trackId)}{isLocked ? ' · locked' : ''}</dd>
                <dt>Starts at</dt><dd>{formatTimecode(clip.start)}</dd>
                <dt>Length</dt><dd>{formatTimecode(clip.end - clip.start)}</dd>
                {item?.type !== 'image' && item && (
                  <>
                    <dt title="Where it starts in its file">In</dt>
                    <dd><TimecodeField value={clip.sourceIn ?? 0} disabled={isLocked} automationId="edit.clip.in" onCommit={(time) => onClipsChange(trimClip(clips, clip.id, 'start', clip.start + (time - (clip.sourceIn ?? 0)) / (clip.speed || 1), mediaById))} /></dd>
                    <dt title="Where it ends in its file">Out</dt>
                    <dd><TimecodeField value={clip.sourceOut ?? 0} disabled={isLocked} automationId="edit.clip.out" onCommit={(time) => onClipsChange(trimToSource(clips, clip.id, time, mediaById))} /></dd>
                  </>
                )}
                {(clip.speed || 1) !== 1 && <><dt>Speed</dt><dd>{Number(clip.speed.toFixed(2))}×</dd></>}
              </dl>
              {item?.type !== 'image' && item && (
                <label className="nle-panel__volume">
                  Volume
                  <input type="range" min={0} max={100} disabled={isLocked} value={Math.round((basicClip({ ...clip, disabled: false }, item)?.volume ?? 1) * 100)} data-automation-id="edit.clip.volume" onMouseDown={beginTimelineGesture} onChange={(event) => change(setClipVolume(clip, Number(event.target.value) / 100))} />
                  <span>{Math.round((basicClip({ ...clip, disabled: false }, item)?.volume ?? 1) * 100)} %</span>
                </label>
              )}
              <label className="nle-panel__check"><input type="checkbox" checked={!clip.disabled} disabled={isLocked} onChange={props.onToggleClip} data-automation-id="edit.clip.enabled" /> Shown and exported (D)</label>
            </div>
          ) : marker ? (
            <div data-automation-id="edit.marker.panel">
              <h3>Marker at {formatTimecode(marker.time)}</h3>
              <label className="nle-panel__field">Name<input className="app-input app-input--compact" value={marker.name} maxLength={200} onChange={(event) => onMarkersChange(updateMarker(markers, marker.id, { name: event.target.value }))} /></label>
              <label className="nle-panel__field">Colour<select className="app-select app-select--compact" value={marker.color} onChange={(event) => onMarkersChange(updateMarker(markers, marker.id, { color: event.target.value as MarkerColorId }))}>{MARKER_COLORS.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}</select></label>
              <label className="nle-panel__field">Comment<textarea className="app-textarea" rows={3} value={marker.comment} maxLength={4000} onChange={(event) => onMarkersChange(updateMarker(markers, marker.id, { comment: event.target.value }))} /></label>
              <button type="button" className="toolbar-button" onClick={() => { onMarkersChange(removeMarker(markers, marker.id)); setSelectedMarkerId(null); }}><TrashIcon className="w-4 h-4" /> Remove marker</button>
            </div>
          ) : (
            <div className="nle-panel__help">
              <h3>Nothing selected</h3>
              <p>Click a clip to see its in and out points and its volume. Drag its edges to trim it.</p>
              <p><kbd>Space</kbd> play · <kbd>C</kbd> cut · <kbd>Del</kbd> remove · <kbd>Shift</kbd>+<kbd>Del</kbd> remove and close the gap · <kbd>D</kbd> disable · <kbd>M</kbd> marker · <kbd>N</kbd> snapping · <kbd>F</kbd> save frame</p>
              <p>Colour, titles and effects are for DaVinci Resolve: send it the timeline from {getPageBarLabel('EXPORT', props.uiMode)}.</p>
            </div>
          )}
        </aside>
      </div>

      <div className="nle-tools" role="toolbar" aria-label="Timeline tools">
        <button type="button" className="toolbar-button" disabled={!canSplit} onClick={props.onSplit} title="Cut at the playhead (C)" data-automation-id="edit.split"><ScissorsIcon className="w-4 h-4" /> Cut</button>
        <button type="button" className="toolbar-button" disabled={!clip || isLocked} onClick={() => props.onDelete(false)} title="Remove the clip and leave its gap (Del)" data-automation-id="edit.delete"><TrashIcon className="w-4 h-4" /> Remove</button>
        <button type="button" className="toolbar-button" disabled={!clip || isLocked} onClick={() => props.onDelete(true)} title="Remove the clip and close the gap (Shift+Del)" data-automation-id="edit.rippleDelete">Remove and close gap</button>
        <button type="button" className="toolbar-button" disabled={!clip || isLocked} onClick={props.onDuplicate} title="The same clip again, right after it" data-automation-id="edit.duplicate">Duplicate</button>
        <span className="nle-tools__line" />
        <button type="button" className="toolbar-button" onClick={mark} title="Marker at the playhead (M). Shift+M goes to the next one" data-automation-id="edit.marker.add"><MarkInIcon className="w-4 h-4" /> Marker</button>
        {markers.length > 0 && (
          <>
            <button type="button" className="toolbar-button toolbar-button--icon" aria-label="Previous marker" title="Previous marker" onClick={() => goToMarker(previousMarker(markers, playhead))}>‹</button>
            <button type="button" className="toolbar-button toolbar-button--icon" aria-label="Next marker" title="Next marker (Shift+M)" onClick={() => goToMarker(nextMarker(markers, playhead))}>›</button>
          </>
        )}
        <span className="nle-tools__line" />
        {(['video', 'audio'] as const).map((type) => (
          <button key={type} type="button" className="toolbar-button" disabled={!canAddTrack(tracks, type)} onClick={() => props.onAddTrack(type)} title={canAddTrack(tracks, type) ? `Add ${type === 'video' ? 'a video' : 'an audio'} track` : `At most ${MOST_TRACKS} ${type} tracks`} data-automation-id={`edit.addTrack.${type}`}><AddIcon className="w-4 h-4" /> {type === 'video' ? 'Video' : 'Audio'} track</button>
        ))}
        <span className="nle-tools__space" />
        <button type="button" className="toolbar-button" title="Import a timeline made in DaVinci Resolve or another editor (.otio)" onClick={() => otioRef.current?.click()} data-automation-id="edit.importOtio"><DownloadIcon className="w-4 h-4" /> Import .otio</button>
        <input
          ref={otioRef}
          type="file"
          accept=".otio,application/json"
          className="hidden"
          data-automation-id="edit.importOtio.file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) props.onImportOtio(file).then(setNotice, (error) => setNotice(error instanceof Error ? error.message : 'The timeline could not be read.'));
          }}
        />
        <button type="button" className="toolbar-button" aria-pressed={props.isSnapping} onClick={props.onToggleSnapping} title="Clips jump to cuts, markers and the playhead (N). Hold Alt to move freely" data-automation-id="edit.snap"><MagnetIcon className="w-4 h-4" /> Snap</button>
        <button type="button" className="toolbar-button toolbar-button--icon" onClick={() => zoomBy(1 / 1.5)} title="Zoom out (-)" aria-label="Zoom out"><ZoomOutIcon className="w-4 h-4" /></button>
        <button type="button" className="toolbar-button toolbar-button--icon" onClick={() => setZoom(null)} aria-pressed={zoom === null} title="Show the whole timeline" aria-label="Show the whole timeline"><FitViewIcon className="w-4 h-4" /></button>
        <button type="button" className="toolbar-button toolbar-button--icon" onClick={() => zoomBy(1.5)} title="Zoom in (+)" aria-label="Zoom in"><ZoomInIcon className="w-4 h-4" /></button>
        <button type="button" className="toolbar-button toolbar-button--text" onClick={props.onOpenExport} disabled={!clips.length} data-automation-id="edit.deliver"><ExportIcon className="w-4 h-4" /> {getPageBarLabel('EXPORT', props.uiMode)}</button>
      </div>

      <Timeline
        clips={clips}
        tracks={tracks}
        mediaItems={mediaItems}
        waveforms={props.waveforms}
        markers={markers}
        playhead={playhead}
        isPlaying={isPlaying}
        isSnapping={props.isSnapping}
        zoom={zoom}
        selectedClipId={selectedClipId}
        selectedMarkerId={selectedMarkerId}
        activeTrackId={props.activeTrackId}
        onClipsChange={onClipsChange}
        onSelectClip={(id) => { props.onSelectClip(id); setSelectedMarkerId(null); }}
        onSelectMarker={(id) => { props.onSelectClip(null); setSelectedMarkerId(id); }}
        onSelectTrack={props.onSelectTrack}
        onUpdateTrack={props.onUpdateTrack}
        onRemoveTrack={props.onRemoveTrack}
        onSeek={onSeek}
        onDropMedia={(mediaId, trackId, startTime) => { const media = mediaById.get(mediaId); if (media) props.onPlaceMedia(media, { trackId, startTime }); }}
      />
    </div>
  );
};

export default EditWorkspace;
