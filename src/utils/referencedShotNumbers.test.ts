import { test } from 'node:test';
import assert from 'node:assert/strict';
import { highestReferencedShotNumber } from './referencedShotNumbers.ts';

test('numbers still referenced outside the shot list count for the high-water mark (review 5, R5-6)', () => {
    const reviewData = { shotTasks: [{ id: 't', shotNumber: 10 }], shotAnnotations: [{ shotNumber: 4 }] };
    const sceneWall = { scenes: [{ linkedStoryboardShotNumbers: [3, 12] }] };
    const setDesign = { snapshots: [{ provenance: { sourceShot: 7 } }] };
    assert.equal(highestReferencedShotNumber(reviewData), 10);
    assert.equal(highestReferencedShotNumber(reviewData, sceneWall, setDesign), 12);
    assert.equal(highestReferencedShotNumber({ multiFrameShotNumbers: [null, 15] }), 15);
});

test('ignores what is not a shot number', () => {
    assert.equal(highestReferencedShotNumber(null, undefined, 'x', 5), 0);
    assert.equal(highestReferencedShotNumber({ shot: '9', shotNumber: 2.5, sourceShot: -1, other: 50 }), 0);
    assert.equal(highestReferencedShotNumber({ shotNumber: 10_000_000 }), 0, 'absurd values do not push numbering far away');
    const loop: Record<string, unknown> = { shotNumber: 3 };
    loop.self = loop;
    assert.equal(highestReferencedShotNumber(loop), 3, 'a cycle ends at the depth limit');
});

test('counts Scene Map storyboardShot, Scene Wall linkedShotNumber and story bible asset links (review 6, L11)', () => {
    assert.equal(highestReferencedShotNumber({ scenes: [{ stage: { shots: [{ storyboardShot: 21 }, { storyboardShot: null }] } }] }), 21);
    assert.equal(highestReferencedShotNumber({ shotCards: [{ linkedShotNumber: 17 }] }), 17);
    assert.equal(highestReferencedShotNumber({ assets: [{ linkedShotNumbers: [4, 19] }] }), 19);
});
