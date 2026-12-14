import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_CONTEXT_SCORE, pickContextSuggestions, pickContextVideoSuggestions } from './contextSuggestions.ts';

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
