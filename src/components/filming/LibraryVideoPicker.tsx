import React, { useMemo, useState } from 'react';
import type { MediaItem } from '../../types';

export type VideoSize = { width: number; height: number; duration: number };

type LibraryVideoPickerProps = {
    shotLabel: string;
    mediaItems: MediaItem[];
    busy?: boolean;
    onCancel: () => void;
    onConfirm: (item: MediaItem, size: VideoSize | null) => void;
};

const formatDuration = (seconds?: number) => {
    if (!seconds || !Number.isFinite(seconds)) return '';
    const total = Math.round(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** Modal listing the Library's videos, to attach one to a shot as a take. */
const LibraryVideoPicker: React.FC<LibraryVideoPickerProps> = ({ shotLabel, mediaItems, busy = false, onCancel, onConfirm }) => {
    const [filter, setFilter] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [sizes, setSizes] = useState<Record<string, VideoSize>>({});
    const videos = useMemo(() => mediaItems.filter((item) => item.type === 'video'), [mediaItems]);
    const shown = useMemo(() => {
        const needle = filter.trim().toLowerCase();
        if (!needle) return videos;
        return videos.filter((item) => [item.name, item.prompt, item.generatedBy, item.source].some((value) => value?.toLowerCase().includes(needle)));
    }, [filter, videos]);
    const selected = videos.find((item) => item.id === selectedId) || null;

    return (
        <div className="studio-workspace fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={`Use a Library video for shot ${shotLabel}`} onClick={busy ? undefined : onCancel}>
            {/* Inline background: inside .project-hub the theme turns bg-gray-900 + border-gray-700 into a translucent card. */}
            <div data-testid="library-video-picker" className="flex max-h-[86vh] w-[min(860px,95vw)] flex-col rounded-lg border border-gray-700 shadow-2xl" style={{ backgroundColor: 'var(--app-panel, #111827)' }} onClick={(event) => event.stopPropagation()}>
                <div className="flex items-center justify-between gap-3 border-b border-gray-700 px-4 py-3">
                    <div>
                        <h2 className="text-sm font-bold text-white">Use video from Library</h2>
                        <p className="text-xs text-gray-400">Attach it to shot {shotLabel} as a new take. Earlier takes are kept.</p>
                    </div>
                    <input
                        type="search"
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                        placeholder="Filter by name, prompt or source"
                        data-testid="library-video-filter"
                        className="w-60 rounded-md border border-gray-700 px-2 py-1 text-xs text-white focus:outline-none"
                        style={{ backgroundColor: 'var(--app-panel)' }}
                    />
                </div>
                <div className="flex-1 overflow-y-auto p-4">
                    {videos.length === 0 ? (
                        <p data-testid="library-video-empty" className="py-10 text-center text-sm text-gray-400">No videos in the Library yet. Import or generate one first.</p>
                    ) : shown.length === 0 ? (
                        <p className="py-10 text-center text-sm text-gray-400">No Library video matches “{filter}”.</p>
                    ) : (
                        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {shown.map((item) => {
                                const size = sizes[item.id];
                                const isSelected = item.id === selectedId;
                                return (
                                    <li key={item.id}>
                                        <button
                                            type="button"
                                            data-testid="library-video-option"
                                            onClick={() => setSelectedId(item.id)}
                                            onDoubleClick={() => !busy && onConfirm(item, size || null)}
                                            className={`w-full overflow-hidden rounded-md border text-left ${isSelected ? 'border-indigo-400 ring-2 ring-indigo-500/60' : 'border-gray-700 hover:border-gray-500'}`}
                                        >
                                            <video
                                                src={item.url}
                                                muted
                                                playsInline
                                                preload="metadata"
                                                className="aspect-video w-full bg-black object-contain"
                                                onLoadedMetadata={(event) => {
                                                    const video = event.currentTarget;
                                                    setSizes((prev) => ({ ...prev, [item.id]: { width: video.videoWidth, height: video.videoHeight, duration: video.duration } }));
                                                }}
                                                onMouseEnter={(event) => { void event.currentTarget.play().catch(() => undefined); }}
                                                onMouseLeave={(event) => { event.currentTarget.pause(); }}
                                            />
                                            <div className="px-2 py-1.5">
                                                <div className="truncate text-xs font-semibold text-white" title={item.name}>{item.name}</div>
                                                <div className="truncate text-[10px] text-gray-400">
                                                    {[formatDuration(item.duration || size?.duration), size ? `${size.width}×${size.height}` : '', item.generatedBy || item.source].filter(Boolean).join(' · ')}
                                                </div>
                                            </div>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-gray-700 px-4 py-3">
                    <button type="button" onClick={onCancel} disabled={busy} className="rounded-md border border-gray-700 px-3 py-1.5 text-xs font-semibold text-gray-200 hover:bg-gray-800 disabled:opacity-50">Cancel</button>
                    <button
                        type="button"
                        data-testid="library-video-confirm"
                        disabled={!selected || busy}
                        onClick={() => selected && onConfirm(selected, sizes[selected.id] || null)}
                        className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                    >
                        {busy ? 'Attaching…' : `Attach to shot ${shotLabel}`}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default LibraryVideoPicker;
