import type { ReviewData } from '../types';

/**
 * After a merge, project data outside the shot list that named a removed shot points at the
 * shot that survived (review 6, L12): review annotations and shot tasks. Otherwise the notes drop
 * out of view, and a new shot that later gets one of those numbers would inherit them. Returns
 * the same object when nothing changed.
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
