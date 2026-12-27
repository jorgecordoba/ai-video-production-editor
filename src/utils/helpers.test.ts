import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getVideoDuration } from './helpers.ts';

test('a video that never answers does not hold a paid result for ever (#75)', async (t) => {
  const page = globalThis as unknown as { document?: unknown };
  const before = page.document;
  const videos: Array<{ duration: number; onloadedmetadata?: () => void }> = [];
  page.document = { createElement: () => { const video = { duration: 2.1 }; videos.push(video); return video; } };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const silent = assert.rejects(getVideoDuration('blob:silent'), /did not report its length/);
    t.mock.timers.tick(30_000);
    await silent;
    const read = getVideoDuration('blob:good');
    videos[1].onloadedmetadata?.();
    assert.equal(await read, 2.1);
  } finally { page.document = before; }
});
