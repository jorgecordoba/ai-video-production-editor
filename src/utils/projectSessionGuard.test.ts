/**
 * Review 4, #16: work that finishes after another project was opened must not be applied (by shot
 * number) to the project that is open now. Only the pending tasks it adds are recorded, in the
 * replaced project's task journal.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { lateShotUpdate, lateVideoTaskUpdate, replacedProject, unionTaskJournals, jobEventTarget, wasJobDelivered } from './projectSessionGuard.ts';
import { addRunwayPendingTask, deliverRunwayResult, removeRunwayPendingTask, withPendingTask, withoutPendingTask } from './runwayPendingTasks.ts';
import type { RunwayPendingTask, ShotPrompt } from '../types';

const task = (taskId: string): RunwayPendingTask => ({ taskId, kind: 'video', label: 'Seedance', startedAt: '2026-12-12T10:00:00Z', duration: 5 });
const shot = (n: number, extra: Partial<ShotPrompt> = {}): ShotPrompt => ({ shot: n, prompt: `A shot ${n}`, ...extra } as ShotPrompt);

test('a task accepted after the switch is recorded in the replaced project, on its shot', () => {
  const projectA = replacedProject('/A', [shot(3, { runwayPendingTasks: [task('old')] })], []);
  const journal = lateShotUpdate(projectA, (prev) => addRunwayPendingTask(prev, 3, task('late')));
  assert.deepEqual(journal?.shots.map((entry) => [entry.shot, entry.tasks.map((t) => t.taskId)]), [[3, ['old', 'late']]]);
});

test('late deliveries, removals and edits change nothing: the task stays to be collected', () => {
  const projectA = replacedProject('/A', [shot(3, { runwayPendingTasks: [task('t1')] })], [task('v1')]);
  assert.equal(lateShotUpdate(projectA, (prev) => removeRunwayPendingTask(prev, 't1')), null);
  assert.equal(lateShotUpdate(projectA, (prev) => deliverRunwayResult(prev, 't1', 3, (s) => ({ ...s, videoUrl: 'file:///take.mp4' })).shots), null);
  assert.equal(lateShotUpdate(projectA, (prev) => prev.map((s) => ({ ...s, prompt: 'edited' }))), null);
  assert.equal(lateVideoTaskUpdate(projectA, (prev) => withoutPendingTask(prev, 'v1')), null);
});

test('a late Video workspace task is recorded in the replaced project\'s video list', () => {
  const projectA = replacedProject('/A', [], [task('v1')]);
  const journal = lateVideoTaskUpdate(projectA, (prev) => withPendingTask(prev, task('v2')));
  assert.deepEqual(journal?.video.map((t) => t.taskId), ['v1', 'v2']);
});

test('union keeps each task once and adds shots that had none', () => {
  const merged = unionTaskJournals(
    { version: 1, shots: [{ shot: 1, tasks: [task('a')] }], video: [task('v')] },
    { version: 1, shots: [{ shot: 1, tasks: [task('a'), task('b')] }, { shot: 4, tasks: [task('c')] }], video: [task('v'), task('a')] },
  );
  assert.deepEqual(merged.shots.map((entry) => [entry.shot, entry.tasks.map((t) => t.taskId)]), [[1, ['a', 'b']], [4, ['c']]]);
  assert.deepEqual(merged.video.map((t) => t.taskId), ['v']);
});

test('a provider job event goes to the project it was started in, or the open one when that is the same project again (#35 review)', () => {
  const left = new Map([[0, { folderPath: '/p/A' }], [1, { folderPath: '/p/B' }], [3, { folderPath: null }]]);
  assert.equal(jobEventTarget(undefined, 2, left, '/p/A'), 'open', 'no scope: the open project');
  assert.equal(jobEventTarget(2, 2, left, '/p/A'), 'open');
  assert.equal(jobEventTarget(1, 2, left, '/p/A'), 'left', 'started in B, A open now: B keeps it');
  assert.equal(jobEventTarget(0, 2, left, '/p/A'), 'open', 'A → B → A: the reopened A');
  assert.equal(jobEventTarget(3, 4, left, null), 'left', 'a never-saved project is never the open one');
});

test('a job that ends after its project was left stays to be collected, also when that project is open again (#118)', () => {
  assert.equal(wasJobDelivered(4, 4), true);
  assert.equal(wasJobDelivered(undefined, 4), true, 'one without a project is of the open one');
  assert.equal(wasJobDelivered(3, 4), false);
  assert.equal(wasJobDelivered(3, 5), false, 'A, B and A again: the result went nowhere');
});

test('a late task leaves in the journal what was delivered and not saved when the project was left (#118)', () => {
  const media = [{ id: 'm', name: 'm.png', type: 'image' as const, url: 'https://cdn/m.png', source: 'generated' as const }];
  const left = replacedProject('/A', [], [], { takes: [{ shot: 1, urls: ['https://cdn/t.mp4'] }], media });
  const journal = lateVideoTaskUpdate(left, (prev) => withPendingTask(prev, task('late')));
  assert.deepEqual([journal?.video.length, journal?.media, journal?.delivered?.length], [1, media, 1]);
});

test('a project opened again by another way to write its folder is the open one', () => {
  assert.equal(jobEventTarget(1, 2, new Map([[1, { folderPath: 'C:\\Films\\A' }]]), 'c:/films/A/'), 'open');
});
