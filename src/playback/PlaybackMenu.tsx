/**
 * "Playback" popover next to the program monitor's resolution select: pause resolution,
 * High Quality Playback, bypass effects, Toggle Proxies, render cache, background rendering,
 * Render In→Out, cache cleanup, proxies / Optimized Media and live status (dropped frames,
 * cache coverage, render speed). The play resolution itself stays in the existing select.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Gauge } from 'lucide-react';
import {
    cacheIndexStore,
    isHeavySource,
    isPlaybackScale,
    mediaJobStore,
    meterStore,
    PLAYBACK_SCALE_FACTORS,
    renderProgressStore,
    settingsStore,
    timelineSnapshotStore,
    updatePlaybackSettings,
    type PlaybackScale,
    type PlaybackSettings,
} from './playbackStore';
import { segmentsToRender, summarizeSegments } from './renderSegments';
import { usePlaybackStore } from './usePlaybackStore';
import {
    cancelRenderJob,
    clearRenderCache,
    generatePlaybackMedia,
    isRenderCacheAvailable,
    refreshCacheIndex,
    renderSections,
} from './renderCacheRunner';
import './playback.css';

const SCALE_LABELS: Array<{ id: PlaybackScale; label: string }> = [
    { id: 'full', label: 'Full' },
    { id: 'half', label: '1/2' },
    { id: 'quarter', label: '1/4' },
    { id: 'eighth', label: '1/8' },
];

const pct = (value: number) => `${Math.round(value)} %`;
const secs = (value: number) => (value >= 60 ? `${Math.floor(value / 60)}:${String(Math.round(value % 60)).padStart(2, '0')} min` : `${value.toFixed(1)} s`);

export const PlaybackMenu: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const settings = usePlaybackStore(settingsStore);
    const meter = usePlaybackStore(meterStore);
    const snapshot = usePlaybackStore(timelineSnapshotStore);
    const index = usePlaybackStore(cacheIndexStore);
    const progress = usePlaybackStore(renderProgressStore);
    const mediaJob = usePlaybackStore(mediaJobStore);
    const desktop = isRenderCacheAvailable();

    useEffect(() => {
        if (!open) return undefined;
        void refreshCacheIndex();
        const onDown = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
        };
        window.addEventListener('mousedown', onDown);
        return () => window.removeEventListener('mousedown', onDown);
    }, [open]);

    const set = (patch: Partial<PlaybackSettings>) => updatePlaybackSettings(patch);
    const toggle = (key: 'highQuality' | 'bypassEffects' | 'useProxies' | 'useRenderCache' | 'backgroundRender' | 'showDroppedFrames', label: string, hint: string) => (
        <label className="pb-menu__row" title={hint}>
            <input type="checkbox" checked={settings[key]} onChange={(event) => set({ [key]: event.target.checked })} data-automation-id={`pp.playback.${key}`} />
            <span>{label}</span>
        </label>
    );
    const scaleSelect = (key: 'pauseResolution' | 'cacheResolution') => (
        <select
            className="ppx-select"
            value={settings[key]}
            onChange={(event) => { if (isPlaybackScale(event.target.value)) set({ [key]: event.target.value }); }}
            data-automation-id={`pp.playback.${key}`}
        >
            {SCALE_LABELS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
    );

    const inOut = snapshot?.inOut ?? null;
    const sequence = snapshot ? summarizeSegments(snapshot.segments, index) : null;
    const inOutSummary = snapshot && inOut ? summarizeSegments(snapshot.segments, index, inOut) : null;

    const startRender = (range: { start: number; end: number } | null) => {
        if (!snapshot) return;
        const todo = segmentsToRender(snapshot.segments, index, { start: range?.start, end: range?.end });
        if (!todo.length) { setMessage('Nothing to render: everything is rendered or real time.'); return; }
        setMessage(null);
        void renderSections(snapshot, todo, { scale: PLAYBACK_SCALE_FACTORS[settings.cacheResolution], reason: 'manual', range })
            .then((result) => setMessage(result.error ? `Render: ${result.error}` : result.canceled ? 'Render cancelled.' : `${result.rendered} sections rendered.`))
            .catch((error: unknown) => setMessage(`Render failed: ${String((error as Error)?.message ?? error)}`));
    };

    const clearUnused = async () => {
        if (!snapshot) return;
        const used = new Set(snapshot.segments.map((segment) => segment.key));
        const unused = [...cacheIndexStore.get().keys()].filter((key) => !used.has(key));
        if (!unused.length) { setMessage('No stale cache files.'); return; }
        await clearRenderCache(unused);
        setMessage(`${unused.length} stale cache files deleted.`);
    };
    const clearAll = async () => {
        if (!window.confirm('Delete all rendered preview files? They are rendered again when needed.')) return;
        await clearRenderCache();
        setMessage('Render cache cleared.');
    };
    const makeMedia = (variant: 'proxy' | 'optimized') => {
        if (!snapshot) return;
        const used = new Set(snapshot.clips.map((clip) => clip.mediaId));
        const items = snapshot.media.filter((item) => item.type === 'video' && used.has(item.id) && (variant === 'proxy' || isHeavySource(item)));
        if (!items.length) { setMessage(variant === 'optimized' ? 'No heavy sources (ProRes, MOV, MXF …) in the timeline.' : 'No videos in the timeline.'); return; }
        setMessage(null);
        void generatePlaybackMedia(items, variant)
            .then((results) => {
                const failed = results.filter((entry) => !entry.ok).length;
                setMessage(`${variant === 'proxy' ? 'Proxies' : 'Optimized Media'}: ${results.length - failed} done${failed ? `, ${failed} failed` : ''}.`);
            })
            .catch((error: unknown) => setMessage(String((error as Error)?.message ?? error)));
    };

    const badge = progress.running ? 'pb-menu__btn--busy' : (meter && meter.playing && meter.droppedPercent > 5 ? 'pb-menu__btn--warn' : '');
    return (
        <div className="ppx-menu pb-menu" ref={rootRef}>
            <button
                type="button"
                className={`ppx-icon pb-menu__btn ${badge} ${open ? 'ppx-icon--on' : ''}`}
                onClick={() => setOpen((value) => !value)}
                title="Playback performance: render cache, proxies, resolution"
                aria-expanded={open}
                data-automation-id="pp.program.playbackMenu"
            >
                <Gauge size={13} />
            </button>
            {open && (
                <div className="ppx-menu__list pb-menu__panel" role="dialog" aria-label="Playback">
                    <div className="pb-menu__head">Playback</div>
                    <div className="pb-menu__row pb-menu__row--split">
                        <span>Paused resolution</span>{scaleSelect('pauseResolution')}
                    </div>
                    {toggle('highQuality', 'High Quality Playback', 'Full resolution and smooth scaling during playback (ignores the playback resolution)')}
                    {toggle('bypassEffects', 'Bypass effects during playback', 'Show looks, LUTs, FX, grain and glow only when paused')}
                    {toggle('useProxies', 'Use proxies', 'Off: play Optimized Media or the originals')}
                    {toggle('showDroppedFrames', 'Dropped frame indicator', 'Show dropped frames in the monitor')}

                    <div className="pb-menu__head">Render cache</div>
                    {toggle('useRenderCache', 'Play rendered sections', 'Green sections play from the render cache')}
                    {toggle('backgroundRender', 'Render in the background', `Render red/yellow sections after ${settings.backgroundRenderDelaySec} s idle`)}
                    <div className="pb-menu__row pb-menu__row--split">
                        <span>Cache resolution</span>{scaleSelect('cacheResolution')}
                    </div>
                    {sequence && (
                        <div className="pb-menu__stat" data-automation-id="pp.playback.cacheStatus">
                            Sequence: {pct(sequence.renderedPercent)} rendered · red {secs(sequence.heavySeconds)} · yellow {secs(sequence.lightSeconds)}
                            {inOutSummary && <><br />In→Out: {pct(inOutSummary.renderedPercent)} rendered</>}
                        </div>
                    )}
                    {progress.running && (
                        <div className="pb-menu__stat pb-menu__stat--busy">
                            Rendering {progress.segmentsDone}/{progress.segmentsTotal} · {progress.renderFps.toFixed(1)} fps · {progress.realtimeFactor.toFixed(2)}× real time
                            {progress.etaSeconds !== null && <> · {secs(progress.etaSeconds)} left</>}
                            <div className="pb-menu__bar"><span style={{ width: `${progress.framesTotal ? (100 * progress.framesDone) / progress.framesTotal : 0}%` }} /></div>
                        </div>
                    )}
                    <div className="pb-menu__actions">
                        <button type="button" className="ppx-btn" disabled={!desktop || !snapshot || !inOut} onClick={() => startRender(inOut)} data-automation-id="pp.playback.renderInOut" title={inOut ? 'Render red and yellow sections between In and Out' : 'Set In/Out first (I / O)'}>Render In→Out</button>
                        <button type="button" className="ppx-btn" disabled={!desktop || !snapshot} onClick={() => startRender(null)} data-automation-id="pp.playback.renderAll">Render all</button>
                        {progress.running && <button type="button" className="ppx-btn" onClick={() => void cancelRenderJob()} data-automation-id="pp.playback.renderCancel">Cancel</button>}
                        <button type="button" className="ppx-btn" disabled={!desktop || !snapshot} onClick={() => void clearUnused()} title="Delete cache files that no longer match after edits">Delete stale</button>
                        <button type="button" className="ppx-btn" disabled={!desktop} onClick={() => void clearAll()} data-automation-id="pp.playback.cacheClear">Clear cache</button>
                    </div>

                    <div className="pb-menu__head">Proxies</div>
                    <div className="pb-menu__actions">
                        <button type="button" className="ppx-btn" disabled={!desktop || !snapshot || mediaJob.running} onClick={() => makeMedia('proxy')} title="1280 px editing proxies for all timeline videos" data-automation-id="pp.playback.makeProxies">Create proxies</button>
                        <button type="button" className="ppx-btn" disabled={!desktop || !snapshot || mediaJob.running} onClick={() => makeMedia('optimized')} title="Full resolution, easy to decode, for ProRes/H.265 10-bit/MXF" data-automation-id="pp.playback.makeOptimized">Optimized Media</button>
                    </div>
                    {mediaJob.running && (
                        <div className="pb-menu__stat pb-menu__stat--busy">
                            {mediaJob.variant === 'proxy' ? 'Proxies' : 'Optimized Media'} {mediaJob.done}/{mediaJob.total}{mediaJob.current ? ` · ${mediaJob.current}` : ''}
                        </div>
                    )}

                    {meter && (
                        <div className="pb-menu__stat">
                            Last playback: {meter.displayFps.toFixed(1)}/{meter.sequenceFps} fps · {meter.droppedFrames} dropped ({pct(meter.droppedPercent)}) · draw avg {meter.avgDrawMs.toFixed(1)} ms · {meter.source === 'cache' ? 'Cache' : 'live'}
                        </div>
                    )}
                    {!desktop && <div className="pb-menu__stat">Render cache and proxies need the desktop app.</div>}
                    {message && <div className="pb-menu__stat pb-menu__stat--msg">{message}</div>}
                </div>
            )}
        </div>
    );
};

export default PlaybackMenu;
