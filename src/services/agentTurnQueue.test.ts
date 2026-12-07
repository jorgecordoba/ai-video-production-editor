import test from 'node:test';
import assert from 'node:assert/strict';

import { AgentTurnCancelledError, createAgentTurnQueue } from './agentTurnQueue.ts';

const deferred = () => {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((r) => { resolve = r; });
  return { promise, resolve };
};

test('runs at most two turns at once and starts the next when one finishes', async () => {
  const queue = createAgentTurnQueue(2);
  const gates = [deferred(), deferred(), deferred()];
  const started: number[] = [];
  const results = gates.map((gate, index) => queue.run(`t${index}`, () => { started.push(index); return gate.promise; }));
  await Promise.resolve();
  assert.deepEqual(started, [0, 1]);
  assert.deepEqual(queue.stats(), { running: 2, waiting: 1 });
  gates[0].resolve('a');
  assert.equal(await results[0], 'a');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, [0, 1, 2]);
  gates[1].resolve('b');
  gates[2].resolve('c');
  assert.deepEqual(await Promise.all(results), ['a', 'b', 'c']);
  assert.deepEqual(queue.stats(), { running: 0, waiting: 0 });
});

test('a failing turn frees its slot', async () => {
  const queue = createAgentTurnQueue(1);
  const first = queue.run('a', async () => { throw new Error('boom'); });
  const second = queue.run('b', async () => 'ok');
  await assert.rejects(first, /boom/);
  assert.equal(await second, 'ok');
});

test('a waiting turn can be cancelled before it starts; a running one cannot', async () => {
  const queue = createAgentTurnQueue(1);
  const gate = deferred();
  let secondStarted = false;
  const first = queue.run('a', () => gate.promise);
  const second = queue.run('b', async () => { secondStarted = true; return 'b'; });
  assert.equal(queue.cancel('a'), false);
  assert.equal(queue.cancel('b'), true);
  await assert.rejects(second, AgentTurnCancelledError);
  gate.resolve('a');
  assert.equal(await first, 'a');
  assert.equal(secondStarted, false);
});
