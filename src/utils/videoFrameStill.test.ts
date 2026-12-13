import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampFrameTime, dataUrlToBytes, frameStillFileName, frameTimecode, isTaintedCanvasError, pngSize } from './videoFrameStill.ts';

test('clampFrameTime keeps the time inside the video', () => {
  assert.equal(clampFrameTime(2.5, 10), 2.5);
  assert.equal(clampFrameTime(-1, 10), 0);
  assert.equal(clampFrameTime(Number.NaN, 10), 0);
  assert.equal(clampFrameTime(Number.POSITIVE_INFINITY, 10), 0);
  assert.equal(clampFrameTime(12, 10), 9.999, 'just before the end, where a frame is shown');
  assert.equal(clampFrameTime(12), 12, 'unknown duration: not clamped above');
  assert.equal(clampFrameTime(3, Number.NaN), 3);
  assert.equal(clampFrameTime(0.5, 0.0005), 0);
});

test('frame file name: clip name without extension, timecode without colons, .png', () => {
  assert.equal(frameTimecode(65.25), '00-01-05-250');
  assert.equal(frameTimecode(3725.0006), '01-02-05-001');
  assert.equal(frameStillFileName('shot_03_video_v2.mp4', 5.04), 'shot_03_video_v2_frame_00-00-05-040.png');
  assert.equal(frameStillFileName('My clip: take 1?.mov', 0), 'My_clip_take_1_frame_00-00-00-000.png');
  assert.equal(frameStillFileName('a/b\\c.webm', 1), 'a_b_c_frame_00-00-01-000.png');
  assert.equal(frameStillFileName('', 1), 'clip_frame_00-00-01-000.png');
  assert.equal(frameStillFileName('...', 1), 'clip_frame_00-00-01-000.png');
  assert.equal(frameStillFileName('evil\u202Egnp.mp4', 1), 'evil_gnp_frame_00-00-01-000.png', 'no BiDi overrides in the name');
});

// 1×1 PNG and a 3×2 header-only PNG.
const PNG_1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('data URL to bytes, and the PNG size from its header', () => {
  const { mime, bytes } = dataUrlToBytes(PNG_1x1);
  assert.equal(mime, 'image/png');
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.deepEqual(pngSize(bytes), { width: 1, height: 1 });
  const header = new Uint8Array(24);
  header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(header.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452); // "IHDR"
  view.setUint32(16, 3840);
  view.setUint32(20, 2160);
  assert.deepEqual(pngSize(header), { width: 3840, height: 2160 });
  view.setUint32(16, 0);
  assert.equal(pngSize(header), null, 'a 0-pixel image is not a frame');
  view.setUint32(16, 3840);
  view.setUint32(12, 0x49444154); // "IDAT" first: not a valid PNG
  assert.equal(pngSize(header), null);
  assert.equal(pngSize(new TextEncoder().encode('not a png at all, really')), null);
  assert.deepEqual([...dataUrlToBytes('data:,a%20b').bytes], [0x61, 0x20, 0x62]);
  assert.equal(dataUrlToBytes('data:image/jpeg;name=x;base64,/9j/').mime, 'image/jpeg');
  assert.throws(() => dataUrlToBytes('https://example.com/a.png'), /Not a data URL/);
});

test('tainted canvas errors are recognised', () => {
  assert.equal(isTaintedCanvasError(Object.assign(new Error('x'), { name: 'SecurityError' })), true);
  assert.equal(isTaintedCanvasError(new Error("Failed to execute 'toDataURL': Tainted canvases may not be exported.")), true);
  assert.equal(isTaintedCanvasError(new Error('Frame extraction timed out')), false);
  assert.equal(isTaintedCanvasError(null), false);
});
