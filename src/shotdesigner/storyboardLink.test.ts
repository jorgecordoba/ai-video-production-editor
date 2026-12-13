import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureHost } from './planModel.ts';
import { runBlockingCommand } from './commands.ts';
import { syncStoryboard } from './storyboardLink.ts';
import { reissueRetiredShotNumbers } from '../utils/shotEditing.ts';
import type { ShotPrompt } from '../types';

const stageWithCameras = () => {
  let host: unknown = ensureHost(null);
  for (const [name, params] of [
    ['character.add', { name: 'Anna', x: -1, z: 0, yawDeg: -90 }],
    ['camera.add', { x: 0, z: 4, aimAt: 'Anna', focalLengthMm: 50 }],
    ['camera.add', { x: 0, z: 6, yawDeg: 0, focalLengthMm: 24 }],
  ] as const) {
    host = runBlockingCommand(host as never, name, params as never).host;
  }
  return ensureHost(host as never).stage;
};

test('Scene Map "send to storyboard" numbers new shots above every number ever used (review #14)', () => {
  // Shots 1–2 exist; shot 3 was deleted earlier, so 3 must not be reused.
  const shots: ShotPrompt[] = [1, 2].map((shot) => ({ shot, prompt: '', description: '', characters: [], environment: null }));
  const out = syncStoryboard(stageWithCameras(), shots, { highestEver: 3 });
  assert.deepEqual(out.links.map((link) => link.storyboardShot), [4, 5]);
  assert.deepEqual(out.shotPrompts.map((shot) => shot.shot), [1, 2, 4, 5]);
  // The App safety net keeps these numbers, so the Scene Map links stay valid.
  assert.equal(reissueRetiredShotNumbers(shots, out.shotPrompts, 3), out.shotPrompts);
});

test('reissueRetiredShotNumbers gives the same result when React runs the updater twice', () => {
  const prev: ShotPrompt[] = [{ shot: 1, prompt: '', description: '', characters: [], environment: null }];
  const next = [...prev, { ...prev[0], shot: 2 }];
  const highestBefore = 2; // shot 2 was deleted earlier
  const first = reissueRetiredShotNumbers(prev, next, highestBefore);
  const second = reissueRetiredShotNumbers(prev, next, highestBefore);
  assert.deepEqual(first.map((shot) => shot.shot), [1, 3]);
  assert.deepEqual(second.map((shot) => shot.shot), [1, 3]);
});

test('re-sync replaces the camera note, including the German one written by older versions', () => {
  let host: unknown = ensureHost(null);
  for (const [name, params] of [
    ['character.add', { name: 'Anna', x: -1, z: 0, yawDeg: -90 }],
    ['camera.add', { x: 0, z: 4, aimAt: 'Anna', focalLengthMm: 50 }],
  ] as const) {
    host = runBlockingCommand(host as never, name, params as never).host;
  }
  const stage0 = ensureHost(host as never).stage;
  const shotId = stage0.shots[0].id;
  host = runBlockingCommand(host as never, 'shot.link', { id: shotId, storyboardShot: 1 } as never).host;
  const stage = ensureHost(host as never).stage;
  const legacy: ShotPrompt[] = [{ shot: 1, prompt: '', description: '', characters: [], environment: null, analysisNotes: ['Kameraplan: 1A – old note', 'keep me'] }];
  const out = syncStoryboard(stage, legacy, {});
  const notes = out.shotPrompts.find((shot) => shot.shot === 1)?.analysisNotes || [];
  assert.equal(notes.filter((note) => note.startsWith('Kameraplan:')).length, 0, 'old German note removed');
  assert.equal(notes.filter((note) => note.startsWith('Scene Map:')).length, 1, 'one new note');
  assert.ok(notes.includes('keep me'));
  const again = syncStoryboard(stage, out.shotPrompts, {});
  assert.equal((again.shotPrompts.find((shot) => shot.shot === 1)?.analysisNotes || []).filter((note) => note.startsWith('Scene Map:')).length, 1, 'no duplicate on re-sync');
});
