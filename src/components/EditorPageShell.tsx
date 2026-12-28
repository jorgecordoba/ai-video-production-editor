import type { MediaItem, TimelineClip, TimelineTrack, WaveformCache } from '../types';
import type { LibraryAsset } from '../hooks/useLibraryAssets';

export type TrimMode = 'normal' | 'ripple' | 'roll' | 'slip' | 'slide';

/**
 * Everything a page needs to show and edit the one shared sequence.
 * Edit, Trim and Color all receive the same object from App so the
 * timeline, playhead and selection stay in sync between pages.
 */
export interface SharedSequenceProps {
    mediaItems: MediaItem[];
    timelineClips: TimelineClip[];
    timelineTracks: TimelineTrack[];
    activeTrackId: string | null;
    selectedClipId: string | null;
    playheadPosition: number;
    isPlaying: boolean;
    isSnappingEnabled: boolean;
    waveformCache: WaveformCache;
    trimMode: TrimMode;
    onSelectClip: (clipId: string | null) => void;
    onUpdateClip: (clip: TimelineClip) => void;
    onBatchUpdateClips: (clips: TimelineClip[]) => void;
    onTrimModeChange: (mode: TrimMode) => void;
    onPlayheadUpdate: (position: number) => void;
    onTogglePlayback: () => void;
    onSnappingToggle: () => void;
    onSplitClip: (clipId: string, splitAt: number) => void;
    onAddTrack: (type: 'video' | 'audio') => void;
    onUpdateTrack: (trackId: string, updates: Partial<Omit<TimelineTrack, 'id' | 'type'>>) => void;
    onSetActiveTrack: (trackId: string) => void;
    onDeleteClip?: () => void;
    onRippleDeleteClip?: () => void;
    onDropMedia?: (mediaId: string, trackId: string, time: number) => void;
    onDropLibraryAsset?: (asset: LibraryAsset, trackId: string, time: number) => void | Promise<void>;
    projectName?: string | null;
}
