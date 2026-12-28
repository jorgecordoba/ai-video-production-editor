/**
 * Playback resolution of the pro monitors (Voll / 1/2 / 1/4 / 1/8), like the
 * resolution dropdown of an NLE program monitor. While playing, the program monitor
 * draws at this fraction of the sequence size (src/components/PreviewPlayer.tsx, unless
 * High Quality Playback is on); the final export is never affected.
 */

export type PlaybackResolution = 'full' | 'half' | 'quarter' | 'eighth';

export const PLAYBACK_RESOLUTIONS: Array<{ id: PlaybackResolution; label: string; scale: number }> = [
    { id: 'full', label: 'Full', scale: 1 },
    { id: 'half', label: '1/2', scale: 0.5 },
    { id: 'quarter', label: '1/4', scale: 0.25 },
    { id: 'eighth', label: '1/8', scale: 0.125 },
];

export const isPlaybackResolution = (value: unknown): value is PlaybackResolution =>
    value === 'full' || value === 'half' || value === 'quarter' || value === 'eighth';

export const playbackScale = (resolution: PlaybackResolution): number =>
    PLAYBACK_RESOLUTIONS.find((entry) => entry.id === resolution)?.scale ?? 1;

export type PlaybackResolutionValue = {
    program: PlaybackResolution;
    source: PlaybackResolution;
};

export const DEFAULT_PLAYBACK_RESOLUTION_VALUE: PlaybackResolutionValue = { program: 'full', source: 'full' };
