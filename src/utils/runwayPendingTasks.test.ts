import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRunwayPendingTask, applyCollectedRunwayTask, draftEnhancePending, removeRunwayPendingTask } from './runwayPendingTasks.ts';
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
