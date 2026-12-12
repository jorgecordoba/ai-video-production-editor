import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRunwayTaskJournal, mergeRunwayTaskJournal, parseRunwayTaskJournal } from './runwayTaskJournal.ts';
import type { RunwayPendingTask } from '../types';

const task = (taskId: string, extra: Partial<RunwayPendingTask> = {}): RunwayPendingTask => ({ taskId, kind: 'video', label: 'Seedance', startedAt: '2026-12-12T10:00:00Z', duration: 5, ...extra });
const shot = (n: number, tasks?: RunwayPendingTask[]) => ({ shot: n, runwayPendingTasks: tasks });

test('the task journal round-trips and ignores junk (review 4, #10)', () => {
  const journal = buildRunwayTaskJournal([shot(1), shot(2, [task('a')])], [task('v')]);
  assert.deepEqual(journal, { version: 1, shots: [{ shot: 2, tasks: [task('a')] }], video: [task('v')] });
  assert.deepEqual(parseRunwayTaskJournal(JSON.stringify(journal)), journal);
  assert.equal(parseRunwayTaskJournal('not json'), null);
  assert.equal(parseRunwayTaskJournal(JSON.stringify({ version: 2 })), null);
  assert.deepEqual(parseRunwayTaskJournal(JSON.stringify({ version: 1, shots: [{ shot: 1, tasks: [{ taskId: 'x', kind: 'image' }, task('ok')] }], video: 'no' }))?.shots[0].tasks, [task('ok')]);
});

test('load: tasks accepted after the last save come back from the journal; known ones are not doubled (review 4, #10)', () => {
  const saved = [shot(1, [task('old')]), shot(2)];
  const journal = parseRunwayTaskJournal(JSON.stringify(buildRunwayTaskJournal([shot(1, [task('old')]), shot(2, [task('new')]), shot(9, [task('unsaved-shot')])], [task('video-new')])));
  const merged = mergeRunwayTaskJournal(saved, undefined, journal);
  assert.equal(merged.added, 3);
  assert.deepEqual(merged.shots.map((entry) => (entry.runwayPendingTasks || []).map((t) => t.taskId)), [['old'], ['new']]);
  assert.deepEqual(merged.videoTasks?.map((t) => t.taskId), ['unsaved-shot', 'video-new'], 'a task of a shot never saved can still be collected in the Video workspace');
  // A task the project lists but the journal no longer does stays: its take may not be saved.
  assert.deepEqual(mergeRunwayTaskJournal(saved, undefined, { version: 1, shots: [], video: [] }).shots, saved);
  assert.equal(mergeRunwayTaskJournal(saved, undefined, null).shots, saved);
});
