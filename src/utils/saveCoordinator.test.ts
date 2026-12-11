import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedSinceSnapshot, createSerialRunner } from './saveCoordinator.ts';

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
