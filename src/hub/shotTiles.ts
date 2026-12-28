import type { ShotPrompt } from '../types';
import React from 'react';
import { hub, setFilmingFocusShot, setMergeSelection, setStoryboardFocusShot } from './state.ts';
import { formatShotLabel, getFocusedFilmingShot, getFocusedStoryboardShot, getStoryboardGridOrder, mergeAnchorRef } from './scenes.ts';
import { getShotsOutOfSync, openShotSheet } from './scriptSync.ts';
import { resolveShotEffectiveAspectRatio } from './prompts/shotPromptText.ts';
import { aspectRatioToCss } from './prompts/style.ts';

export const focusFilmingShot = (shot: ShotPrompt) => setFilmingFocusShot(shot.shot);

/** Storyboard tile click: plain = focus; Ctrl/⌘ = toggle in the merge selection; Shift = range from the anchor. */
export const handleStoryboardTileClick = (shot: ShotPrompt, event: React.MouseEvent<HTMLButtonElement>) => {
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const storyboardGridOrder = getStoryboardGridOrder();
    const toggle = event.ctrlKey || event.metaKey;
    if (!toggle && !event.shiftKey) {
        setMergeSelection([]);
        mergeAnchorRef.current = shot.shot;
        openShotSheet(shot.shot);
        return;
    }
    event.preventDefault();
    const current = focusedStoryboardShot?.shot ?? null;
    if (event.shiftKey) {
        const order = storyboardGridOrder.map((entry) => entry.shot);
        const anchor = mergeAnchorRef.current ?? current ?? shot.shot;
        const from = order.indexOf(anchor);
        const to = order.indexOf(shot.shot);
        if (from >= 0 && to >= 0) {
            const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
            setMergeSelection((prev) => Array.from(new Set([...(toggle ? prev : []), ...range])));
        }
    } else {
        setMergeSelection((prev) => {
            // Starting a selection includes the shot you were on.
            const base = prev.length === 0 && current !== null && current !== shot.shot ? [current] : prev;
            return base.includes(shot.shot) ? base.filter((n) => n !== shot.shot) : [...base, shot.shot];
        });
        mergeAnchorRef.current = shot.shot;
    }
    setStoryboardFocusShot(shot.shot);
};

/** What a tile shows. Only plain values and the shot itself, so an edit of one shot leaves the other tiles alone. */
export const storyboardTileProps = (shot: ShotPrompt) => {
    const { shotSheetOpen, mergeSelection } = hub.get();
    const focusedStoryboardShot = getFocusedStoryboardShot();
    const shotsOutOfSync = getShotsOutOfSync();
    return {
        shot, label: formatShotLabel(shot), mode: 'storyboard' as const,
        active: shotSheetOpen && focusedStoryboardShot?.shot === shot.shot,
        selected: mergeSelection.includes(shot.shot),
        outOfSync: shotsOutOfSync.has(shot.shot) ? 'Out of sync' : undefined,
        aspect: aspectRatioToCss(resolveShotEffectiveAspectRatio(shot)),
        onSelect: handleStoryboardTileClick,
    };
};

export const filmingTileProps = (shot: ShotPrompt) => {
    const focusedFilmingShot = getFocusedFilmingShot();
    const shotsOutOfSync = getShotsOutOfSync();
    return {
        shot, label: formatShotLabel(shot), mode: 'filming' as const,
        active: focusedFilmingShot?.shot === shot.shot,
        outOfSync: shotsOutOfSync.has(shot.shot) ? 'Updated' : undefined,
        aspect: aspectRatioToCss(resolveShotEffectiveAspectRatio(shot)),
        onSelect: focusFilmingShot,
    };
};
