import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRunwayPendingTask, applyCollectedRunwayTask, draftEnhancePending, removeRunwayPendingTask, trackRunwayTask, withoutPendingTask, withPendingTask } from './runwayPendingTasks.ts';
import { RunwayTaskStillRunningError } from '../services/runwayService.ts';
import type { RunwayPendingTask, ShotPrompt } from '../types';
import { mergeShots } from './shotEditing.ts';

const shot = (extra: Partial<ShotPrompt> = {}): ShotPrompt => ({ shot: 3, prompt: '', description: '', characters: [], environment: null, ...extra });
const video: RunwayPendingTask = { taskId: 'task-v', kind: 'video', label: 'Runway Seedance 2.5 image-to-video (draft 480p, 5 s)', startedAt: '2026-12-09T10:00:00.000Z', duration: 5, model: 'seedance2_5', draft: true };
const item = (url: string) => ({ id: 'x', name: 'x.mp4', type: 'video' as const, url, source: 'generated' as const });

test('a task is tracked once on its shot and removed by id', () => {
  let shots = addRunwayPendingTask([shot(), shot({ shot: 4 })], 3, video);
  shots = addRunwayPendingTask(shots, 3, video);
  assert.equal(shots[0].runwayPendingTasks?.length, 1);
  assert.equal(shots[1].runwayPendingTasks, undefined);
  shots = removeRunwayPendingTask(shots, 'task-v');
  assert.equal(shots[0].runwayPendingTasks, undefined);
});

test('a collected draft becomes the shown take and a draft that can be upscaled', () => {
  const before = shot({ videoVersions: ['old.mp4'], videoUrl: 'old.mp4', runwayPendingTasks: [video] });
  const after = applyCollectedRunwayTask(before, video, item('file:///p/draft.mp4'));
  assert.deepEqual(after.videoVersions, ['old.mp4', 'file:///p/draft.mp4']);
  assert.equal(after.videoUrl, 'file:///p/draft.mp4');
  assert.deepEqual(after.runwayDrafts, [{ videoUrl: 'file:///p/draft.mp4', taskId: 'task-v', duration: 5, createdAt: video.startedAt }]);
  assert.equal(after.runwayPendingTasks, undefined);
});

test('a collected enhancement marks its draft as upscaled; while pending the draft counts as upscaling', () => {
  const enhance: RunwayPendingTask = { taskId: 'task-e', kind: 'draft-enhance', label: 'enhance', startedAt: '2026-12-09T11:00:00.000Z', duration: 5, draftTaskId: 'task-v' };
  const before = shot({
    videoVersions: ['draft.mp4'],
    videoUrl: 'draft.mp4',
    runwayDrafts: [{ videoUrl: 'draft.mp4', taskId: 'task-v', duration: 5, createdAt: video.startedAt }],
    runwayPendingTasks: [enhance],
  });
  assert.equal(draftEnhancePending(before, 'task-v'), true);
  const after = applyCollectedRunwayTask(before, enhance, item('hd.mp4'));
  assert.equal(after.runwayDrafts?.[0].upscaledUrl, 'hd.mp4');
  assert.equal(after.videoUrl, 'hd.mp4');
  assert.equal(draftEnhancePending(after, 'task-v'), false);
});

test('a task left waiting on a shot that is merged away can still be collected on the merged shot', () => {
  const task: RunwayPendingTask = { taskId: 't-2', kind: 'video', label: 'Runway Gen-4.5', startedAt: '2026-12-11T10:00:00Z', duration: 5 };
  const shots = [
    { shot: 1, sceneNumber: 1, sceneShotNumber: 1, description: 'a', prompt: 'a', characters: [], environment: null, videoUrl: 'file:///p/one.mp4', videoVersions: ['file:///p/one.mp4'] },
    { shot: 2, sceneNumber: 1, sceneShotNumber: 2, description: 'b', prompt: 'b', characters: [], environment: null, runwayPendingTasks: [task] },
  ] as unknown as ShotPrompt[];
  const merged = mergeShots(shots, [1, 2]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].runwayPendingTasks?.map((entry) => entry.taskId), ['t-2']);
  const collected = applyCollectedRunwayTask(merged[0], task, { id: 'm', name: 'take', type: 'video', url: 'file:///p/two.mp4', duration: 5 } as never);
  assert.equal(collected.videoUrl, 'file:///p/two.mp4', 'the collected video is the shown take');
  assert.deepEqual(collected.videoVersions, ['file:///p/one.mp4', 'file:///p/two.mp4'], 'the earlier take stays');
  assert.equal(collected.runwayPendingTasks, undefined, 'nothing left pending');
});

