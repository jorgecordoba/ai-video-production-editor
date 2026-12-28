import test from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessApp } from '../../tests/support/headless-app.mjs';
import type { ShotPrompt } from '../types.ts';

const { session, store } = await startHeadlessApp({ session: 'project/session.ts', store: 'state/store.ts' });
const texts = () => session.projectStore.now().shotPrompts.map((shot: ShotPrompt) => `${shot.prompt}/${shot.motionPrompt ?? ''}`);
const change = (number: number, more: Partial<ShotPrompt>) => (shots: ShotPrompt[]) => shots.map((shot) => (shot.shot === number ? { ...shot, ...more } : shot));
/** A video prompt being typed, not in the project yet. */
const type = (motionPrompt: string) => store.keepDraft({}, () => session.setShotPrompts(change(1, { motionPrompt })));

test('every way of changing the shots keeps a text that is being typed (#114)', () => {
  session.resetShotPrompts([{ shot: 1, prompt: 'A' }, { shot: 2, prompt: 'B' }] as ShotPrompt[]);
  type('one');
  session.setShotPrompts(change(2, { prompt: 'B2' }));
  assert.deepEqual(texts(), ['A/one', 'B2/']);
  type('two');
  session.setShotPromptsWithoutHistory(change(2, { prompt: 'B3' }));
  assert.deepEqual(texts(), ['A/two', 'B3/']);
  type('three');
  session.setShotPromptsInWholeHistory(change(2, { prompt: 'B4' }));
  assert.deepEqual(texts(), ['A/three', 'B4/']);
  type('four');
  session.undoProject('project-hub' as never);
  assert.deepEqual(texts(), ['A/three', 'B4/'], 'Undo takes back what was typed last');
  session.redoProject('project-hub' as never);
  assert.deepEqual(texts(), ['A/four', 'B4/']);
  type('five');
  session.resetShotPrompts([{ shot: 1, prompt: 'Another project' }] as ShotPrompt[]);
  assert.deepEqual(texts(), ['Another project/']);
});

test('Undo takes back the last change, not the text typed before it in another part (#114)', () => {
  session.resetShotPrompts([{ shot: 1, prompt: 'A' }] as ShotPrompt[]);
  session.resetReferences([]);
  type('typed first');
  session.setReferences([{ id: 'r1', name: 'Marta' }] as never);
  session.undoProject('project-hub' as never);
  assert.deepEqual([texts(), session.projectStore.now().references.length], [['A/typed first'], 0]);
});
