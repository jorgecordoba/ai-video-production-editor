import test from 'node:test';
import assert from 'node:assert/strict';

test('a time between two frames has the timecode of the one on screen', async () => {
  const { formatTimecode } = await import('./timecode.ts');
  assert.equal(formatTimecode(44.9 / 24, 24), '00:00:01:20');
  for (let frame = 0; frame < 2000; frame += 1) assert.equal(formatTimecode(Number((frame / 24).toFixed(6)), 24), formatTimecode(frame / 24 + 0.001, 24));
});
