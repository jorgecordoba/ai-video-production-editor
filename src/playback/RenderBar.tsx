/**
 * Render bar above the timeline (Premiere Pro style): red = needs rendering, yellow = may
 * play in real time, green = rendered (plays from the render cache), nothing = real time.
 * Reads the sections the program monitor computed (timelineSnapshotStore).
 */
import React, { useMemo } from 'react';
import { cacheIndexStore, renderProgressStore, timelineSnapshotStore } from './playbackStore';
import { segmentStatus, type SegmentStatus } from './renderSegments';
import { usePlaybackStore } from './usePlaybackStore';
import './playback.css';

const LABEL: Record<SegmentStatus, string> = {
    rendered: 'Rendered (plays from the render cache)',
    heavy: 'Needs rendering (effects, looks, many layers)',
    light: 'May stutter (several layers, keyframes, text, transitions)',
    realtime: 'Real time',
};

export const RenderBar: React.FC<{ pxPerSec: number }> = ({ pxPerSec }) => {
    const snapshot = usePlaybackStore(timelineSnapshotStore);
    const index = usePlaybackStore(cacheIndexStore);
    const progress = usePlaybackStore(renderProgressStore);

    // Merge neighbouring sections with the same status so long timelines stay light in the DOM.
    const runs = useMemo(() => {
        const out: Array<{ start: number; end: number; status: SegmentStatus }> = [];
        (snapshot?.segments ?? []).forEach((segment) => {
            const status = segmentStatus(segment, index);
            if (status === 'realtime') return;
            const last = out[out.length - 1];
            if (last && last.status === status && Math.abs(last.end - segment.start) < 1e-6) last.end = segment.end;
            else out.push({ start: segment.start, end: segment.end, status });
        });
        return out;
    }, [snapshot, index]);

    if (!snapshot) return null;
    const current = progress.running ? progress.currentSegment : null;
    return (
        <div className="pb-renderbar" aria-hidden data-automation-id="pp.timeline.renderBar">
            {runs.map((run) => (
                <div
                    key={`${run.start}-${run.status}`}
                    className={`pb-renderbar__run pb-renderbar__run--${run.status}`}
                    style={{ left: `${run.start * pxPerSec}px`, width: `${Math.max(1, (run.end - run.start) * pxPerSec)}px` }}
                    title={LABEL[run.status]}
                />
            ))}
            {current && (
                <div
                    className="pb-renderbar__run pb-renderbar__run--active"
                    style={{ left: `${current.start * pxPerSec}px`, width: `${Math.max(1, (current.end - current.start) * pxPerSec)}px` }}
                    title="Rendering …"
                />
            )}
        </div>
    );
};

export default RenderBar;
