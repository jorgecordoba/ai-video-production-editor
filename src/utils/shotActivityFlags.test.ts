import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryLiveShotState, carryShotActivityFlags, filmingResultHolder, keepWorkingShots } from './shotActivityFlags.ts';
import type { ShotPrompt } from '../types';

const shot = (n: number, extra: Partial<ShotPrompt> = {}) => ({ shot: n, prompt: 'p', description: 'p', characters: [], environment: null, ...extra }) as ShotPrompt;

test('undo keeps the activity flags of the shots on screen (review 6, M4)', () => {
  // Filming started after the state being restored: Undo must not re-enable Film.
  const restored = carryShotActivityFlags([shot(1, { isFilming: true, prompt: 'new' })], [shot(1, { prompt: 'old' })]);
  assert.equal(restored[0].isFilming, true);
  assert.equal(restored[0].prompt, 'old');
  // A state saved while filming ran, restored after it ended: no stuck "Filming in progress".
  const after = carryShotActivityFlags([shot(1)], [shot(1, { isFilming: true, isGenerating: true })]);
  assert.equal('isFilming' in after[0], false);
  assert.equal('isGenerating' in after[0], false);
  // A shot only the restored state has (undoing a delete) runs nothing.
  assert.equal(carryShotActivityFlags([], [shot(2, { isUpscalingDraft: true })])[0].isUpscalingDraft, undefined);
  const same = [shot(3)];
  assert.equal(carryShotActivityFlags([shot(3)], same), same, 'unchanged lists are returned as is');
  const task = { taskId: 't', kind: 'video' as const, label: 'x', startedAt: 'now' };
  const both = carryLiveShotState([shot(1, { isFilming: true, runwayPendingTasks: [task] })], [shot(1)]);
  assert.equal(both[0].isFilming, true);
  assert.deepEqual(both[0].runwayPendingTasks, [task]);
});

test('a filming result goes to the shot holding its task, else its shot, else nowhere (review 6, M4)', () => {
  const task = { taskId: 't1', kind: 'video' as const, label: 'x', startedAt: 'now' };
  assert.equal(filmingResultHolder([shot(4, { runwayPendingTasks: [task] })], 2, ['t1']), 4, 'merged into shot 4 meanwhile');
  assert.equal(filmingResultHolder([shot(2)], 2, []), 2);
  assert.equal(filmingResultHolder([shot(3)], 2, []), null);
});

test('redoing a delete keeps a shot that films now; one that does nothing goes (#42 review)', () => {
  // Delete 2 and 3, undo, film 2, redo: 2 stays (still filming), 3 goes.
  const now = [shot(1), shot(2, { isFilming: true }), shot(3)];
  const redone = carryLiveShotState(now, [shot(1)]);
  assert.deepEqual(redone.map((entry) => [entry.shot, Boolean(entry.isFilming)]), [[1, false], [2, true]]);
  assert.deepEqual(keepWorkingShots([shot(5, { isGenerating: true })], [shot(4), shot(6)]).map((entry) => entry.shot), [4, 5, 6], 'kept in shot-number order');
  const same = [shot(1)];
  assert.equal(keepWorkingShots([shot(1), shot(2)], same), same, 'nothing running: the restored list as is');
});

test('a shot kept by undo/redo gets a unique label again (#42 review)', () => {
  const scene = (n: number, position: number, extra: Partial<ShotPrompt> = {}) => shot(n, { sceneNumber: 1, sceneShotNumber: position, shotLabel: `1.${position}`, ...extra });
  // Delete 2 (3 became 1.2), undo, film 2, redo: 2 stays and 3 is 1.3 again.
  const now = [scene(1, 1), scene(2, 2, { isFilming: true }), scene(3, 3)];
  const redone = carryLiveShotState(now, [scene(1, 1), scene(3, 2)]);
  assert.deepEqual(redone.map((entry) => `${entry.shot}:${entry.shotLabel}`), ['1:1.1', '2:1.2', '3:1.3']);
});

test('the Relight/Inpaint count carries through undo as it is now (#42 review)', () => {
  assert.equal(carryShotActivityFlags([shot(1, { retouching: 2 })], [shot(1)])[0].retouching, 2, 'two edits running: both still counted');
  assert.equal('retouching' in carryShotActivityFlags([shot(1)], [shot(1, { retouching: 1 })])[0], false);
});
