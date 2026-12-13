import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repointReviewShots, repointStageShots } from './mergedShotReferences.ts';
import type { ReviewData, SetDesignState } from '../types';

const review = (): ReviewData => ({
    reviewSets: [], variants: [], comments: [], decisions: [], tasks: [],
    shotAnnotations: [
        { id: 'a', shotNumber: 3, assetType: 'image', assetLabel: 'Frame', createdAt: 'x' },
        { id: 'b', shotNumber: 4, assetType: 'image', assetLabel: 'Frame', createdAt: 'x' },
    ],
    shotTasks: [{ id: 't', requestId: 'r', shotNumber: 5, status: 'open', createdAt: 'x' }],
});

test('merging shots moves the removed shots\' review notes and tasks to the shot that stays (review 6, L12)', () => {
    const next = repointReviewShots(review(), [4, 5], 3);
    assert.deepEqual(next.shotAnnotations!.map((entry) => entry.shotNumber), [3, 3]);
    assert.deepEqual(next.shotTasks!.map((entry) => entry.shotNumber), [3]);
    const untouched = review();
    assert.equal(repointReviewShots(untouched, [9], 3), untouched, 'no change keeps the same object');
});

test('merging shots repoints Shot Designer links but leaves snapshots alone (review 6, L12)', () => {
    const setDesign = { assets: [], stage: { shots: [{ id: 's1', storyboardShot: 4 }, { id: 's2', storyboardShot: 7 }, { id: 's3' }], snapshots: [{ shots: [{ storyboardShot: 4 }] }] } } as unknown as SetDesignState;
    const next = repointStageShots(setDesign, [4], 2) as unknown as { stage: { shots: Array<{ storyboardShot?: number }>; snapshots: Array<{ shots: Array<{ storyboardShot: number }> }> } };
    assert.deepEqual(next.stage.shots.map((shot) => shot.storyboardShot), [2, 7, undefined]);
    assert.equal(next.stage.snapshots[0].shots[0].storyboardShot, 4);
    assert.equal(repointStageShots(setDesign, [9], 2), setDesign);
    assert.equal(repointStageShots(null, [4], 2), null);
});
