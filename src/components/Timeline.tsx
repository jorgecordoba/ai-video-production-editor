/**
 * The timeline of the basic editor (#108): up to three video and three audio tracks. It shows the clips and turns the mouse
 * into the operations of utils/basicTimeline.ts; the page decides what is done with them.
 */
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem, TimelineClip, TimelineTrack, WaveformCache } from '../types';
import { beginTimelineGesture } from '../hooks/timelineGesture';
import { hasRemovedLook, hasRemovedRamp, isRemovedTitle } from '../playback/basicClip';
import { clipsOfTrack, editPoints, endOfTimeline, itemsById, kindOfTrack, moveClip, snapTo, trackLabel, trimClip } from '../utils/basicTimeline';
import { markerColorHex, markerLabel, type SequenceMarker } from '../utils/markers';
import { formatRulerLabel, formatTimecode, pickRulerStep } from '../utils/timecode';
import { LockIcon, MuteIcon, SoloIcon, UnlockIcon, XIcon } from './icons';
import MediaImage from './MediaImage';
import Waveform from './Waveform';

export type TimelineProps = {
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  mediaItems: MediaItem[];
  waveforms: WaveformCache;
  markers: SequenceMarker[];
  playhead: number;
  isPlaying: boolean;
  isSnapping: boolean;
  /** Pixels per second; null fits the whole timeline in the window. */
  zoom: number | null;
  selectedClipId: string | null;
  selectedMarkerId: string | null;
  activeTrackId: string | null;
  onClipsChange: (clips: TimelineClip[]) => void;
  onSelectClip: (id: string | null) => void;
  onSelectMarker: (id: string | null) => void;
  onSelectTrack: (id: string) => void;
  onUpdateTrack: (id: string, updates: Partial<Omit<TimelineTrack, 'id' | 'type'>>) => void;
  onRemoveTrack: (id: string) => void;
  onSeek: (time: number) => void;
  onDropMedia: (mediaId: string, trackId: string, time: number) => void;
};

const HEAD_WIDTH = 172;
/** How near an edge has to be to jump to a cut, in pixels. */
const SNAP_REACH = 8;
export const MEDIA_DRAG_TYPE = 'application/x-media-id';

type Drag = { id: string; part: 'body' | 'start' | 'end'; grabbedAt: number; from: TimelineClip[]; sent: Map<TimelineClip[], number>; seen: number; isOver?: boolean };

type LaneProps = Pick<TimelineProps, 'waveforms' | 'selectedClipId'> & {
  track: TimelineTrack;
  clips: TimelineClip[];
  items: ReadonlyMap<string, MediaItem>;
  scale: number;
  onGrab: (event: React.MouseEvent, clip: TimelineClip, part: Drag['part']) => void;
};

const waveOf = (wave: number[] | undefined, clip: TimelineClip, item?: MediaItem) => {
  const length = item?.duration;
  if (!wave?.length || !length) return null;
  const from = Math.floor(((clip.sourceIn ?? 0) / length) * wave.length);
  const part = wave.slice(from, Math.max(from + 2, Math.ceil(((clip.sourceOut ?? length) / length) * wave.length)));
  return part.length > 1 ? part : null;
};

