import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryLiveShotState, carryShotActivityFlags, filmingResultHolder } from './shotActivityFlags.ts';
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
