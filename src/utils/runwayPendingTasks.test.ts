import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyToWholeHistory, createHistoryState, pushHistoryState, redoHistoryState, replaceHistoryPresent, undoHistoryState } from './historyState.ts';
import { addRunwayPendingTask, applyCollectedRunwayTask, carryRunwayPendingTasks, deliverRunwayResult, draftEnhancePending, draftEnhanceStatus, enhancedDraftTaskIds, hasUncollectedRunwayTake, splitShotsWithUncollectedTakes, removeRunwayPendingTask, replacedShotRisks, replacedShotsBusyMessage, replacedShotsPendingWarning, runwayTasksInFlight, trackProviderJobs, trackRunwayTask, withoutPendingTask, withPendingTask } from './runwayPendingTasks.ts';
import { RunwayTaskStillRunningError } from '../services/runwayService.ts';
import { providerJobs } from '../services/providerTasks.ts';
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

test('a draft upscale finishing after its shot was merged lands on the kept shot (review 2, #2)', async () => {
  const draftShot = (n: number): ShotPrompt => ({ shot: n, prompt: '', description: '', characters: [], environment: null, sceneNumber: 1, sceneShotNumber: n });
  let shots: ShotPrompt[] = [draftShot(4), draftShot(5)];
  const apply = (fn: (prev: ShotPrompt[]) => ShotPrompt[]) => { shots = fn(shots); };
  let finishRunway!: (url: string) => void;
  const store = {
    add: (task: RunwayPendingTask) => apply((prev) => addRunwayPendingTask(prev, 5, task)),
    remove: (taskId: string) => apply((prev) => removeRunwayPendingTask(prev, taskId)),
    finish: (taskId: string, video: { url: string }) => apply((prev) => deliverRunwayResult(prev, taskId, 5, (shot) => ({ ...shot, videoUrl: video.url })).shots),
  };
  const running = trackRunwayTask({ kind: 'draft-enhance', duration: 5, draftTaskId: 'd1' }, (onTaskStarted) => {
    onTaskStarted({ taskId: 'up1', label: 'upscale' });
    return new Promise<{ url: string }>((resolve) => { finishRunway = (url) => resolve({ url }); });
  }, store);
  // While Runway works, shots 4 and 5 are merged: the pending task moves onto shot 4.
  apply((prev) => mergeShots(prev, [4, 5], 1));
  assert.deepEqual(shots.map((shot) => shot.shot), [4]);
  finishRunway('file:///p/up.mp4');
  await running;
  assert.equal(shots[0].videoUrl, 'file:///p/up.mp4', 'the paid result is on the kept shot');
  assert.equal(shots[0].runwayPendingTasks, undefined, 'and the task is done');
  // Before: the task was removed, then the result was looked up under shot 5, which was gone.
  const oldWay = removeRunwayPendingTask(mergeShots([draftShot(4), addRunwayPendingTask([draftShot(5)], 5, { kind: 'draft-enhance', taskId: 'up1', label: 'u', startedAt: '', duration: 5 })[0]], [4, 5], 1), 'up1')
    .map((shot) => (shot.shot === 5 ? { ...shot, videoUrl: 'x' } : shot));
  assert.ok(oldWay.every((shot) => !shot.videoUrl && !shot.runwayPendingTasks), 'old flow: result attached nowhere, task gone');
});

test('deliverRunwayResult falls back to the shot it started on, and reports a deleted shot', () => {
  const shots: ShotPrompt[] = [{ shot: 2, prompt: '', description: '', characters: [], environment: null }];
  const onShot = deliverRunwayResult(shots, 'missing', 2, (shot) => ({ ...shot, videoUrl: 'v' }));
  assert.equal(onShot.deliveredTo, 2);
  assert.equal(onShot.shots[0].videoUrl, 'v');
  const gone = deliverRunwayResult(shots, 'missing', 9, (shot) => ({ ...shot, videoUrl: 'v' }));
  assert.equal(gone.deliveredTo, null);
  assert.equal(gone.shots, shots);
});

