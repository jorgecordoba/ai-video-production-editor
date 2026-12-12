import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentActivityStore, describeAgentPrompt, MAX_TURNS } from './agentActivity.ts';

const begin = (store: ReturnType<typeof createAgentActivityStore>, id: string) => store.begin({ id, agent: 'codex', agentLabel: 'Codex', label: `Step ${id}`, prompt: 'Write it' });

test('a turn goes queued → running → done, and its stream is joined into readable pieces', () => {
  let clock = 1000;
  const store = createAgentActivityStore(() => clock);
  begin(store, 'a');
  assert.equal(store.get()[0].status, 'queued');
  clock = 2000;
  store.start('a');
  store.activity('a', [{ kind: 'thought', text: 'Plan ' }, { kind: 'thought', text: 'it.' }, { kind: 'text', text: 'Hel' }]);
  store.activity('a', [{ kind: 'text', text: 'lo' }]);
  store.activity('a', [{ kind: 'tool', id: 't1', title: 'Read file', status: 'pending' }]);
  store.activity('a', [{ kind: 'tool', id: 't1', status: 'failed' }]);
  store.activity('a', [{ kind: 'plan', entries: [{ content: 'one', status: 'pending' }] }, { kind: 'plan', entries: [{ content: 'one', status: 'completed' }] }]);
  clock = 5000;
  store.finish('a', 'done');
  const turn = store.get()[0];
  assert.equal(turn.status, 'done');
  assert.equal(turn.startedAt, 2000);
  assert.equal(turn.finishedAt, 5000);
  assert.deepEqual(turn.items, [
    { kind: 'thought', text: 'Plan it.' },
    { kind: 'text', text: 'Hello' },
    { kind: 'tool', id: 't1', title: 'Read file', status: 'failed' },
    { kind: 'plan', entries: [{ content: 'one', status: 'completed' }] },
  ]);
  assert.equal(turn.receivedChars, 13);
});

test('activity before start marks the turn running; unknown ids are ignored', () => {
  const store = createAgentActivityStore();
  begin(store, 'b');
  store.activity('b', [{ kind: 'text', text: 'x' }]);
  assert.equal(store.get()[0].status, 'running');
  store.activity('nope', [{ kind: 'text', text: 'x' }]);
  assert.equal(store.get().length, 1);
});

test('newest first, capped at MAX_TURNS; Clear keeps running turns', () => {
  const store = createAgentActivityStore();
  for (let i = 0; i < MAX_TURNS + 5; i += 1) begin(store, `t${i}`);
  assert.equal(store.get().length, MAX_TURNS);
  assert.equal(store.get()[0].id, `t${MAX_TURNS + 4}`);
  store.get().slice(1).forEach((turn) => store.finish(turn.id, 'failed', 'x'));
  store.clearFinished();
  assert.deepEqual(store.get().map((turn) => turn.id), [`t${MAX_TURNS + 4}`]);
});

test('a runaway reply keeps only its newest text in memory', () => {
  const store = createAgentActivityStore();
  begin(store, 'big');
  for (let i = 0; i < 30; i += 1) store.activity('big', [{ kind: 'text', text: String(i % 10).repeat(10_000) }]);
  const turn = store.get()[0];
  const kept = turn.items.reduce((sum, item) => sum + ('text' in item ? item.text.length : 0), 0);
  assert.ok(kept <= 200_000);
  assert.equal(turn.receivedChars, 300_000);
  const last = turn.items[turn.items.length - 1];
  assert.ok('text' in last && last.text.endsWith('9'.repeat(100)), 'the newest text is kept');
});

test('describeAgentPrompt names a step from its first meaningful line', () => {
  assert.equal(describeAgentPrompt('## Break this script into scenes\nINT. LAB'), 'Break this script into scenes');
  assert.equal(describeAgentPrompt(''), 'Text step');
  assert.ok(describeAgentPrompt('x'.repeat(200)).endsWith('…'));
});
