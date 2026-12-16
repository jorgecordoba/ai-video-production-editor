import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShotPrompt } from '../types.ts';
import { passageOf, sceneUnits } from './scriptPassages.ts';
import { groupByScene, shotMatches, summarizeScene } from './sceneOverview.ts';

const units = sceneUnits('EXT. PIER - NIGHT\n\nMara walks along the pier in the rain.\n\nMARA\nHe said he would be here at nine.');
const shot = (value: Partial<ShotPrompt>) => ({ shot: 1, prompt: '', characters: [], ...value } as ShotPrompt);

test('#49 filters: no image, no video, no script', () => {
    const linked = shot({ imageUrl: 'a.png', scriptPassages: [passageOf(units[0])] });
    assert.deepEqual((['all', 'no-image', 'no-video', 'no-script'] as const).map((filter) => shotMatches(linked, filter, units)), [true, false, true, false]);
    assert.equal(shotMatches(shot({}), 'no-script', units), true);
    assert.equal(shotMatches(shot({ scriptPassages: [] }), 'no-script', units), true);
    assert.equal(shotMatches(shot({ scriptPassages: [{ text: 'A dragon lands on the roof of the castle.' }] }), 'no-script', units), true, 'its line is gone');
    assert.equal(shotMatches(linked, 'no-script', undefined), true, 'its scene has no script');
});

test('#49 a scene is summed up from its script and shots', () => {
    const scene = summarizeScene(units, [shot({ characters: ['Mara Ellison'], imageUrl: 'a.png', videoUrl: 'a.mp4', scriptPassages: [passageOf(units[0])] }), shot({ shot: 2 })]);
    assert.equal(scene.summary, 'Mara walks along the pier in the rain.');
    assert.deepEqual(scene.cast, ['Mara Ellison']);
    assert.deepEqual([scene.shots, scene.frames, scene.videos], [2, 1, 1]);
    assert.deepEqual(scene.covered, { done: 1, total: 2 });
    assert.equal(summarizeScene(units, [shot({})]).covered, null);
    assert.deepEqual(summarizeScene([], []), { summary: '', cast: [], thumbs: [], shots: 0, frames: 0, videos: 0, covered: null });
});

test('#49 shots grouped by scene, the ones without a scene last', () => {
    const groups = groupByScene([shot({ shot: 1 }), shot({ shot: 2, sceneNumber: 2 }), shot({ shot: 3, sceneNumber: 1 }), shot({ shot: 4, sceneNumber: 2 })]);
    assert.deepEqual(groups.map((group) => [group.sceneNumber, group.shots.map((entry) => entry.shot)]), [[1, [3]], [2, [2, 4]], [null, [1]]]);
});