test('a Video workspace draft cannot be enhanced again while running, pending or done (review 2, #3)', () => {
  const none = { running: [], done: [], pendingTasks: [] };
  assert.equal(draftEnhanceStatus('d1', none), null, 'a fresh draft can be enhanced');
  assert.equal(draftEnhanceStatus('d1', { ...none, running: ['d1'] }), 'running');
  const pendingTasks: RunwayPendingTask[] = [{ kind: 'draft-enhance', draftTaskId: 'd1', taskId: 'e1', label: 'e', startedAt: '', duration: 5 }];
  assert.equal(draftEnhanceStatus('d1', { ...none, pendingTasks }), 'pending', 'timed out: waiting to be collected');
  assert.equal(draftEnhanceStatus('d2', { ...none, pendingTasks }), null, 'another draft is not blocked');
  assert.equal(draftEnhanceStatus('d1', { ...none, done: ['d1'] }), 'done');
});

test('filming leaves out shots whose Runway take is paid but not collected (review 4, #1)', () => {
  const make = (n: number, tasks?: RunwayPendingTask[]): ShotPrompt => ({ shot: n, prompt: '', description: '', characters: [], environment: null, runwayPendingTasks: tasks });
  const video: RunwayPendingTask = { kind: 'video', taskId: 'v', label: 'l', startedAt: '', duration: 5 };
  const enhance: RunwayPendingTask = { kind: 'draft-enhance', draftTaskId: 'd', taskId: 'e', label: 'l', startedAt: '', duration: 5 };
  assert.equal(hasUncollectedRunwayTake(make(1, [video])), true);
  assert.equal(hasUncollectedRunwayTake(make(2, [enhance])), false, 'a pending 1080p enhancement is not a take to film again');
  const { ready, waiting } = splitShotsWithUncollectedTakes([make(1, [video]), make(2), make(3, [enhance])]);
  assert.deepEqual(ready.map((shot) => shot.shot), [2, 3]);
  assert.deepEqual(waiting.map((shot) => shot.shot), [1]);
});

test('a Runway result that arrived survives Undo and Redo: it goes into every undo state (review 4, #6)', () => {
  let history = createHistoryState([shot({ shot: 3 }), shot({ shot: 7 })]);
  history = pushHistoryState(history, (prev) => prev.map((s) => (s.shot === 3 ? { ...s, description: 'my edit' } : s)));
  history = replaceHistoryPresent(history, (prev) => addRunwayPendingTask(prev, 7, video));
  const delivered = item('file:///proj/media/videos/r1.mp4');
  // As ProjectHubWorkspace delivers it now (updateShotsInWholeHistory).
  history = applyToWholeHistory(history, (prev) => deliverRunwayResult(prev, video.taskId, 7, (s) => applyCollectedRunwayTask(s, video, delivered)).shots);
  assert.equal(history.past.length, 1, 'no undo step of its own');
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.equal(history.present[0].description, '', 'Undo takes back the edit the user made');
  const seven = history.present.find((s) => s.shot === 7)!;
  assert.equal(seven.videoUrl, delivered.url, 'and keeps the paid take');
  assert.equal(seven.runwayPendingTasks, undefined, 'which is no longer pending');
  history = redoHistoryState(history, carryRunwayPendingTasks);
  assert.equal(history.present.find((s) => s.shot === 7)!.videoUrl, delivered.url);
  // An unrelated change to nothing leaves the history object as it is.
  assert.equal(applyToWholeHistory(history, (prev) => prev), history);
});

