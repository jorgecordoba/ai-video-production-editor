import type { ReviewData, SetDesignState } from '../types';

/**
 * After a merge, project data outside the shot list that named a removed shot points at the
 * shot that survived (review 6, L12): review annotations and shot tasks, and Shot Designer /
 * Scene Map links (`setDesign.stage.shots[].storyboardShot`). Otherwise the notes drop out of
 * view, and a new shot that later gets one of those numbers would inherit them. Set Design
 * snapshots are history and stay as they were. Returns the same object when nothing changed.
 */
export const repointReviewShots = (data: ReviewData, removed: number[], keep: number): ReviewData => {
    const gone = new Set(removed);
    let changed = false;
    const move = <T extends { shotNumber: number }>(entries: T[] | undefined) =>
        entries?.map((entry) => (gone.has(entry.shotNumber) ? ((changed = true), { ...entry, shotNumber: keep }) : entry));
    const shotAnnotations = move(data.shotAnnotations);
    const shotTasks = move(data.shotTasks);
    return changed ? { ...data, shotAnnotations, shotTasks } : data;
};

type StageShotLink = { storyboardShot?: number | null };

export const repointStageShots = <T extends SetDesignState | null>(setDesign: T, removed: number[], keep: number): T => {
    const stage = (setDesign as { stage?: { shots?: StageShotLink[] } } | null)?.stage;
    if (!setDesign || !stage || !Array.isArray(stage.shots)) return setDesign;
    const gone = new Set(removed);
    if (!stage.shots.some((shot) => typeof shot?.storyboardShot === 'number' && gone.has(shot.storyboardShot))) return setDesign;
    const shots = stage.shots.map((shot) => (typeof shot?.storyboardShot === 'number' && gone.has(shot.storyboardShot) ? { ...shot, storyboardShot: keep } : shot));
    return { ...setDesign, stage: { ...stage, shots } } as T;
};
