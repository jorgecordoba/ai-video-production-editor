import test from 'node:test';
import assert from 'node:assert/strict';
import { playStartSound } from './startSoundPlayer.ts';

test('the last sound asked for is the one that plays, also when an earlier one is ready later', async () => {
  let release = () => {};
  const slow = new Promise<void>((resolve) => { release = resolve; });
  const started: number[] = [];
  let opened = 0;
  let closed = 0;
  class Context {
    id = ++opened;
    sampleRate = 8000;
    currentTime = 0;
    destination = {};
    state = this.id === 1 ? 'suspended' : 'running';
    async resume() { await slow; this.state = 'running'; }
    async close() { closed += 1; }
    createBuffer(_channels: number, length: number) { return { getChannelData: () => new Float32Array(length) }; }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} }, connect: () => ({}) }; }
    createBufferSource() { return { connect: (next: unknown) => next, start: () => { started.push(this.id); }, stop() {} }; }
  }
  Object.assign(globalThis, { AudioContext: Context, Worker: undefined });
  const first = playStartSound({ variant: 'gels' });
  const second = await playStartSound({ variant: 'rec' });
  release();
  assert.equal(second.played, true);
  assert.equal((await first).played, false);
  assert.deepEqual(started, [2]);
  assert.equal(closed, 1);
});