test('filming: a rendered pass stays pending through review and refine, and leaves the shot with its take (review 4, #9)', async () => {
  let history = createHistoryState([shot({ shot: 5 })]);
  const store = (taskIds: string[]) => ({
    add: (task: RunwayPendingTask) => { history = replaceHistoryPresent(history, (prev) => addRunwayPendingTask(prev, 5, task)); },
    remove: (taskId: string) => { history = replaceHistoryPresent(history, (prev) => removeRunwayPendingTask(prev, taskId)); },
    // ProjectHubWorkspace's keepPending: the id is noted, the task stays on the shot.
    finish: (taskId: string) => { taskIds.push(taskId); },
  });
  const filmingTaskIds: string[] = [];
  const pass = await trackRunwayTask({ kind: 'video', duration: 5 }, async (started) => {
    started({ taskId: 'task-1', label: 'Seedance' });
    return { url: 'file:///p/take-1.mp4' };
  }, store(filmingTaskIds));
  // The continuity review runs now (minutes): a crash or a failure here leaves the task to collect.
  assert.deepEqual(history.present[0].runwayPendingTasks?.map((task) => task.taskId), ['task-1']);
  // Takes attached in every undo state, tasks removed in the same update.
  history = applyToWholeHistory(history, (prev) => filmingTaskIds
    .reduce((list, taskId) => removeRunwayPendingTask(list, taskId), prev)
    .map((entry) => (entry.shot === 5 ? { ...entry, videoUrl: pass.url, videoVersions: [pass.url] } : entry)));
  assert.equal(history.present[0].runwayPendingTasks, undefined);
  assert.equal(history.present[0].videoUrl, pass.url);
  history = pushHistoryState(history, (prev) => prev.map((entry) => ({ ...entry, motionPrompt: 'refined' })));
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.equal(history.present[0].videoUrl, pass.url, 'Undo takes back the prompt, not the paid take');
});

test('drafts enhanced in an earlier session come from the project: Library videos and shot drafts (review 4, #11)', () => {
  const media = [{ enhancedFromDraftTaskId: 'd-lib' }, {}] as never[];
  const shots = [shot({ runwayDrafts: [{ videoUrl: 'a', taskId: 'd-shot', duration: 5, createdAt: 'x', upscaledUrl: 'b' }, { videoUrl: 'c', taskId: 'd-not-yet', duration: 5, createdAt: 'x' }] })];
  const done = enhancedDraftTaskIds(media, shots);
  assert.deepEqual(done.sort(), ['d-lib', 'd-shot']);
  assert.equal(draftEnhanceStatus('d-lib', { running: [], done, pendingTasks: [] }), 'done');
  assert.equal(draftEnhanceStatus('d-not-yet', { running: [], done, pendingTasks: [] }), null);
});

test('Collect is not offered while this session still waits for the task (review 4, #12)', async () => {
  const store = { add: () => {}, remove: () => {} };
  let seenDuringWait = false;
  let notified = 0;
  const unsubscribe = runwayTasksInFlight.subscribe(() => { notified += 1; });
  await trackRunwayTask({ kind: 'video', duration: 5 }, async (started) => {
    started({ taskId: 'w-1', label: 'x' });
    seenDuringWait = runwayTasksInFlight.has('w-1');
    return 'ok';
  }, store);
  assert.ok(seenDuringWait, 'in flight while the original wait runs');
  assert.equal(runwayTasksInFlight.has('w-1'), false, 'released when it delivers');
  assert.ok(notified >= 2, 'the notice re-renders on both changes');
  // The app stops waiting (timeout): the task stays pending and can now be collected.
  await assert.rejects(trackRunwayTask({ kind: 'video', duration: 5 }, async (started) => {
    started({ taskId: 'w-2', label: 'x' });
    throw new RunwayTaskStillRunningError('still running');
  }, store));
  assert.equal(runwayTasksInFlight.has('w-2'), false);
  // Filming keeps its task in flight through review and refine, and releases it itself.
  await trackRunwayTask({ kind: 'video', duration: 5 }, async (started) => { started({ taskId: 'w-3', label: 'x' }); return 'ok'; }, {
    ...store, finish: (taskId) => { runwayTasksInFlight.add(taskId); },
  });
  assert.equal(runwayTasksInFlight.has('w-3'), true);
  runwayTasksInFlight.delete('w-3');
  unsubscribe();
});

