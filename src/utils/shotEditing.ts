import type { ShotPrompt } from '../types';
import { screenOrder } from './shotOrder.ts';

/**
 * Structural edits to the shot list (delete, move to another scene, move inside a scene,
 * insert). The internal shot number (`shot.shot`) never changes: frames on disk, review notes,
 * Scene Wall links and Kling multi-frame slots all point at it. What changes is the position
 * inside the scene (`sceneShotNumber`) and the visible label ("3.2"), recomputed for every
 * scene an edit touches. The returned list is in screen order (scene, then position).
 */

type Shot = Pick<ShotPrompt, 'shot' | 'sceneNumber' | 'sceneShotNumber' | 'shotLabel' | 'multiFrameShotNumbers'>;

const sceneOf = (shot: Shot): number | null => (Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null);

/** Renumber positions 1..n and labels "scene.n" inside the given scenes, keeping their current order. */
export const relabelScenes = <T extends Shot>(shots: T[], sceneNumbers: Iterable<number | null>): T[] => {
    const scenes = new Set<number>();
    for (const scene of sceneNumbers) if (scene !== null && Number.isFinite(scene)) scenes.add(Number(scene));
    const ordered = screenOrder(shots);
    const counters = new Map<number, number>();
    return ordered.map((shot) => {
        const scene = sceneOf(shot);
        if (scene === null || !scenes.has(scene)) return shot;
        const position = (counters.get(scene) || 0) + 1;
        counters.set(scene, position);
        if (shot.sceneShotNumber === position && shot.shotLabel === `${scene}.${position}`) return shot;
        return { ...shot, sceneShotNumber: position, shotLabel: `${scene}.${position}` };
    });
};

/** The next free internal number. */
export const nextShotNumber = (shots: Shot[]) => shots.reduce((max, shot) => Math.max(max, shot.shot), 0) + 1;

/** Remove shots; Kling multi-frame slots that pointed at them are emptied. */
export const deleteShots = <T extends Shot>(shots: T[], shotNumbers: number[]): T[] => {
    const removed = new Set(shotNumbers);
    const gone = shots.filter((shot) => removed.has(shot.shot));
    if (gone.length === 0) return shots;
    const kept = shots
        .filter((shot) => !removed.has(shot.shot))
        .map((shot) => (shot.multiFrameShotNumbers?.some((value) => value !== null && removed.has(value))
            ? { ...shot, multiFrameShotNumbers: shot.multiFrameShotNumbers.map((value) => (value !== null && removed.has(value) ? null : value)) }
            : shot));
    return relabelScenes(kept, gone.map(sceneOf));
};

/** Move a shot to the end of another scene (null = no scene). */
export const moveShotToScene = <T extends Shot>(shots: T[], shotNumber: number, targetScene: number | null): T[] => {
    const shot = shots.find((entry) => entry.shot === shotNumber);
    if (!shot) return shots;
    const fromScene = sceneOf(shot);
    if (fromScene === targetScene) return shots;
    // Make the target's positions 1..n first, so "the end" is well defined.
    const normalised = relabelScenes(shots.filter((entry) => entry.shot !== shotNumber), [targetScene]);
    const lastPosition = normalised.filter((entry) => sceneOf(entry) === targetScene).length;
    const moved = [...normalised, shot].map((entry) => (entry.shot !== shotNumber ? entry : targetScene === null
        ? { ...entry, sceneNumber: undefined, sceneShotNumber: undefined, shotLabel: undefined }
        : { ...entry, sceneNumber: targetScene, sceneShotNumber: lastPosition + 1, shotLabel: undefined }));
    return relabelScenes(moved, [fromScene, targetScene]);
};

/** Swap a shot with its neighbour inside the same scene. Shots without a scene cannot be moved. */
export const moveShotWithinScene = <T extends Shot>(shots: T[], shotNumber: number, direction: -1 | 1): T[] => {
    const shot = shots.find((entry) => entry.shot === shotNumber);
    const scene = shot ? sceneOf(shot) : null;
    if (!shot || scene === null) return shots;
    // Positions may have gaps or duplicates (older projects): make them 1..n first.
    const normalised = relabelScenes(shots, [scene]);
    const inScene = normalised.filter((entry) => sceneOf(entry) === scene);
    const index = inScene.findIndex((entry) => entry.shot === shotNumber);
    const neighbour = inScene[index + direction];
    if (!neighbour) return shots;
    const a = inScene[index].sceneShotNumber;
    const b = neighbour.sceneShotNumber;
    const swapped = normalised.map((entry) => (entry.shot === shotNumber
        ? { ...entry, sceneShotNumber: b }
        : entry.shot === neighbour.shot ? { ...entry, sceneShotNumber: a } : entry));
    return relabelScenes(swapped, [scene]);
};

/** Where a shot sits inside its scene, for enabling "earlier" / "later". */
export const scenePosition = (shots: Shot[], shotNumber: number): { index: number; count: number } | null => {
    const shot = shots.find((entry) => entry.shot === shotNumber);
    const scene = shot ? sceneOf(shot) : null;
    if (!shot || scene === null) return null;
    const inScene = screenOrder(shots.filter((entry) => sceneOf(entry) === scene));
    return { index: inScene.findIndex((entry) => entry.shot === shotNumber), count: inScene.length };
};

/**
 * Insert a new shot right after `afterShotNumber` (same scene), or at the end when it is null.
 * The new shot gets the next free number; no other shot is renumbered.
 */
export const insertShotAfter = <T extends Shot>(shots: T[], newShot: T, afterShotNumber: number | null): { shots: T[]; shotNumber: number } => {
    const shotNumber = nextShotNumber(shots);
    const after = afterShotNumber === null ? null : shots.find((entry) => entry.shot === afterShotNumber) ?? null;
    const scene = after ? sceneOf(after) : sceneOf(newShot);
    if (scene === null) {
        const inserted = { ...newShot, shot: shotNumber, sceneNumber: undefined, sceneShotNumber: undefined, shotLabel: undefined };
        return { shots: screenOrder([...shots, inserted]), shotNumber };
    }
    const normalised = relabelScenes(shots, [scene]);
    const afterPosition = after
        ? Number(normalised.find((entry) => entry.shot === after.shot)?.sceneShotNumber ?? 0)
        : normalised.filter((entry) => sceneOf(entry) === scene).length;
    // Half a step after the anchor, then relabel turns it into a whole position.
    const inserted = { ...newShot, shot: shotNumber, sceneNumber: scene, sceneShotNumber: afterPosition + 0.5, shotLabel: undefined };
    return { shots: relabelScenes([...normalised, inserted], [scene]), shotNumber };
};
