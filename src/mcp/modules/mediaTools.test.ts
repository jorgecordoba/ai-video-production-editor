import { serveFolder } from '../../utils/fileUrl.ts';
import test from 'node:test';
import assert from 'node:assert/strict';

import { saveFrameTool } from './mediaTools.ts';
import { createMcpHarness, createTestContext } from '../mcpHarness.ts';
import type { MediaItem, TimelineClip } from '../../types.ts';

const media = (id: string, type: MediaItem['type']): MediaItem => ({ id, name: `${id}.${type === 'audio' ? 'wav' : 'mov'}`, type, url: `blob:${id}`, source: 'upload', duration: 4 });
const clip = (id: string, mediaId: string): TimelineClip => ({ id, mediaId, trackId: 'v1', start: 0, end: 4, duration: 4, speed: 1, effect: null });

test('media_list_project reads project media and timeline usage', async () => {
  const { ctx } = createTestContext({ mediaItems: [media('m1', 'video'), media('m2', 'audio')], timelineClips: [clip('c1', 'm1'), clip('c2', 'm1')] });
  const mcp = await createMcpHarness(ctx);
  try {
    const all = await mcp.call('media_list_project');
    assert.equal(all.count, 2);
    assert.equal((all.items as Array<{ clipsOnTimeline: number }>)[0].clipsOnTimeline, 2);
    const audio = await mcp.call('media_list_project', { kind: 'audio' });
    assert.deepEqual((audio.items as Array<{ mediaId: string }>).map((item) => item.mediaId), ['m2']);
  } finally {
    mcp.dispose();
  }
});

test('media_import takes paths and addresses, and tells which could not be read', async () => {
  const { ctx, state } = createTestContext();
  const asked: string[] = [];
  ctx.actions.importMedia = async (url) => {
    asked.push(url);
    if (url.endsWith('bad.mp4')) throw new Error('It could not be read.');
    const item = media(`m${asked.length}`, 'video');
    state.mediaItems = [...state.mediaItems, item];
    return item;
  };
  const mcp = await createMcpHarness(ctx);
  try {
    const made = await mcp.call('media_import', { paths: ['/footage/día #1.mp4', '/footage/bad.mp4'], urls: ['https://example.com/a.mp4', 7] });
    assert.deepEqual(asked, ['file:///footage/d%C3%ADa%20%231.mp4', 'file:///footage/bad.mp4', 'https://example.com/a.mp4']);
    assert.deepEqual((made.imported as Array<{ mediaId: string }>).map((entry) => entry.mediaId), ['m1', 'm3']);
    assert.deepEqual(made.failed, [{ file: 'file:///footage/bad.mp4', reason: 'It could not be read.' }]);
    assert.equal((await mcp.call('media_import', { paths: ['/footage/bad.mp4'] })).ok, false);
    // In the browser version a file is played from the server, or not at all.
    serveFolder('file:///films/one', 'http://127.0.0.1:4310/api/v1/projects', 'one');
    await mcp.call('media_import', { paths: ['/films/one/media/a ñ.mp4'] });
    assert.equal(asked.at(-1), 'http://127.0.0.1:4310/api/v1/projects/one/files/media/a%20%C3%B1.mp4');
    assert.equal((await mcp.call('media_import', {})).ok, false);
    // Another project opened meanwhile gets none of them.
    ctx.actions.importMedia = async () => { state.projectPath = '/other'; return media('x', 'image'); };
    const switched = await mcp.call('media_import', { urls: ['https://example.com/a.png', 'https://example.com/b.png'] });
    assert.equal((switched.failed as unknown[]).length, 1);
  } finally {
    mcp.dispose();
  }
});

test('media_save_frame: checks the media, passes the project path and adds the new image', async () => {
  const video: MediaItem = { id: 'v1', name: 'take.mp4', type: 'video', url: 'file:///p/media/videos/take.mp4', sourceUrl: 'file:///footage/take.mov', source: 'upload', duration: 4 };
  const still: MediaItem = { id: 'img1', name: 'take.mp4', type: 'image', url: 'file:///p/s.png', source: 'upload' };
  const { state, ctx } = createTestContext({ mediaItems: [video, still], projectPath: '/p' });
  const calls: unknown[] = [];
  const save = async (input: { source: { id: string; name: string; url: string; duration?: number }; time: number; projectPath?: string | null }) => {
    calls.push(input);
    return { item: { id: 'frame-1', name: 'take_frame_00-00-01-500.png', type: 'image' as const, url: 'file:///p/media/images/f.png', source: 'generated' as const }, width: 1920, height: 1080, savedToDisk: true, fromProxy: false };
  };
  const result = await saveFrameTool({ mediaId: 'v1', time: 1.5 }, ctx, { save: save as never });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{ source: { id: 'v1', name: 'take.mp4', url: 'file:///p/media/videos/take.mp4', originalUrl: 'file:///footage/take.mov', duration: 4 }, time: 1.5, projectPath: '/p' }], 'the original file is tried before the proxy');
  assert.equal(state.mediaItems.at(-1)?.id, 'frame-1');
  assert.equal(result.width, 1920);
  assert.equal((await saveFrameTool({ mediaId: 'img1' }, ctx, { save: save as never })).ok, false);
  assert.equal((await saveFrameTool({ mediaId: 'nope' }, ctx, { save: save as never })).ok, false);
  const failing = async () => { throw new Error('boom'); };
  assert.match(String((await saveFrameTool({ mediaId: 'v1' }, ctx, { save: failing as never })).message), /Could not save the frame: boom/);
  assert.equal(state.mediaItems.length, 3, 'nothing added on failure');
  for (const time of [-1, 1e9, 'x']) assert.equal((await saveFrameTool({ mediaId: 'v1', time }, ctx, { save: save as never })).ok, false, `time ${time} refused`);
  // The same project reopened (or the clip relinked) while capturing: same id, another file.
  const relinking = async (input: Parameters<typeof save>[0]) => {
    const result = await save(input);
    state.mediaItems = state.mediaItems.map((entry) => (entry.id === 'v1' ? { ...entry, url: 'file:///p/media/videos/other.mp4' } : entry));
    return result;
  };
  const before = state.mediaItems.length;
  assert.equal((await saveFrameTool({ mediaId: 'v1' }, ctx, { save: relinking as never })).ok, false, 'a relinked clip is refused');
  assert.equal(state.mediaItems.length, before);
  // Another project opened while the frame was captured: the frame is not added to it.
  const switching = async (input: Parameters<typeof save>[0]) => { const result = await save(input); state.projectPath = '/other'; state.mediaItems = []; return result; };
  const switched = await saveFrameTool({ mediaId: 'v1' }, ctx, { save: switching as never });
  assert.equal(switched.ok, false);
  assert.match(String(switched.message), /project changed/);
  assert.equal(state.mediaItems.length, 0);
});
