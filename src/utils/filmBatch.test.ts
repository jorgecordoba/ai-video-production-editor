import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFilmBatch } from './filmBatch.ts';

test('Film all counts only filmed shots and stops on Cancel (review 6, M3)', async () => {
  const filmed: number[] = [];
  const film = async (shot: number) => {
    if (shot === 2) throw new Error('Runway: content moderation');
    if (shot === 3) return false;
    if (shot === 4) throw new Error('Cancelled.');
    filmed.push(shot);
    return true;
  };
  const result = await runFilmBatch([1, 2, 3, 4, 5], film, String);
  assert.equal(result.generatedCount, 1);
  assert.deepEqual(filmed, [1], 'shot 5 is not filmed (and paid) after the cancel');
  assert.equal(result.stopped, true);
  assert.deepEqual(result.failures, [
    'Shot 2: Runway: content moderation',
    'Shot 3: nothing was filmed (no storyboard or start frame).',
    'Shot 4: Cancelled.',
    'The rest of the batch was stopped.',
  ]);
  const aborted = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
  assert.equal((await runFilmBatch([1, 2], async (shot) => { if (shot === 1) throw aborted; return true; }, String)).generatedCount, 0);
});
