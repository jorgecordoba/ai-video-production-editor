import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_ROUNDS, runAssistantTurn, type ToolAnswer } from './assistantTurn.ts';

const call = { id: '1', name: 'addTrack', args: {} };
const turn = (over: Partial<Parameters<typeof runAssistantTurn>[0]> = {}) => {
  const seen = { asked: 0, used: 0, results: [] as ToolAnswer[][] };
  const run = runAssistantTurn({
    ask: async () => { seen.asked += 1; return { functionCalls: [call, call] }; },
    use: async () => { seen.used += 1; return { success: true }; },
    answered: (_answer, results) => { seen.results.push(results); },
    isStopped: () => false,
    ...over,
  });
  return { seen, run };
};

test('a model that only asks for tools does not go on for ever: each round is paid (#277)', async () => {
  const { seen, run } = turn();
  assert.deepEqual(await run, { end: 'too long' });
  assert.deepEqual([seen.asked, seen.used], [MOST_ROUNDS, MOST_ROUNDS * 2]);
});

test('it ends with the answer', async () => {
  const answers = [{ functionCalls: [call] }, { text: 'Done', functionCalls: [] }];
  assert.deepEqual(await turn({ ask: async () => answers.shift()! }).run, { end: 'answer', answer: { text: 'Done', functionCalls: [] } });
});

test('stopped in the middle of its tools, the rest are not used and the model is not asked again (#277)', async () => {
  let isStopped = false;
  let used = 0;
  const { seen, run } = turn({ isStopped: () => isStopped, use: async () => { used += 1; isStopped = true; return { success: true }; } });
  assert.deepEqual(await run, { end: 'stopped' });
  assert.deepEqual([seen.asked, used], [1, 1]);
  // Each request of the model still has its answer.
  assert.equal(seen.results[0].length, 2);
  assert.match(JSON.stringify(seen.results[0][1]), /stopped the assistant/);
});

test('stopped while the model thinks, nothing of what it asks for is done', async () => {
  let isStopped = false;
  const { seen, run } = turn({ isStopped: () => isStopped, ask: async () => { isStopped = true; return { functionCalls: [call] }; } });
  assert.deepEqual(await run, { end: 'stopped' });
  assert.deepEqual([seen.used, seen.results.length], [0, 0]);
});
