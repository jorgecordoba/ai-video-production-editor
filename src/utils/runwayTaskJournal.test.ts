import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRunwayTaskJournal, loadedTaskList, mergeRunwayTaskJournal, parseRunwayTaskJournal, restoreDeliveredResults } from './runwayTaskJournal.ts';
import type { RunwayPendingTask } from '../types';

const task = (taskId: string, extra: Partial<RunwayPendingTask> = {}): RunwayPendingTask => ({ taskId, kind: 'video', label: 'Seedance', startedAt: '2026-12-12T10:00:00Z', duration: 5, ...extra });
const shot = (n: number, tasks?: RunwayPendingTask[]) => ({ shot: n, runwayPendingTasks: tasks });

test('the task journal round-trips and ignores junk (review 4, #10)', () => {
  const journal = buildRunwayTaskJournal([shot(1), shot(2, [task('a')])], [task('v')]);
  assert.deepEqual(journal, { version: 1, shots: [{ shot: 2, tasks: [task('a')] }], video: [task('v')] });
  assert.deepEqual(parseRunwayTaskJournal(JSON.stringify(journal)), journal);
  assert.equal(parseRunwayTaskJournal('not json'), null);
  assert.equal(parseRunwayTaskJournal(JSON.stringify({ version: 2 })), null);
  assert.deepEqual(parseRunwayTaskJournal(JSON.stringify({ version: 1, shots: [{ shot: 1, tasks: [{ taskId: 'x', kind: 'bogus' }, task('ok')] }], video: 'no' }))?.shots[0].tasks, [task('ok')]);
});

test('a Runway image task survives the journal, to be collected in Images (#35)', () => {
  const image = task('img-1', { kind: 'image', label: 'Runway Gen-4 Image image (1K, 1360:768)', duration: 0, model: 'gen4_image' });
  const journal = buildRunwayTaskJournal([], [image]);
  assert.deepEqual(parseRunwayTaskJournal(JSON.stringify(journal))?.video, [image]);
  assert.deepEqual(mergeRunwayTaskJournal([], undefined, journal).videoTasks, [image]);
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

test('results delivered after the last save stay in the journal and come back on load (review 6, M1)', async () => {
  const { restoreDeliveredResults, unsavedDeliveries } = await import('./runwayTaskJournal.ts');
  unsavedDeliveries.clear();
  const draft = task('d-1', { draft: true });
  unsavedDeliveries.recordTake(2, ['file:///p/media/take-a.mp4'], draft);
  unsavedDeliveries.recordTake(9, ['file:///p/media/take-b.mp4']);
  unsavedDeliveries.recordTake(2, ['blob:x'], task('b-1'));
  unsavedDeliveries.recordMedia({ id: 'm1', name: 'Gen', type: 'video', url: 'file:///p/media/gen.mp4', source: 'generated', generatedBy: 'Kling' });
  unsavedDeliveries.recordMedia({ id: 'm2', name: 'Blob', type: 'video', url: 'blob:y', source: 'generated' });
  const journal = parseRunwayTaskJournal(JSON.stringify(buildRunwayTaskJournal([shot(2)], [], unsavedDeliveries.current())));
  assert.equal(journal?.delivered?.length, 3);
  assert.deepEqual(journal?.media?.map((item) => item.id), ['m1'], 'a blob: Library item does not survive a restart, so it is not journaled');
  assert.equal('delivered' in buildRunwayTaskJournal([shot(2)], []), false, 'nothing delivered: the file keeps its old shape');

  const saved = [{ shot: 2, videoUrl: 'file:///p/takes/old.mp4', videoVersions: ['file:///p/takes/old.mp4'] }] as any[];
  const restored = restoreDeliveredResults(saved, [], [], journal);
  assert.deepEqual(restored.shots[0].videoVersions, ['file:///p/takes/old.mp4', 'file:///p/media/take-a.mp4']);
  assert.equal(restored.shots[0].videoUrl, 'file:///p/media/take-a.mp4');
  assert.deepEqual(restored.shots[0].runwayDrafts?.map((entry: any) => entry.taskId), ['d-1'], 'a draft can still be upscaled');
  assert.deepEqual(restored.shots[0].runwayPendingTasks?.map((entry: any) => entry.taskId), ['b-1'], 'a take only in a blob: comes back as its task, to collect');
  assert.deepEqual(restored.mediaItems.map((item) => [item.name, item.url]), [['Shot 9 take (recovered)', 'file:///p/media/take-b.mp4'], ['Gen', 'file:///p/media/gen.mp4']], 'a take of a shot not in the project goes to the Library');
  assert.equal(restored.restored, 4);
  assert.equal(restored.unsaved.takes.length, 2);
  assert.equal(restored.unsaved.media.length, 1);

  // Saved meanwhile (the takes are in project.json): nothing is added twice.
  const again = restoreDeliveredResults(restored.shots, [], restored.mediaItems, journal);
  assert.equal(again.restored, 0);
  assert.equal(again.shots, restored.shots);

  // A save clears what it wrote, not what was delivered while it ran.
  const mark = unsavedDeliveries.mark();
  unsavedDeliveries.recordTake(3, ['file:///p/media/late.mp4']);
  unsavedDeliveries.clearThrough(mark);
  assert.deepEqual(unsavedDeliveries.current().takes.map((take) => take.shot), [3]);
  assert.deepEqual(unsavedDeliveries.current().media, []);
  unsavedDeliveries.clear();
  assert.deepEqual(unsavedDeliveries.current(), { takes: [], media: [] });
});

test('an image task whose image is already in the Library is not offered again on load; labels are cut (#35 review)', () => {
  const image = task('img-7', { kind: 'image', label: 'Runway Gen-4 Image image', duration: 0, model: 'gen4_image' });
  const other = task('img-8', { kind: 'image', label: 'x', duration: 0 });
  const library = [{ id: 'runway-gen4image-img-7', name: 'a.png', type: 'image' as const, url: 'media/a.png', source: 'generated' as const }];
  assert.deepEqual(restoreDeliveredResults([], [image, other], library, null).videoTasks, [other]);
  const journal = { version: 1 as const, shots: [], video: [], media: [{ ...library[0], url: 'https://cdn.example.com/a.png' }] };
  assert.deepEqual(restoreDeliveredResults([], [image, other], [], journal).videoTasks, [other], 'image restored from the journal: its task goes');
  const loaded = loadedTaskList([{ ...image, label: 'L'.repeat(500) }, { taskId: 'no-kind' }, 'junk']);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].label.length, 200);
});

test('broken entries do not stop a project opening (#35 review)', () => {
  const image = task('img-9', { kind: 'image', duration: 0 });
  assert.doesNotThrow(() => restoreDeliveredResults([], [image], [{ id: 42 } as never, null as never], null));
  assert.deepEqual(mergeRunwayTaskJournal([], loadedTaskList([null, image]), null).videoTasks, [image]);
});

test('the journal of a project from someone else adds only media (#118)', () => {
  const urls = ['https://cdn/a.png', 'file:///p/a.png', 'media/a.png', 'data:image/png;base64,AA', 'data:text/html,x', ' javascript:x'];
  const read = parseRunwayTaskJournal(JSON.stringify({ version: 1, shots: [], video: [], media: urls.map((url, id) => ({ id: String(id), name: 7, type: 'image', url, source: 'generated', surprise: {} })) }));
  assert.deepEqual(read?.media?.map(({ url }) => url), urls.slice(0, 4));
  assert.deepEqual(read?.media?.[0], { id: '0', name: 'image', type: 'image', url: urls[0], source: 'generated' });
});