const trackingStore = () => {
  let tasks: RunwayPendingTask[] = [];
  return { get: () => tasks, add: (task: RunwayPendingTask) => { tasks = withPendingTask(tasks, task); }, remove: (id: string) => { tasks = withoutPendingTask(tasks, id); } };
};
const META = { kind: 'video' as const, duration: 5, model: 'seedance2', draft: false };

test('trackRunwayTask records a task while it runs and forgets it when it finishes', async () => {
  const store = trackingStore();
  const result = await trackRunwayTask(META, async (started) => {
    started({ taskId: 't1', label: 'Seedance 5 s' });
    assert.deepEqual(store.get().map((task) => task.taskId), ['t1'], 'recorded as soon as Runway accepts it');
    return 'video';
  }, store);
  assert.equal(result, 'video');
  assert.deepEqual(store.get(), []);
});

test('trackRunwayTask keeps a task the app stopped waiting for, and forgets one that failed', async () => {
  const store = trackingStore();
  await assert.rejects(trackRunwayTask(META, async (started) => {
    started({ taskId: 'slow', label: 'x' });
    throw new RunwayTaskStillRunningError('still running', 'slow');
  }, store), RunwayTaskStillRunningError);
  assert.deepEqual(store.get().map((task) => ({ id: task.taskId, kind: task.kind, model: task.model })), [{ id: 'slow', kind: 'video', model: 'seedance2' }]);
  await assert.rejects(trackRunwayTask(META, async (started) => {
    started({ taskId: 'bad', label: 'x' });
    throw new Error('moderation');
  }, store), /moderation/);
  assert.deepEqual(store.get().map((task) => task.taskId), ['slow'], 'a failed task is not kept');
});

test('undo and redo keep the current pending tasks (review #13)', async () => {
  const { createHistoryState, pushHistoryState, redoHistoryState, replaceHistoryPresent, undoHistoryState } = await import('./historyState.ts');
  const { carryRunwayPendingTasks } = await import('./runwayPendingTasks.ts');
  const T = (id: string): RunwayPendingTask => ({ taskId: id, kind: 'video', label: id, startedAt: '2026-12-12T00:00:00.000Z', duration: 5 });
  const base: ShotPrompt[] = [{ shot: 1, prompt: 'a', description: 'a', characters: [], environment: null }];
  let history = createHistoryState(base);
  history = pushHistoryState(history, (prev) => prev.map((shot) => ({ ...shot, prompt: 'edited' })));
  // A task starts: recorded without an undo step.
  history = replaceHistoryPresent(history, (prev) => addRunwayPendingTask(prev, 1, T('run')));
  assert.equal(history.past.length, 1, 'tracking a task adds no undo step');
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.equal(history.present[0].prompt, 'a', 'the edit is undone');
  assert.deepEqual(history.present[0].runwayPendingTasks?.map((task) => task.taskId), ['run'], 'the running task survives undo');
  // The task is collected (removed), then redo must not bring it back from the future snapshot.
  history = replaceHistoryPresent(history, (prev) => removeRunwayPendingTask(prev, 'run'));
  history = redoHistoryState(history, carryRunwayPendingTasks);
  assert.equal(history.present[0].prompt, 'edited');
  assert.equal(history.present[0].runwayPendingTasks, undefined, 'a collected task does not come back');
});
