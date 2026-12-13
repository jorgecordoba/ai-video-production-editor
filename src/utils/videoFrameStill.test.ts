import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampFrameTime, dataUrlToBytes, frameStillFileName, frameTimecode, frameErrorNotice, frameSaveBlocker, isTaintedCanvasError, localOriginalUrl, noticeText, pngSize, projectChangedFrameNotice, savedFrameNotice } from './videoFrameStill.ts';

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

test('frame notices: size, proxy and disk state; project switch names the folder only when written', () => {
  assert.equal(savedFrameNotice({ name: 'a_frame_00-00-01-500.png', width: 1920, height: 1080, fromProxy: false, savedToDisk: true }), 'Saved a_frame_00-00-01-500.png (1920×1080)');
  assert.equal(
    savedFrameNotice({ name: 'a.png', width: 1280, height: 720, fromProxy: true, savedToDisk: false }),
    'Saved a.png (1280×720) · from the proxy: the original could not be decoded here · written to disk at the next save',
  );
  assert.equal(projectChangedFrameNotice(true, '/p'), 'The project changed while the frame was saved, so it was not added here (the file is in /p/media/images).');
  assert.equal(projectChangedFrameNotice(false, '/p'), 'The project changed while the frame was saved, so it was not added here.');
  assert.equal(projectChangedFrameNotice(true, null), 'The project changed while the frame was saved, so it was not added here.');
});

test('frameSaveBlocker: another session (folder or writer) refuses; no picture yet waits', () => {
  const writerA = () => undefined;
  const writerB = () => undefined;
  assert.equal(frameSaveBlocker({ projectPath: '/a', add: writerA }, { projectPath: '/a', add: writerA }, 4), null);
  assert.equal(frameSaveBlocker({ projectPath: '/a', add: writerA }, { projectPath: '/b', add: writerA }, 4), 'project-changed');
  assert.equal(frameSaveBlocker({ projectPath: '/a', add: writerA }, { projectPath: '/a', add: writerB }, 4), 'project-changed', 'same folder reopened = new session');
  assert.equal(frameSaveBlocker({ projectPath: '/a', add: writerA }, { projectPath: null, add: writerB }, 4), 'project-changed', 'project closed');
  assert.equal(frameSaveBlocker({ projectPath: null, add: writerA }, { projectPath: undefined, add: writerA }, 4), null, 'unsaved project: null and undefined are the same');
  assert.equal(frameSaveBlocker({ projectPath: '/a', add: writerA }, { projectPath: '/a', add: writerA }, 1), 'loading');
  assert.equal(frameSaveBlocker({ projectPath: '/a', add: writerA }, { projectPath: '/a', add: writerA }, undefined), 'loading');
});

test('localOriginalUrl: only a local file other than the played one', () => {
  assert.equal(localOriginalUrl('file:///p/proxy.mp4', 'file:///footage/a.mov'), 'file:///footage/a.mov');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'file:///p/a.mp4'), undefined, 'same file');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'https://example.com/page'), undefined, 'web page (search/moodboard source)');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'http://127.0.0.1:8080/admin'), undefined, 'no silent request to a URL from a project file');
  assert.equal(localOriginalUrl('file:///p/a.mp4', undefined), undefined);
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'file:///C:/footage/a.mov'), 'file:///C:/footage/a.mov', 'Windows drive path');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'file://localhost/footage/a.mov'), 'file://localhost/footage/a.mov');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'file://server/share/a.mov'), undefined, 'UNC host');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'file:////server/share/a.mov'), undefined, 'UNC as // path');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'file:///%5C%5Cserver/share/a.mov'), undefined, 'UNC as encoded backslashes');
  assert.equal(localOriginalUrl('file:///p/a.mp4', 'not a url'), undefined);
});

test('notice text: control and BiDi characters removed, long text capped', () => {
  assert.equal(noticeText('a\u202Eb\nc'), 'a b c');
  assert.equal(noticeText('x'.repeat(400)).length, 300);
  assert.equal(noticeText('a\u200Fb\u061Cc\u200Ed'), 'a b c d', 'bidi marks');
  assert.equal(frameErrorNotice(new Error('')), 'Could not save the frame: unknown error');
  assert.equal(frameErrorNotice(new Error('bad\u2066 thing')), 'Could not save the frame: bad thing');
  assert.match(projectChangedFrameNotice(true, '/p\u202Eevil'), /\/p evil\/media\/images/);
});