const Lane = memo(({ track, clips, items, scale, waveforms, selectedClipId, onGrab }: LaneProps) => (
  <>
    {clips.map((clip) => {
      const item = items.get(clip.mediaId);
      const width = Math.max(3, (clip.end - clip.start) * scale);
      const name = isRemovedTitle(clip, item) ? `Title: ${clip.textConfig?.content ?? ''}` : item?.name ?? 'Missing file';
      const isOld = hasRemovedLook(clip) || hasRemovedRamp(clip) || isRemovedTitle(clip, item);
      const wave = item?.type === 'audio' ? waveOf(waveforms[item.id], clip, item) : null;
      const classes = ['nle-clip', `nle-clip--${track.type}`, clip.id === selectedClipId && 'nle-clip--selected', clip.disabled && 'nle-clip--off', !item && 'nle-clip--missing'].filter(Boolean).join(' ');
      return (
        <div
          key={clip.id}
          className={classes}
          style={{ left: clip.start * scale, width }}
          title={`${name}\n${formatTimecode(clip.start)} – ${formatTimecode(clip.end)}${clip.disabled ? '\nDisabled' : ''}${isOld ? '\nHas effects or text that are no longer shown' : ''}`}
          data-clip-id={clip.id}
          data-automation-id={`edit.clip.${clip.id}`}
          onMouseDown={(event) => onGrab(event, clip, 'body')}
        >
          {item?.type === 'image' && width > 48 && <MediaImage item={item} alt="" className="nle-clip__still" draggable={false} />}
          {wave && <Waveform data={wave} width={width} height={44} />}
          <span className="nle-clip__name">{name}</span>
          {width > 60 && (clip.speed || 1) !== 1 && <span className="nle-clip__tag">{Number(clip.speed.toFixed(2))}×</span>}
          {isOld && width > 60 && <span className="nle-clip__tag" data-testid="removed-look">fx off</span>}
          <span className="nle-clip__edge nle-clip__edge--start" onMouseDown={(event) => onGrab(event, clip, 'start')} />
          <span className="nle-clip__edge nle-clip__edge--end" onMouseDown={(event) => onGrab(event, clip, 'end')} />
        </div>
      );
    })}
  </>
));
Lane.displayName = 'Lane';

