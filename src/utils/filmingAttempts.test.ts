import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFilmingAttempts } from './filmingAttempts.ts';

type Review = { score: number; status: string };

const setup = (renders: Array<string | Error>, reviews: Review[]) => {
  const calls: string[] = [];
  let r = 0;
  let v = 0;
  return {
    calls,
    options: {
      initialPrompt: 'walk',
      totalAttempts: 3,
      preparePrompt: (prompt: string) => `${prompt} [16:9]`,
      render: async (prompt: string) => {
        calls.push(`render ${prompt}`);
        const next = renders[r++];
        if (next instanceof Error) throw next;
        return next;
      },
      review: async () => reviews[v++] ?? null,
      refine: async (current: string) => ({ shouldRetry: true, refinedPrompt: `${current}+`, summary: `refined ${current}` }),
    },
  };
};

test('a later pass that fails keeps the video already rendered (it is paid)', async () => {
  const { options } = setup(['take-1.mp4', new Error('Runway: content moderation')], [{ score: 40, status: 'drift' }]);
  const result = await runFilmingAttempts(options);
  assert.deepEqual(result.attempts.map((attempt) => attempt.video), ['take-1.mp4']);
  assert.equal(result.bestIndex, 0);
  assert.equal(result.failedPass, 2);
  assert.match(String((result.failure as Error).message), /moderation/);
});

test('the first pass failing still throws: there is nothing to keep', async () => {
  const { options } = setup([new Error('network down')], []);
  await assert.rejects(() => runFilmingAttempts(options), /network down/);
});

test('passes refine the prompt and the best review wins (later wins ties)', async () => {
  const { options, calls } = setup(['a.mp4', 'b.mp4', 'c.mp4'], [{ score: 40, status: 'drift' }, { score: 70, status: 'drift' }, { score: 70, status: 'drift' }]);
  const result = await runFilmingAttempts(options);
  assert.deepEqual(calls, ['render walk [16:9]', 'render walk+ [16:9]', 'render walk++ [16:9]']);
  assert.equal(result.attempts.length, 3);
  assert.equal(result.bestIndex, 2);
  assert.equal(result.failure, undefined);
  assert.equal(result.attempts[0].refinementSummary, 'refined walk');
});

test('an aligned review or a refine error ends the passes early', async () => {
  const aligned = setup(['a.mp4', 'b.mp4'], [{ score: 95, status: 'aligned' }]);
  assert.equal((await runFilmingAttempts(aligned.options)).attempts.length, 1);
  const broken = setup(['a.mp4', 'b.mp4'], [{ score: 40, status: 'drift' }]);
  let refineError: unknown;
  const result = await runFilmingAttempts({ ...broken.options, refine: async () => { throw new Error('gemini down'); }, onRefineError: (error) => { refineError = error; } });
  assert.equal(result.attempts.length, 1);
  assert.match(String((refineError as Error).message), /gemini down/);
});
