import test from 'node:test';
import assert from 'node:assert/strict';

import './imageGenTools.ts';
import './videoGenTools.ts';
import { createMcpHarness, createTestContext } from '../mcpHarness.ts';
import { registerLiveCommands } from '../liveCommands.ts';
import { applySettings, approvalKey, snapshotSettings, type LiveSetting } from '../livePageCore.ts';

/** Simulates a mounted page that uses the live-page protocol. */
function fakePage(ns: string, onAction: (action: string, args: Record<string, unknown>) => unknown) {
  const values: Record<string, unknown> = { prompt: '', modelId: 'gemini-pro', imageSize: '2K' };
  const settings: Record<string, LiveSetting> = {
    prompt: { value: '', set: ((v: string) => { values.prompt = v; }) as never, type: 'string' },
    modelId: { value: '', set: ((v: string) => { values.modelId = v; }) as never, type: 'string', options: ['gemini-pro', 'flux-pro'] },
    imageSize: { value: '', set: ((v: string) => { values.imageSize = v; }) as never, type: 'string', options: ['1K', '2K', '4K'] },
  };
  const sync = () => { for (const key of Object.keys(settings)) settings[key].value = values[key]; return snapshotSettings(settings); };
  const dispose = registerLiveCommands({
    [`${ns}.get`]: () => ({ settings: sync(), info: { status: 'idle' } }),
    [`${ns}.set`]: (args) => ({ changed: applySettings(settings, args.settings), settings: sync() }),
    [`${ns}.action`]: async (args) => {
      applySettings(settings, args.settings);
      const result = await onAction(String(args.action), args.args as Record<string, unknown>);
      return { result, settings: sync(), info: { status: 'Model failed: quota' } };
    },
  });
  return { values, dispose };
}

test('image and video page tools are published with paid/destructive markers', async () => {
  const { ctx } = createTestContext();
  const mcp = await createMcpHarness(ctx);
  try {
    const byName = new Map(mcp.list().map((tool) => [tool.name, tool]));
    for (const name of ['image_gen_get_state', 'image_gen_set', 'image_gen_generate', 'image_gen_relight', 'image_gen_add_reference', 'image_gen_director_plan', 'image_gen_start_lora_training', 'image_gen_comfy_start', 'image_gen_comfy_export_workflow', 'video_gen_get_state', 'video_gen_set', 'video_gen_generate', 'video_gen_set_frame', 'video_gen_set_audio', 'video_gen_burst_apply', 'video_gen_burst_analyze']) {
      assert.ok(byName.has(name), `${name} missing`);
    }
    assert.match(byName.get('image_gen_generate')!.description, /COSTS CREDITS/);
    assert.match(byName.get('video_gen_generate')!.description, /COSTS CREDITS/);
    assert.match(byName.get('image_gen_clear_moodboard')!.description, /DELETES/);
    assert.doesNotMatch(byName.get('image_gen_get_state')!.description, /COSTS CREDITS/);
  } finally {
    mcp.dispose();
  }
});

test('settings are validated; generate returns the new media item', async () => {
  const { ctx, state } = createTestContext();
  const page = fakePage('image_gen', (action) => {
    if (action === 'generate') state.mediaItems = [...state.mediaItems, { id: 'img-new', name: 'a.png', type: 'image', url: 'blob:a', source: 'generated' }];
    return null;
  });
  const mcp = await createMcpHarness(ctx);
  try {
    const bad = await mcp.call('image_gen_set', { settings: { modelId: 'nope' } });
    assert.equal(bad.ok, false);
    assert.match(String(bad.message), /must be one of/);
    const removed = await mcp.call('image_gen_set', { settings: { modelId: 'imagen' } });
    assert.equal(removed.ok, false);
    assert.match(String(removed.message), /Google removed Imagen 4/, 'an agent is told why (#76)');
    const unknown = await mcp.call('image_gen_set', { settings: { colour: 'red' } });
    assert.match(String(unknown.message), /Unknown setting/);

    const generated = await mcp.call('image_gen_generate', { confirm: true,  settings: { prompt: 'Neon stage, crowd', modelId: 'flux-pro' } });
    assert.equal(page.values.prompt, 'Neon stage, crowd');
    assert.equal((generated.mediaItems as Array<{ id: string }>)[0].id, 'img-new');
    assert.equal(state.activeWorkspace, 'EDIT', 'page was mounted: no navigation');
  } finally {
    page.dispose();
    mcp.dispose();
  }
});

test('a generate that adds nothing reports the page status as error', async () => {
  const { ctx } = createTestContext();
  const page = fakePage('video_gen', () => null);
  const mcp = await createMcpHarness(ctx);
  try {
    const failed = await mcp.call('video_gen_generate', { confirm: true,  settings: { prompt: 'x' } });
    assert.equal(failed.ok, false);
    assert.match(String(failed.message), /quota/);
  } finally {
    page.dispose();
    mcp.dispose();
  }
});

