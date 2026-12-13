/**
 * The highest storyboard shot number still referenced by project data outside the shot list
 * (review 5, R5-6): review tasks and annotations, Scene Wall and Scene Map links, Set Design,
 * Burst Frame provenance. A project saved without `projectHub.lastShotNumber` (older or upstream
 * projects) whose last shots were deleted would otherwise reissue those numbers, and a new shot
 * would inherit the old shot's review notes and links.
 *
 * It reads the fields that name shot numbers (`shotNumber`, `sourceShot`, a numeric `shot`, Scene Map
 * `storyboardShot`, Scene Wall `linkedShotNumber`, and arrays named `…ShotNumbers` such as the story
 * bible's `extraAssets[].linkedShotNumbers`; review 6, L11). Counting a number that is not really a storyboard shot only skips
 * some numbers, which is harmless; reissuing one is not. Bounded in depth and size.
 */
const SINGLE_KEYS = new Set(['shot', 'shotNumber', 'sourceShot', 'storyboardShot', 'linkedShotNumber']);
const MAX_SHOT_NUMBER = 100_000;
const MAX_DEPTH = 12;
const MAX_NODES = 200_000;

const asShotNumber = (value: unknown) =>
    (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_SHOT_NUMBER ? value : 0);

export const highestReferencedShotNumber = (...sources: unknown[]): number => {
    let highest = 0;
    let nodes = 0;
    const visit = (value: unknown, depth: number) => {
        if (value === null || typeof value !== 'object' || depth > MAX_DEPTH || nodes > MAX_NODES) return;
        nodes += 1;
        if (Array.isArray(value)) {
            for (const item of value) visit(item, depth + 1);
            return;
        }
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
            if (SINGLE_KEYS.has(key)) highest = Math.max(highest, asShotNumber(child));
            else if (key.endsWith('ShotNumbers') && Array.isArray(child)) for (const item of child) highest = Math.max(highest, asShotNumber(item));
            if (child !== null && typeof child === 'object') visit(child, depth + 1);
        }
    };
    for (const source of sources) visit(source, 0);
    return highest;
};