test('provider jobs: listed and in flight while running, kept for Collect only when the wait stopped (review 4, #15)', () => {
  let tasks: RunwayPendingTask[] = [];
  const stop = trackProviderJobs({ add: (task) => { tasks = withPendingTask(tasks, task); }, remove: (id) => { tasks = withoutPendingTask(tasks, id); } });
  const job = (taskId: string): RunwayPendingTask => ({ taskId, provider: 'fal', model: 'fal-ai/kling', kind: 'video', label: 'fal · Kling', startedAt: '2026-12-12T10:00:00Z' });
  try {
    providerJobs.emit({ type: 'started', task: job('a') });
    providerJobs.emit({ type: 'started', task: job('b') });
    assert.deepEqual(tasks.map((task) => task.taskId), ['a', 'b']);
    assert.equal(runwayTasksInFlight.has('a'), true, 'no Collect while the app still waits');
    providerJobs.emit({ type: 'ended', taskId: 'a', kept: false });
    providerJobs.emit({ type: 'ended', taskId: 'b', kept: true });
    assert.deepEqual(tasks.map((task) => task.taskId), ['b']);
    assert.equal(runwayTasksInFlight.has('a'), false);
    assert.equal(runwayTasksInFlight.has('b'), false, 'Collect is offered for the kept job');
  } finally {
    stop();
  }
  providerJobs.emit({ type: 'started', task: job('c') });
  assert.deepEqual(tasks.map((task) => task.taskId), ['b'], 'nothing after unsubscribing');
  runwayTasksInFlight.delete('c');
});

// Review 4, L1: undoing a merge put the merged-away shot's pending task on both shots.
const holders = (shots: ShotPrompt[], taskId: string) => shots.filter((entry) => entry.runwayPendingTasks?.some((task) => task.taskId === taskId)).map((entry) => entry.shot);

test('undoing a merge gives the pending task back to its own shot only; redo moves it again', () => {
  const pending: RunwayPendingTask = { taskId: 'm-1', kind: 'video', label: 'Runway Seedance 2.5', startedAt: '2026-12-12T10:00:00Z', duration: 5 };
  let history = createHistoryState<ShotPrompt[]>([shot({ shot: 1 }), shot({ shot: 2 })]);
  history = replaceHistoryPresent(history, (prev) => addRunwayPendingTask(prev, 2, pending));
  history = pushHistoryState(history, (prev) => mergeShots(prev, [1, 2]));
  assert.deepEqual(holders(history.present, 'm-1'), [1]);
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.deepEqual(holders(history.present, 'm-1'), [2], 'back on shot 2, where it was started, and not on shot 1');
  history = redoHistoryState(history, carryRunwayPendingTasks);
  assert.deepEqual(holders(history.present, 'm-1'), [1]);
});

test('undoing a merge after the task was collected does not bring it back on the kept shot', () => {
  const pending: RunwayPendingTask = { taskId: 'm-2', kind: 'video', label: 'x', startedAt: '2026-12-12T10:00:00Z', duration: 5 };
  let history = createHistoryState<ShotPrompt[]>([shot({ shot: 1 }), shot({ shot: 2 })]);
  history = replaceHistoryPresent(history, (prev) => addRunwayPendingTask(prev, 2, pending));
  history = pushHistoryState(history, (prev) => mergeShots(prev, [1, 2]));
  history = replaceHistoryPresent(history, (prev) => removeRunwayPendingTask(prev, 'm-2')); // collected on shot 1
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.deepEqual(holders(history.present, 'm-2').filter((n) => n === 1), [], 'shot 1 never holds it');
});