test('tools open the page when it is not mounted', async () => {
  const { ctx, state } = createTestContext();
  let page: ReturnType<typeof fakePage> | null = null;
  const original = ctx.actions.setActiveWorkspace;
  ctx.actions.setActiveWorkspace = (workspace) => {
    original(workspace);
    setTimeout(() => { page = fakePage('video_gen', () => ({ target: 'start' })); }, 20);
  };
  const mcp = await createMcpHarness(ctx);
  try {
    const result = await mcp.call('video_gen_set_frame', { target: 'start', url: 'https://x/frame.jpg' });
    assert.equal(result.ok, true);
    assert.equal(state.activeWorkspace, 'VIDEO_GEN');
  } finally {
    (page as ReturnType<typeof fakePage> | null)?.dispose();
    mcp.dispose();
  }
});

test('a paid button is pressed only after the yes of the user, who sees the model and the text that will run (#153)', async () => {
  const { ctx } = createTestContext();
  const pressed: string[] = [];
  const page = fakePage('video_gen', (action) => { pressed.push(action); });
  let answer = (): void | Promise<void> => { throw new Error('The user said no, so nothing was paid.'); };
  const mcp = await createMcpHarness(ctx, () => answer());
  const generate = () => mcp.call('video_gen_generate', { confirm: true, settings: { prompt: 'A storm', modelId: 'flux-pro' } });
  try {
    assert.deepEqual(await generate(), { ok: false, message: 'The user said no, so nothing was paid.' });
    assert.deepEqual(pressed, []);
    assert.deepEqual(mcp.asked.map(({ tool, quote: { basis: _basis, ...quote } }) => ({ tool, quote })), [{ tool: 'video_gen_generate', quote: { details: ['Model: flux-pro', 'Prompt: A storm'], price: null } }]);
    // Another call changes the page while the user decides: the yes was for something else, so they are asked again.
    let answers = 0;
    answer = async () => { answers += 1; if (answers === 1) await mcp.call('video_gen_set', { settings: { imageSize: '4K' } }); };
    await generate();
    assert.deepEqual([answers, pressed.length], [2, 1], 'also what the question does not show');
    answer = async () => { answers += 1; page.values.prompt = `Changed ${answers}`; };
    await mcp.call('video_gen_generate', { confirm: true });
    assert.equal(answers, 5);
    assert.equal(pressed.length, 1, 'it kept changing');
  } finally { page.dispose(); mcp.dispose(); }
});

test('the question has what goes with the request, the list price, and what is left out; the page gets what was approved (#267)', async () => {
  const { ctx } = createTestContext();
  const settings: Record<string, unknown> = { prompt: 'A storm', modelId: 'flux-pro', ...Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`filler${index}`, index])), directorScript: 'INT. BOAT' };
  const info = { sends: ['Length: as long as its audio', 'Resolution: 4k', 'Audio: voice.mp3 (900 KB)'], listPrice: { usd: null, text: 'more than US$ 2.37' }, costEstimate: { providerUsd: 0.0001 } };
  const sent: Array<Record<string, unknown>> = [];
  const dispose = registerLiveCommands(Object.fromEntries(['image_gen', 'video_gen'].flatMap((ns) => [[`${ns}.get`, () => ({ settings, info })], [`${ns}.action`, (args: Record<string, unknown>) => { sent.push(args); return { result: null, settings, info }; }]])));
  let swap: () => void = () => undefined;
  let answers = 0;
  const mcp = await createMcpHarness(ctx, () => { swap(); answers += 1; if (answers === 1) info.sends = ['Audio: other.mp3 (90000 KB)']; });
  try {
    await mcp.call('video_gen_generate', { confirm: true });
    assert.deepEqual(mcp.asked[0].quote.details, ['Model: flux-pro', 'Length: as long as its audio', 'Resolution: 4k', 'Audio: voice.mp3 (900 KB)', 'Prompt: A storm']);
    assert.equal(mcp.asked[0].quote.price, 'more than US$ 2.37', 'not the one of the rates of the project');
    assert.equal(answers, 2, 'other audio is another question');
    assert.equal(sent[0].approved, approvalKey(settings, info));
    // Another picture with the same name is another question, and the text that is really sent is the one shown.
    let swaps = 0;
    Object.assign(info, { sendsKey: [1], promptSent: ['Kling films these 1 segments, not the prompt:', 'Segment 1: A wolf'] });
    const before = mcp.asked.length;
    swap = () => { swaps += 1; if (swaps === 1) Object.assign(info, { sendsKey: [2] }); };
    await mcp.call('video_gen_generate', { confirm: true });
    assert.equal(mcp.asked.length, before + 2);
    assert.deepEqual(mcp.asked.at(-1)!.quote.details!.slice(-2), ['Kling films these 1 segments, not the prompt:', 'Segment 1: A wolf']);
    await mcp.call('image_gen_director_plan', { confirm: true });
    const { details } = mcp.asked.at(-1)!.quote;
    assert.equal(details![0], 'directorScript: INT. BOAT');
    assert.match(details!.at(-1)!, /^…and \d+ more settings/);
  } finally { dispose(); mcp.dispose(); }
});
