import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repointReviewShots } from './mergedShotReferences.ts';
import type { ReviewData } from '../types';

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
