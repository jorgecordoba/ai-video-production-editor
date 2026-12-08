import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deleteShots, insertShotAfter, moveShotToScene, moveShotWithinScene, relabelScenes, scenePosition } from './shotEditing.ts';

type S = { shot: number; sceneNumber?: number; sceneShotNumber?: number; shotLabel?: string; multiFrameShotNumbers?: Array<number | null>; tag?: string };

/** Scene 1: shots 1,2,3; scene 2: shots 4,5; one shot without a scene (6). Shot 4 has a frame. */
const base = (): S[] => [
    { shot: 1, sceneNumber: 1, sceneShotNumber: 1, shotLabel: '1.1' },
    { shot: 2, sceneNumber: 1, sceneShotNumber: 2, shotLabel: '1.2' },
    { shot: 3, sceneNumber: 1, sceneShotNumber: 3, shotLabel: '1.3', multiFrameShotNumbers: [2, null, 4] },
    { shot: 4, sceneNumber: 2, sceneShotNumber: 1, shotLabel: '2.1', tag: 'has-frame' },
    { shot: 5, sceneNumber: 2, sceneShotNumber: 2, shotLabel: '2.2' },
    { shot: 6 },
];

const view = (shots: S[]) => shots.map((s) => `${s.shot}:${s.shotLabel ?? '-'}`).join(' ');

test('delete keeps every internal number and relabels only the scene it touched', () => {
    const next = deleteShots(base(), [2]);
    assert.equal(view(next), '1:1.1 3:1.2 4:2.1 5:2.2 6:-');
    assert.deepEqual(next.find((s) => s.shot === 3)?.multiFrameShotNumbers, [null, null, 4], 'Kling slot pointing at the deleted shot is emptied');
    assert.equal(next.find((s) => s.shot === 4)?.tag, 'has-frame', 'other shots keep their data');
});

test('delete of an unknown shot changes nothing', () => {
    const shots = base();
    assert.equal(deleteShots(shots, [99]), shots);
});

test('move to another scene goes to its end and relabels both scenes', () => {
    const next = moveShotToScene(base(), 1, 2);
    assert.equal(view(next), '2:1.1 3:1.2 4:2.1 5:2.2 1:2.3 6:-');
    assert.equal(next.find((s) => s.shot === 1)?.sceneNumber, 2);
});

test('move a shot without a scene into one, and out again', () => {
    const into = moveShotToScene(base(), 6, 1);
    assert.equal(view(into), '1:1.1 2:1.2 3:1.3 6:1.4 4:2.1 5:2.2');
    const out = moveShotToScene(into, 2, null);
    assert.equal(view(out), '1:1.1 3:1.2 6:1.3 4:2.1 5:2.2 2:-');
});

test('move to a scene with legacy positions (no sceneShotNumber) still lands last', () => {
    const shots: S[] = [{ shot: 10, sceneNumber: 3 }, { shot: 11, sceneNumber: 3 }, { shot: 1, sceneNumber: 1, sceneShotNumber: 1 }];
    assert.equal(view(moveShotToScene(shots, 1, 3)), '10:3.1 11:3.2 1:3.3');
});

test('move earlier / later swaps with the neighbour in the scene, not across scenes', () => {
    assert.equal(view(moveShotWithinScene(base(), 3, -1)), '1:1.1 3:1.2 2:1.3 4:2.1 5:2.2 6:-');
    assert.equal(view(moveShotWithinScene(base(), 1, 1)), '2:1.1 1:1.2 3:1.3 4:2.1 5:2.2 6:-');
    const shots = base();
    assert.equal(moveShotWithinScene(shots, 3, 1), shots, 'last of its scene: no move into scene 2');
    assert.equal(moveShotWithinScene(shots, 6, -1), shots, 'no scene: nothing to reorder');
});

test('scenePosition tells the menu what is possible', () => {
    assert.deepEqual(scenePosition(base(), 1), { index: 0, count: 3 });
    assert.deepEqual(scenePosition(base(), 5), { index: 1, count: 2 });
    assert.equal(scenePosition(base(), 6), null);
});

test('insert after a shot: new number at the end, same scene, nobody renumbered', () => {
    const { shots, shotNumber } = insertShotAfter(base(), { shot: 0, tag: 'new' }, 1);
    assert.equal(shotNumber, 7);
    assert.equal(view(shots), '1:1.1 7:1.2 2:1.3 3:1.4 4:2.1 5:2.2 6:-');
    assert.deepEqual(shots.map((s) => s.shot).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7]);
});

test('insert after the last shot of a scene and after a shot without a scene', () => {
    assert.equal(view(insertShotAfter(base(), { shot: 0 }, 5).shots), '1:1.1 2:1.2 3:1.3 4:2.1 5:2.2 7:2.3 6:-');
    assert.equal(view(insertShotAfter(base(), { shot: 0 }, 6).shots), '1:1.1 2:1.2 3:1.3 4:2.1 5:2.2 6:- 7:-');
});

test('relabel fixes gaps and duplicates left by older projects', () => {
    const shots: S[] = [{ shot: 1, sceneNumber: 1, sceneShotNumber: 4 }, { shot: 2, sceneNumber: 1, sceneShotNumber: 4 }, { shot: 3, sceneNumber: 1, sceneShotNumber: 9 }];
    assert.equal(view(relabelScenes(shots, [1])), '1:1.1 2:1.2 3:1.3');
});
