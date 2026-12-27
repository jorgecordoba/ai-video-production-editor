import test from 'node:test';
import assert from 'node:assert/strict';

import './vrTools.ts';
import { createMcpHarness, createTestContext } from '../mcpHarness.ts';
import type { TimelineClip } from '../../types.ts';
import { getFxDefinition, resolveParamsAtTime } from '../../fx/registry.ts';
import { VR360_REFRAME_ID } from '../../fx/effects/vr360Reframe/index.ts';

const clip = (id: string): TimelineClip => ({ id, mediaId: 'm1', trackId: 'v1', start: 0, end: 10, duration: 10, speed: 1, effect: null });

test('360° Reframe is a registered, keyframeable GPU effect', () => {
  const definition = getFxDefinition(VR360_REFRAME_ID);
  assert.ok(definition);
  assert.equal(definition!.category, 'vr');
  for (const id of ['yaw', 'pitch', 'roll', 'fov']) assert.equal(definition!.params.find((p) => p.id === id)?.type, 'float');
  const uniforms = definition!.passes[0].uniforms!({ yaw: 90, fov: 90, outputAspect: 1 }, { width: 400, height: 200, frameIndex: 0, time: 0, quality: 'full' });
  assert.ok(Math.abs((uniforms.vr_view as number[])[0] - Math.PI / 2) < 1e-12);
  assert.deepEqual((uniforms.vr_rect as number[]).map((v) => Math.round(v)), [22, 0, 356, 200]);
});

test('vr tools: add reframe, aim it, keyframe a camera move, look-at maths', async () => {
  const { ctx, state } = createTestContext({ timelineClips: [clip('c1')], selectedClipId: 'c1' });
  const mcp = await createMcpHarness(ctx);
  try {
    const names = mcp.list().map((tool) => tool.name);
    for (const name of ['vr_reframe_add', 'vr_reframe_get', 'vr_reframe_set_view', 'vr_look_at', 'vr_spherical_metadata']) assert.ok(names.includes(name), `${name} missing`);

    const added = await mcp.call('vr_reframe_add', { preset: 'scope-239', yaw: 30 });
    assert.equal(added.ok, true);
    const instance = state.timelineClips[0].fxStack![0];
    assert.equal(instance.effectId, VR360_REFRAME_ID);
    assert.equal(instance.params.yaw, 30);
    assert.equal(instance.params.outputAspect, 3);

    await mcp.call('vr_reframe_set_view', { pitch: 10 });
    assert.equal(state.timelineClips[0].fxStack![0].params.pitch, 10);

    await mcp.call('vr_reframe_set_view', { yaw: 0, time: 0 });
    await mcp.call('vr_reframe_set_view', { yaw: 90, fov: 60, time: 4 });
    const keyed = state.timelineClips[0].fxStack![0];
    assert.equal(keyed.keyframes?.yaw?.length, 2);
    assert.equal(resolveParamsAtTime(keyed, 4).yaw, 90);
    const mid = Number(resolveParamsAtTime(keyed, 2).yaw);
    assert.ok(mid > 0 && mid < 90, `mid ${mid}`);

    const animated = await mcp.call('vr_reframe_set_view', { yaw: 10 });
    assert.equal(animated.ok, false);
    assert.match(String(animated.message), /animated/);

    const lookAt = await mcp.call('vr_reframe_set_view', { u: 0.75, v: 0.5, time: 6 });
    assert.equal(lookAt.ok, true);
    assert.equal(resolveParamsAtTime(state.timelineClips[0].fxStack![0], 6).yaw, 90);

    const got = await mcp.call('vr_reframe_get', {});
    assert.equal((got.keyframes as Record<string, unknown[]>).yaw.length, 3);

    const maths = await mcp.call('vr_look_at', { x: 2879.5, y: 479.5, width: 3840, height: 1920 });
    assert.ok(Math.abs(Number(maths.yaw) - 90) < 1e-9);
    assert.ok(Math.abs(Number(maths.pitch) - 45) < 1e-9);

    const noDesktop = await mcp.call('vr_spherical_metadata', { inputPath: 'x.mp4' });
    assert.equal(noDesktop.ok, false);
  } finally {
    mcp.dispose();
  }
});

test('vr_spherical_metadata writes the file as base64, the only form of bytes the app takes (#81)', async () => {
  const box = (type: string, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + body.length, 0);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const zeros = (size: number) => Buffer.alloc(size);
  const stsd = box('stsd', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), box('avc1', zeros(70), box('avcC', Buffer.from([1, 2, 3]))));
  const hdlr = box('hdlr', zeros(8), Buffer.from('vide'), zeros(18));
  const video = Buffer.concat([box('ftyp', Buffer.from('isom'), zeros(4)), box('moov', box('trak', box('mdia', hdlr, box('minf', box('stbl', stsd, box('stco', zeros(8))))))), box('mdat', Buffer.from('FRAMES'))]);
  const written: Array<Record<string, string>> = [];
  const holder = globalThis as { window?: unknown };
  const before = holder.window;
  const mcp = await createMcpHarness(createTestContext({}).ctx);
  holder.window = Object.assign(Object.create((before as object) ?? null), { electron: { project: {
    readFile: async () => new Uint8Array(video),
    writeProjectFile: async (payload: Record<string, string>) => { written.push(payload); return { ok: true }; },
  } } });
  try {
    const result = await mcp.call('vr_spherical_metadata', { inputPath: '/v/a.mp4', stereo: 'top-bottom' });
    assert.equal(result.ok, true, String(result.message));
    assert.equal(`${written[0].folderPath}/${written[0].relativePath}`, '/v/a_360.mp4');
    assert.equal(written[0].encoding, 'base64');
    assert.equal(typeof written[0].data, 'string');
    for (const [outputPath, folder, name] of [['C:\\b.mp4', 'C:\\', 'b.mp4'], ['C:\\v\\b.mp4', 'C:\\v', 'b.mp4'], ['/b.mp4', '/', 'b.mp4'], ['/v/..\\b.mp4', '/v', '..\\b.mp4']]) {
      await mcp.call('vr_spherical_metadata', { inputPath: '/v/a.mp4', outputPath });
      assert.deepEqual([written.at(-1)!.folderPath, written.at(-1)!.relativePath], [folder, name]);
    }
    assert.equal(Buffer.from(written[0].data, 'base64').length, result.bytes);
  } finally {
    holder.window = before;
    mcp.dispose();
  }
});
