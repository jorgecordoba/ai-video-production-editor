import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { createCompositor, playedClips, type MediaElement } from '../playback/compositor';

interface PreviewPlayerProps {
    timelineClips: TimelineClip[];
    timelineTracks: TimelineTrack[];
    mediaItems: MediaItem[];
    playheadPosition: number;
    isPlaying?: boolean;
    canvasWidth?: number;
    canvasHeight?: number;
}

/** The program monitor of the basic editor: the timeline at the playhead, with its sound. */
const PreviewPlayer: React.FC<PreviewPlayerProps> = ({ timelineClips, timelineTracks, mediaItems, playheadPosition, isPlaying = false, canvasWidth = 1280, canvasHeight = 720 }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const elementsRef = useRef(new Map<string, MediaElement>());
    const discardRef = useRef(new Map<string, { address: string; discard: () => void }>());
    const compositorRef = useRef(createCompositor());
    const [loaded, setLoaded] = useState(0);
    const clips = useMemo(() => playedClips(timelineClips, timelineTracks, mediaItems), [timelineClips, timelineTracks, mediaItems]);

    // Only the files of the timeline are opened. One whose address changed (its copy to play was made) gets a new element.
    useEffect(() => {
        const elements = elementsRef.current;
        const wanted = new Map(clips.map(({ item, player }) => [player, item]));
        for (const [id, { address, discard }] of discardRef.current) if (wanted.get(id)?.url !== address) discard();
        const redraw = () => setLoaded((count) => count + 1);
        wanted.forEach((item, id) => {
            if (elements.has(id)) return;
            const element: MediaElement = item.type === 'image' ? new Image() : document.createElement(item.type);
            element.crossOrigin = 'anonymous';
            const listening = new AbortController();
            if (element instanceof HTMLMediaElement) {
                element.preload = 'auto';
                for (const event of ['loadeddata', 'canplay', 'seeked']) element.addEventListener(event, redraw, { signal: listening.signal });
            } else {
                element.addEventListener('load', redraw, { signal: listening.signal });
            }
            element.src = item.url;
            elements.set(id, element);
            discardRef.current.set(id, {
                address: item.url,
                discard: () => {
                    listening.abort();
                    if (element instanceof HTMLMediaElement) { element.pause(); element.removeAttribute('src'); element.load(); }
                    elements.delete(id);
                    discardRef.current.delete(id);
                },
            });
        });
    }, [clips]);

    useEffect(() => () => {
        for (const { discard } of [...discardRef.current.values()]) discard();
    }, []);

    const draw = () => {
        const ctx = canvasRef.current?.getContext('2d');
        if (ctx) compositorRef.current.draw({ ctx, width: canvasWidth, height: canvasHeight, playhead: playheadPosition, clips, elements: elementsRef.current, isPlaying });
    };
    const drawRef = useRef(draw);
    drawRef.current = draw;

    useEffect(() => {
        if (!isPlaying) return undefined;
        let frame = requestAnimationFrame(function next() { drawRef.current(); frame = requestAnimationFrame(next); });
        return () => cancelAnimationFrame(frame);
    }, [isPlaying]);

    useEffect(() => { if (!isPlaying) drawRef.current(); }, [isPlaying, playheadPosition, clips, canvasWidth, canvasHeight, loaded]);

    return <canvas ref={canvasRef} width={canvasWidth} height={canvasHeight} className="nle-monitor__canvas" data-automation-id="edit.monitor" />;
};

export default PreviewPlayer;
