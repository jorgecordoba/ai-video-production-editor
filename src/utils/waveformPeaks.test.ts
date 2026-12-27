import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waveformPeaks } from './waveformPeaks.ts';

test('the loudest part of a wave is 1, and a silent or very short sound is flat', () => {
  assert.deepEqual(waveformPeaks([0.1, -0.1, 0.4, -0.4], 2), [0.25, 1]);
  assert.deepEqual(waveformPeaks([0, 0, 0, 0], 2), [0, 0]);
  assert.deepEqual(waveformPeaks([0.5], 2), [0, 0]);
});
