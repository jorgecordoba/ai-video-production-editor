import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takesToRetry } from './shotTakes.ts';
import { changedSinceSnapshot, createCloudQueue, createSerialRunner } from './saveCoordinator.ts';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('saves never overlap: the second starts after the first finishes', async () => {
  const runner = createSerialRunner();
  const log: string[] = [];
  const save = (name: string) => runner.run(async () => {
    log.push(`start ${name}`);
    await tick();
    log.push(`end ${name}`);
    return name;
  });
  const results = await Promise.all([save('autosave'), save('manual'), save('save-as')]);
  assert.deepEqual(results, ['autosave', 'manual', 'save-as']);
  assert.deepEqual(log, ['start autosave', 'end autosave', 'start manual', 'end manual', 'start save-as', 'end save-as']);
});

test('a failed save does not block the next one, and its error reaches its caller', async () => {
  const runner = createSerialRunner();
  const failed = runner.run(async () => { throw new Error('disk full'); });
  const next = runner.run(async () => 'ok');
  await assert.rejects(failed, /disk full/);
  assert.equal(await next, 'ok');
});

test('isBusy is true while a save runs or waits, false after', async () => {
  const runner = createSerialRunner();
  assert.equal(runner.isBusy(), false);
  const first = runner.run(tick);
  const second = runner.run(tick);
  assert.equal(runner.isBusy(), true);
  await first;
  assert.equal(runner.isBusy(), true, 'the second is still queued');
  await second;
  await tick();
  assert.equal(runner.isBusy(), false);
});

test('changedSinceSnapshot lists the state replaced while the save ran', () => {
  const shots = [{ shot: 1 }];
  const media: unknown[] = [];
  const before = { shotPrompts: shots, mediaItems: media };
  assert.deepEqual(changedSinceSnapshot(before, { shotPrompts: shots, mediaItems: media }), []);
  assert.deepEqual(changedSinceSnapshot(before, { shotPrompts: [...shots, { shot: 2 }], mediaItems: media }), ['shotPrompts']);
});

test('the upload after a save is not an unsaved change; a sync setting is (#78)', () => {
  const sync = { provider: 'dropbox', autoSync: true, lastSyncAt: '1' };
  assert.deepEqual(changedSinceSnapshot({ sync }, { sync: { ...sync, lastSyncAt: '2', remoteRev: 'b' } }), []);
  assert.deepEqual(changedSinceSnapshot({ sync }, { sync: { ...sync, autoSync: false } }), ['sync']);
});

test('only takes that may load later are tried again on their own (#78)', () => {
  const take = (url: string, kind: 'transient' | 'permanent') => ({ shot: 1, take: 1, url, label: 'Shot 1', reason: '', kind });
  assert.equal(takesToRetry([
    take('https://example.com/a.mp4', 'transient'),
    take('https://example.com/expired.mp4', 'permanent'),
    take('media/linked.mp4', 'transient'),
  ]), 1);
});

test('the cloud queue runs one at a time and keeps only the last request of each project (#79)', async () => {
  const queue = createCloudQueue();
  const log: string[] = [];
  const push = (key: string, name: string) => queue.run(key, async () => { log.push(`start ${name}`); await tick(); log.push(`end ${name}`); if (name === 'a1') throw new Error('offline'); });
  const all = push('a', 'a1');
  void push('a', 'a2');
  void push('b', 'b1');
  void push('a', 'a3');
  assert.equal(queue.isBusy(), true);
  await all;
  assert.deepEqual(log, ['start a1', 'end a1', 'start b1', 'end b1', 'start a3', 'end a3']);
  assert.equal(queue.isBusy(), false);
});

test('a waiting upload can be dropped, for a pull (#79)', async () => {
  const queue = createCloudQueue();
  const log: string[] = [];
  const all = queue.run('b', async () => { await tick(); log.push('b'); });
  void queue.run('a', async () => { log.push('a'); });
  queue.drop('a');
  await all;
  assert.deepEqual(log, ['b']);
});