test('a task started after the snapshot stays on its shot, and undoing a delete still brings a shot back with its task', () => {
  const later: RunwayPendingTask = { taskId: 'n-1', kind: 'video', label: 'x', startedAt: '2026-12-12T10:00:00Z', duration: 5 };
  let history = createHistoryState<ShotPrompt[]>([shot({ shot: 1 }), shot({ shot: 2 })]);
  history = pushHistoryState(history, (prev) => prev.map((entry) => ({ ...entry, prompt: 'edited' })));
  history = replaceHistoryPresent(history, (prev) => addRunwayPendingTask(prev, 1, later));
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.deepEqual(holders(history.present, 'n-1'), [1]);

  const held: RunwayPendingTask = { taskId: 'd-1', kind: 'video', label: 'x', startedAt: '2026-12-12T10:00:00Z', duration: 5 };
  let deletes = createHistoryState<ShotPrompt[]>([shot({ shot: 1 }), shot({ shot: 2 })]);
  deletes = replaceHistoryPresent(deletes, (prev) => addRunwayPendingTask(prev, 2, held));
  deletes = pushHistoryState(deletes, (prev) => prev.filter((entry) => entry.shot !== 2));
  deletes = undoHistoryState(deletes, carryRunwayPendingTasks);
  assert.deepEqual(holders(deletes.present, 'd-1'), [2]);
});

test('replacing shots: busy shots stop it, uncollected paid tasks are counted unless already confirmed (review 5, R5-1)', () => {
  const task = (taskId: string) => ({ taskId, label: 'x', startedAt: 0, kind: 'video' as const });
  const shots = [
    { shot: 1, prompt: '', description: '', characters: [], environment: null, runwayPendingTasks: [task('a'), task('b')] },
    { shot: 2, prompt: '', description: '', characters: [], environment: null, isFilming: true },
    { shot: 3, prompt: '', description: '', characters: [], environment: null },
  ] as unknown as ShotPrompt[];
  const risks = replacedShotRisks(shots, (shot) => Boolean(shot.isFilming));
  assert.deepEqual(risks, { busy: [2], pendingTasks: 2 });
  assert.equal(replacedShotRisks(shots, () => false, new Set(['a'])).pendingTasks, 1, 'a task confirmed at the start is not asked about again');
  assert.match(replacedShotsBusyMessage([2], 'Regenerating the shot list') || '', /shot 2, still rendering/);
  assert.equal(replacedShotsBusyMessage([], 'x'), null);
  assert.match(replacedShotsPendingWarning(2), /2 tasks not collected \(already paid\)/);
  assert.equal(replacedShotsPendingWarning(0), '');
});

test('undo past a shot creation keeps the shot while it holds an uncollected paid task (review 6, M5)', () => {
  const base = (n: number, extra: Partial<ShotPrompt> = {}) => ({ shot: n, prompt: `p${n}`, description: '', characters: [], environment: null, ...extra }) as ShotPrompt;
  const task = { taskId: 'paid', kind: 'video' as const, label: 'Gen-4', startedAt: 'now' };
  let history = createHistoryState<ShotPrompt[]>([base(1), base(3)]);
  history = pushHistoryState(history, () => [base(1), base(2), base(3)]);
  history = replaceHistoryPresent(history, () => [base(1), base(2, { runwayPendingTasks: [task] }), base(3)]);
  history = undoHistoryState(history, carryRunwayPendingTasks);
  assert.deepEqual(history.present.map((shot) => shot.shot), [1, 2, 3], 'shot 2 stays, in order');
  assert.deepEqual(history.present[1].runwayPendingTasks, [task]);
  // Without a pending task the undo removes the shot as before.
  let plain = createHistoryState<ShotPrompt[]>([base(1)]);
  plain = pushHistoryState(plain, () => [base(1), base(2)]);
  assert.deepEqual(undoHistoryState(plain, carryRunwayPendingTasks).present.map((shot) => shot.shot), [1]);
});

test('a generated video added in every undo state survives Undo (review 6, L9)', () => {
  let history = createHistoryState<string[]>(['upload']);
  history = pushHistoryState(history, () => ['upload', 'renamed']);
  history = applyToWholeHistory(history, (items) => [...items, 'paid-video']);
  history = undoHistoryState(history);
  assert.deepEqual(history.present, ['upload', 'paid-video'], 'Undo reverts the edit, not the paid video');
});