const Timeline: React.FC<TimelineProps> = (props) => {
  const { clips, tracks, mediaItems, waveforms, markers, playhead, isPlaying, isSnapping, zoom, selectedClipId, selectedMarkerId, activeTrackId } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [viewWidth, setViewWidth] = useState(900);
  const items = useMemo(() => itemsById(mediaItems), [mediaItems]);
  const end = endOfTimeline(clips);
  // While a clip is dragged the scale stays, also when the film gets longer.
  const dragRef = useRef<Drag | null>(null);
  const fitted = Math.min(200, Math.max(0.5, (viewWidth - HEAD_WIDTH - 40) / Math.max(10, end)));
  const scaleRef = useRef(fitted);
  if (!dragRef.current) scaleRef.current = zoom ?? fitted;
  const scale = scaleRef.current;
  const length = Math.max(end + 30, (viewWidth - HEAD_WIDTH) / scale);
  const lanes = useMemo(() => {
    const video = tracks.filter((track) => track.type === 'video').reverse();
    return [...video, ...tracks.filter((track) => track.type === 'audio')].map((track) => ({ track, clips: clipsOfTrack(clips, track.id) }));
  }, [tracks, clips]);

  useLayoutEffect(() => {
    const view = scrollRef.current;
    if (!view) return undefined;
    const observer = new ResizeObserver(() => setViewWidth(view.clientWidth));
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  // The playhead stays in sight while it plays, and when the keys move it.
  useEffect(() => {
    const view = scrollRef.current;
    if (!view || dragRef.current) return;
    const x = playhead * scale;
    const shown = view.clientWidth - HEAD_WIDTH;
    if (x < view.scrollLeft || x > view.scrollLeft + shown - 20) view.scrollLeft = Math.max(0, x - (isPlaying ? 40 : shown / 2));
  }, [playhead, scale, isPlaying]);

  const latest = useRef({ props, items, scale });
  latest.current = { props, items, scale };
  // Clips that the drag did not make, or that it had left behind: changed from outside, or undone.
  const drag = dragRef.current;
  if (drag) {
    const nth = drag.sent.get(props.clips) ?? -1;
    if (nth < drag.seen) drag.isOver = true;
    else drag.seen = nth;
  }
  const timeAt = (clientX: number) => Math.max(0, (clientX - (contentRef.current?.getBoundingClientRect().left ?? 0) - HEAD_WIDTH) / latest.current.scale);

  /** Follows the mouse until it is let go. */
  const follow = (move: (event: MouseEvent) => void, done?: () => void) => {
    const stop = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('blur', stop);
      done?.();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
    window.addEventListener('blur', stop);
  };

  const grab = useRef((event: React.MouseEvent, clip: TimelineClip, part: Drag['part']) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const { props: now } = latest.current;
    now.onSelectClip(clip.id);
    now.onSelectTrack(clip.trackId);
    if (now.tracks.find((track) => track.id === clip.trackId)?.isLocked) return;
    beginTimelineGesture();
    const drag: Drag = { id: clip.id, part, grabbedAt: timeAt(event.clientX), from: now.clips, sent: new Map([[now.clips, 0]]), seen: 0 };
    const startX = event.clientX;
    const startY = event.clientY;
    let hasMoved = false;
    dragRef.current = drag;
    follow((moved) => {
      // A click that trembles is not a move.
      if (!hasMoved && Math.hypot(moved.clientX - startX, moved.clientY - startY) < 4) return;
      hasMoved = true;
      const { props: { clips: current, tracks: all, isSnapping: snaps, markers: named, playhead: at, onClipsChange }, items: files, scale: pixels } = latest.current;
      // Locked, removed, undone or another project meanwhile: the drag is over, and brings nothing back.
      const held = current.find((entry) => entry.id === clip.id);
      if (drag.isOver || !held || all.some((entry) => entry.isLocked && (entry.id === held.trackId || entry.id === clip.trackId))) { drag.isOver = true; return; }
      const send = (next: TimelineClip[]) => { drag.sent.set(next, drag.sent.size); onClipsChange(next); };
      const by = timeAt(moved.clientX) - drag.grabbedAt;
      const reach = snaps && !moved.altKey ? SNAP_REACH / pixels : 0;
      const points = [...editPoints(drag.from, clip.id), at, ...named.map((marker) => marker.time)];
      if (part !== 'body') {
        send(trimClip(drag.from, clip.id, part, snapTo((part === 'start' ? clip.start : clip.end) + by, points, reach), files));
        return;
      }
      const lane = document.elementFromPoint(moved.clientX, moved.clientY)?.closest<HTMLElement>('[data-track-id]')?.dataset.trackId;
      const track = all.find((entry) => entry.id === lane && !entry.isLocked && entry.type === kindOfTrack(files.get(clip.mediaId)));
      const start = Math.max(0, clip.start + by);
      const last = start + clip.end - clip.start;
      const first = snapTo(start, points, reach);
      const end = snapTo(last, points, reach);
      // Its end leads only when it reaches a cut and its start does not.
      const to = points.includes(end) && !points.includes(first) ? start + end - last : first;
      send(moveClip(drag.from, clip.id, to, track?.id ?? clip.trackId));
    }, () => { dragRef.current = null; });
  }).current;

  const scrub = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const seek = (clientX: number) => latest.current.props.onSeek(timeAt(clientX));
    seek(event.clientX);
    follow((moved) => seek(moved.clientX));
  };

  const step = pickRulerStep(scale);
  const ticks = Array.from({ length: Math.min(2000, Math.ceil(length / step)) }, (_, index) => index * step);
  const [dropTrackId, setDropTrackId] = useState<string | null>(null);

  return (
    <div className="nle-timeline" ref={scrollRef} data-automation-id="edit.timeline">
      <div className="nle-timeline__content" ref={contentRef} style={{ width: HEAD_WIDTH + length * scale }}>
        <div className="nle-ruler">
          <div className="nle-ruler__corner" style={{ width: HEAD_WIDTH }}>{formatTimecode(end)}</div>
          <div className="nle-ruler__scale" onMouseDown={scrub} data-automation-id="edit.timeline.ruler">
            {ticks.map((time) => <span key={time} className="nle-ruler__tick" style={{ left: time * scale }}>{formatRulerLabel(time, step)}</span>)}
            {markers.map((marker, index) => (
              <button
                key={marker.id}
                type="button"
                className={`nle-ruler__marker ${marker.id === selectedMarkerId ? 'nle-ruler__marker--selected' : ''}`}
                style={{ left: marker.time * scale, color: markerColorHex(marker.color) }}
                title={`${markerLabel(marker, index)} · ${formatTimecode(marker.time)}${marker.comment ? `\n${marker.comment}` : ''}`}
                aria-label={markerLabel(marker, index)}
                data-automation-id={`edit.marker.${marker.id}`}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => { props.onSelectMarker(marker.id); props.onSeek(marker.time); }}
              />
            ))}
          </div>
        </div>
        {lanes.map(({ track, clips: own }) => {
          const label = trackLabel(tracks, track.id);
          const volume = Math.round((track.volume ?? 1) * 100);
          const canRemove = !own.length && tracks.filter((entry) => entry.type === track.type).length > 1;
          return (
            <div key={track.id} className={`nle-track nle-track--${track.type} ${track.id === activeTrackId ? 'nle-track--active' : ''} ${track.isMuted ? 'nle-track--muted' : ''} ${track.isLocked ? 'nle-track--locked' : ''}`}>
              <div className="nle-track__head" style={{ width: HEAD_WIDTH }} onMouseDown={() => props.onSelectTrack(track.id)} data-automation-id={`edit.track.${label}`}>
                <div className="nle-track__buttons">
                  <strong>{label}</strong>
                  <button type="button" aria-pressed={Boolean(track.isMuted)} title={track.type === 'video' ? 'Hide and mute this track (Alt+M)' : 'Mute this track (Alt+M)'} aria-label={`Mute ${label}`} onClick={() => props.onUpdateTrack(track.id, { isMuted: !track.isMuted })}><MuteIcon className="w-3.5 h-3.5" /></button>
                  <button type="button" aria-pressed={Boolean(track.isSolo)} title="Only this track (Alt+S)" aria-label={`Solo ${label}`} onClick={() => props.onUpdateTrack(track.id, { isSolo: !track.isSolo })}><SoloIcon className="w-3.5 h-3.5" /></button>
                  <button type="button" aria-pressed={Boolean(track.isLocked)} title="Lock: nothing on it changes (Alt+L)" aria-label={`Lock ${label}`} onClick={() => props.onUpdateTrack(track.id, { isLocked: !track.isLocked })}>{track.isLocked ? <LockIcon className="w-3.5 h-3.5" /> : <UnlockIcon className="w-3.5 h-3.5" />}</button>
                  {canRemove && <button type="button" className="nle-track__remove" title="Remove this empty track" aria-label={`Remove ${label}`} onClick={() => props.onRemoveTrack(track.id)}><XIcon className="w-3.5 h-3.5" /></button>}
                </div>
                <label className="nle-track__volume" title={`Volume of the track: ${volume} %`}>
                  <input type="range" min={0} max={100} value={volume} aria-label={`Volume of ${label}`} onChange={(event) => props.onUpdateTrack(track.id, { volume: Number(event.target.value) / 100 })} />
                  <span>{volume}</span>
                </label>
              </div>
              <div
                className={`nle-track__lane ${dropTrackId === track.id ? 'nle-track__lane--drop' : ''}`}
                data-track-id={track.id}
                onMouseDown={(event) => { props.onSelectClip(null); props.onSelectTrack(track.id); scrub(event); }}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(MEDIA_DRAG_TYPE) || track.isLocked) return;
                  event.preventDefault();
                  setDropTrackId(track.id);
                }}
                onDragLeave={() => setDropTrackId(null)}
                onDrop={(event) => {
                  setDropTrackId(null);
                  const mediaId = event.dataTransfer.getData(MEDIA_DRAG_TYPE);
                  if (!mediaId) return;
                  event.preventDefault();
                  const time = timeAt(event.clientX);
                  props.onDropMedia(mediaId, track.id, snapTo(time, isSnapping ? [...editPoints(clips), playhead] : [], SNAP_REACH / scale));
                }}
              >
                <Lane track={track} clips={own} items={items} scale={scale} waveforms={waveforms} selectedClipId={selectedClipId} onGrab={grab} />
              </div>
            </div>
          );
        })}
        <div className="nle-playhead" style={{ left: HEAD_WIDTH + playhead * scale }} data-automation-id="edit.playhead" />
      </div>
    </div>
  );
};

export default Timeline;
