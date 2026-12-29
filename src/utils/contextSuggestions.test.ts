import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_CONTEXT_SCORE, pickContextSuggestions, pickContextVideoSuggestions, withoutSavedScores } from './contextSuggestions.ts';

const entry = (key: string, score: number, sourceKind: 'reference' | 'moodboard' | 'research' | 'shot' = 'reference', videoUrl?: string) =>
  ({ candidate: { key, sourceKind, videoUrl }, score });

test('weak matches are not kept just to fill two slots', () => {
  const ranked = [entry('reference:mara', 52), entry('reference:theo', 51), entry('moodboard:fog', 40)];
  assert.deepEqual(pickContextSuggestions(ranked), [], 'all below the minimum score');
});

test('strong matches are kept, with per-kind limits and no duplicates', () => {
  const ranked = [
    entry('reference:a', 80), entry('reference:a', 79), entry('reference:b', 75), entry('reference:c', 70), entry('reference:d', 69),
    entry('moodboard:x', 66, 'moodboard'), entry('shot:1', 60, 'shot'), entry('shot:2', 59, 'shot'), entry('research:r', MIN_CONTEXT_SCORE - 1, 'research'),
  ];
  assert.deepEqual(pickContextSuggestions(ranked).map((item) => item.candidate.key), ['reference:a', 'reference:b', 'reference:c', 'moodboard:x', 'shot:1']);
});

test('motion references from earlier takes need a strong match too', () => {
  const ranked = [entry('shot:1', 50, 'shot', 'v1.mp4'), entry('shot:2', 70, 'shot', 'v2.mp4'), entry('shot:2b', 65, 'shot', 'v2.mp4'), entry('shot:3', 60, 'shot', 'v3.mp4'), entry('ref', 90)];
  assert.deepEqual(pickContextVideoSuggestions(ranked).map((item) => item.candidate.videoUrl), ['v2.mp4', 'v3.mp4']);
  assert.deepEqual(pickContextVideoSuggestions([entry('shot:1', 50, 'shot', 'v1.mp4')]), [], 'the best weak video is no longer kept');
});

test('the score that earlier versions wrote into a saved shot goes, and what the user wrote stays (#193)', () => {
  const shot = {
    prompt: 'A sign that says Multimodal similarity', continuityRefinedPrompt: 'Multimodal similarity 89%. Multimodal similarity 7.5%. Teo waits.',
    contextReferences: [{ id: '1', purpose: 'Light of the harbour. Multimodal similarity 89%. Multimodal similarity 91%.' }, { id: '2', purpose: 'Keep the scar Multimodal similarity 60%. and the hat' }, { id: '3' }],
    filmingReferences: [{ id: '4', purpose: 'Pose Multimodal similarity 70%.' }],
    takeRecords: { 'a.mp4': { prompt: 'Sent. Multimodal similarity 70%.', basePrompt: 'Slow push. Multimodal similarity 70%.' }, 'b.mp4': null },
  };
  assert.deepEqual(withoutSavedScores(shot), {
    prompt: 'A sign that says Multimodal similarity', continuityRefinedPrompt: 'Teo waits.',
    contextReferences: [{ id: '1', purpose: 'Light of the harbour.' }, { id: '2', purpose: 'Keep the scar and the hat' }, { id: '3' }],
    filmingReferences: [{ id: '4', purpose: 'Pose' }],
    takeRecords: { 'a.mp4': { prompt: 'Sent. Multimodal similarity 70%.', basePrompt: 'Slow push.' }, 'b.mp4': null },
  });
  const clean = { contextReferences: [{ id: '1', purpose: 'Match the 89%.' }], filmingReferences: undefined };
  assert.equal(withoutSavedScores(clean), clean, 'the same shot when there is nothing to take out');
  const started = performance.now();
  withoutSavedScores({ continuityRefinedPrompt: `${' '.repeat(300_000)}x${'Multimodal similarity 1'.repeat(20_000)}` });
  assert.ok(performance.now() - started < 1000, 'a very long text does not stop the page');
});
