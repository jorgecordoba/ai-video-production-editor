/**
 * The program monitor: draws the timeline at one moment on a canvas and keeps its videos and sounds in step. It shows what
 * `basicClip` says of each clip, as the MP4 does (server/services/film-export.js).
 */
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { activeTracks, basicClip, sourceTimeAt, stillTimeOf, volumeOfTrack, type BasicClip } from './basicClip.ts';

export type MediaElement = HTMLVideoElement | HTMLImageElement | HTMLAudioElement;
/** `player`: the element that plays it. Clips of one file share it, but not two that are on at the same time. */
type Shown = { clip: BasicClip; item: MediaItem; order: number; player: string };

/** The clips that are seen or heard, from the bottom to the top: worked out once for each change of the timeline. */
export const playedClips = (clips: TimelineClip[], tracks: TimelineTrack[], items: MediaItem[]): Shown[] => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const order = new Map(tracks.map((track, index) => [track.id, index]));
    const isOn = activeTracks(tracks);
    const shown = clips.flatMap((saved): Shown[] => {
        const item = byId.get(saved.mediaId);
        const clip = item && isOn(saved.trackId, item.type) ? basicClip(saved, item) : null;
        if (!clip || !item) return [];
        const nth = order.get(clip.trackId)!;
        return [{ clip: { ...clip, volume: clip.volume * volumeOfTrack(tracks[nth]) }, item, order: nth, player: item.id }];
    });
    const busyUntil = new Map<string, number[]>();
    for (const entry of [...shown].sort((a, b) => a.clip.start - b.clip.start)) {
        if (entry.item.type === 'image') continue;
        const ends = busyUntil.get(entry.item.id) ?? [];
        busyUntil.set(entry.item.id, ends);
        const free = ends.findIndex((end) => end <= entry.clip.start + 0.0001);
        const nth = free < 0 ? ends.length : free;
        ends[nth] = entry.clip.end;
        if (nth) entry.player = `${entry.item.id} ${nth + 1}`;
    }
    return shown.sort((a, b) => a.order - b.order || a.clip.start - b.clip.start || (a.clip.id < b.clip.id ? -1 : 1));
};

/** How long before a cut its video is put on its first picture. */
const PREROLL_SECONDS = 1;

export function createCompositor() {
    /** What was asked of each file at this moment. */
    const asked = new WeakMap<HTMLMediaElement, { playhead: number; time: number; tries: number }>();
    /**
     * `drift`: how far a playing file may be. Stopped (null), every new time is asked for, however near: a step of a
     * slowed clip is shorter than a picture. A file that never lands exactly there is not asked for ever.
     */
    const seekTo = (element: HTMLMediaElement, playhead: number, time: number, drift: number | null) => {
        const distance = Math.abs(element.currentTime - time);
        if (drift !== null) {
            asked.delete(element);
            if (distance > drift) element.currentTime = time;
            return;
        }
        const last = asked.get(element);
        const isSame = last?.playhead === playhead && last.time === time;
        if (isSame && (distance <= 0.02 || last.tries >= 3)) return;
        asked.set(element, { playhead, time, tries: isSame ? last.tries + 1 : 1 });
        element.currentTime = time;
    };

    const play = (element: HTMLMediaElement, clip: BasicClip, playhead: number, isPlaying: boolean) => {
        element.volume = Math.min(1, Math.max(0, clip.volume));
        const rate = Math.min(16, Math.max(0.0625, clip.speed));
        if (Math.abs(element.playbackRate - rate) > 0.005) element.playbackRate = rate;
        element.preservesPitch = true;
        const time = stillTimeOf(sourceTimeAt(clip, playhead), element.duration, clip.sourceOut);
        // The last picture of a piece shorter than its clip is held.
        const isHeld = clip.sourceIn + (playhead - clip.start) * clip.speed >= clip.sourceOut;
        seekTo(element, playhead, time, isPlaying && !isHeld ? 0.3 : null);
        if (isPlaying && !isHeld && element.paused) element.play().catch(() => { });
        else if ((!isPlaying || isHeld) && !element.paused) element.pause();
    };

    const draw = ({ ctx, width, height, playhead: asPlayed, clips, elements, isPlaying }: {
        ctx: CanvasRenderingContext2D;
        width: number;
        height: number;
        playhead: number;
        clips: Shown[];
        elements: Map<string, MediaElement>;
        isPlaying: boolean;
    }) => {
        // Times are saved with six decimals and the playhead adds up steps: a hair before a cut is already the next clip.
        const playhead = asPlayed + 0.0002;
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, width, height);
        const active = clips.filter(({ clip }) => playhead >= clip.start && playhead < clip.end);
        for (const { clip, item, player } of active) {
            const element = elements.get(player);
            if (!element) continue;
            if (element instanceof HTMLMediaElement) play(element, clip, playhead, isPlaying);
            if (item.type === 'audio') continue;
            const [w, h] = element instanceof HTMLVideoElement ? (element.readyState >= 2 ? [element.videoWidth, element.videoHeight] : [0, 0])
                : element instanceof HTMLImageElement && element.complete ? [element.naturalWidth, element.naturalHeight] : [0, 0];
            if (!w || !h) continue;
            const fit = Math.min(width / w, height / h) * clip.scale;
            ctx.globalAlpha = clip.opacity;
            ctx.drawImage(element as CanvasImageSource, (width * clip.x) / 100 - (w * fit) / 2, (height * clip.y) / 100 - (h * fit) / 2, w * fit, h * fit);
        }
        ctx.globalAlpha = 1;

        const inUse = new Set(active.map(({ player }) => player));
        elements.forEach((element, id) => { if (!inUse.has(id) && element instanceof HTMLMediaElement && !element.paused) element.pause(); });
        if (!isPlaying) return;
        // The next clips wait on their first picture, so that the cut does not stop to look for it.
        for (const { clip, player } of clips) {
            if (clip.start <= playhead || clip.start - playhead > PREROLL_SECONDS || inUse.has(player)) continue;
            inUse.add(player);
            const element = elements.get(player);
            if (!(element instanceof HTMLVideoElement) || element.seeking) continue;
            const first = stillTimeOf(clip.sourceIn, element.duration);
            if (Math.abs(element.currentTime - first) > 0.05) element.currentTime = first;
        }
    };

    return { draw };
}
