import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertNotRemoved, offeredNames, removedModel, removedInPipeline, removedReason, stillOffered } from './removedModels.ts';
import { groupModels } from './modelHosts.ts';
import { resolveImageModelHost, type ImageHostEnv } from './imageModelHosts.ts';
import { AI_EFFECT_TOOLS } from '../mcp/modules/editPanelsTools.ts';

const env: ImageHostEnv = {
  hasKey: () => true, googleProvider: 'gemini', catalogHost: () => 'fal', byteDanceOnBytePlus: () => false,
  magi2Preference: 'auto', isRunwayModel: () => false, isCatalogModel: () => false, midjourneyAvailable: true,
};
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a removed model leaves the pickers; a project that chose it sees why it cannot run (#76)', () => {
  const options = [{ id: 'imagen', label: 'Imagen 4' }, { id: 'nano', label: 'Nano Banana 2' }];
  assert.deepEqual(stillOffered(options).map((option) => option.id), ['nano']);

  const chosen = groupModels(options, 'imagen', (id) => resolveImageModelHost(id, env));
  assert.deepEqual(chosen.groups.flatMap((group) => group.options.map((option) => option.id)), ['nano']);
  assert.equal(chosen.selectedUnavailable?.blockedBy, 'removed');
  assert.match(chosen.selectedUnavailable?.reason || '', /Google removed Imagen 4 on 2026-08-17\. Use Nano Banana/);
  const off = resolveImageModelHost('imagen', { ...env, toggles: { offHosts: ['gemini'], offModels: ['imagen'] } });
  assert.equal(off.blockedBy, 'removed', 'turning the provider on again would not help');
  const other = groupModels(options, 'nano', (id) => resolveImageModelHost(id, env));
  assert.equal(other.selectedUnavailable, null);
  assert.equal(other.hidden.length, 0, 'adding a key would not bring it back, so it is not counted as hidden');

  assert.deepEqual(offeredNames(['Imagen', 'Flux'], 'Flux'), ['Flux']);
  assert.deepEqual(offeredNames(['Imagen', 'Flux'], 'Imagen'), ['Imagen', 'Flux'], 'a saved graph keeps its choice');
});

test('the services refuse a removed model and let the others through (#76)', () => {
  assert.throws(() => assertNotRemoved('fal-ai/qwen-image-2.1/edit'), /Nothing was sent/);
  for (const id of ['qwen/qwen-image-2512', 'google/gemini-3-pro', 'constructor', '']) assert.doesNotThrow(() => assertNotRemoved(id), id);
  assert.equal(removedReason(undefined), null);
  // geminiService cannot be loaded here: its check stays before the request.
  assert.match(source('../services/geminiService.ts'), /assertNotRemoved\('imagen-4\.0-generate-001'\);[\s\S]{0,400}generateImages\(/);
});

test('nothing chooses a removed model on its own (#76)', () => {
  for (const { args } of Object.values(AI_EFFECT_TOOLS)) {
    const id = (args.settings as { modelId?: string } | undefined)?.modelId;
    assert.equal(removedModel(id), undefined, id);
  }
  // Defaults of the node graph and of the AI Design canvas, and the smart router of Image Gen.
  assert.doesNotMatch(source('../workspaces/NodeWorkspace.tsx'), /selected: 'Imagen'/);
  assert.doesNotMatch(source('../App.tsx'), /generateImageWithImagen/);
  assert.doesNotMatch(source('./modelAutoSelect.ts'), /'(imagen|qwen-multiangle-fal|gpt-image-1[.-]5)'/);
});

test('a pipeline with a removed model is refused before the steps in front of it are paid (#76 review)', () => {
  const nodes = [
    { id: 'flux', data: { selected: 'Flux' } },
    { id: 'face', data: { params: { model: 'restoreformer' } } },
    { id: 'depth', data: { params: { model: 'dpt' } } },
    { id: 'alone', data: { selected: 'Flux' } },
  ];
  const edges = [{ source: 'flux', target: 'face' }, { source: 'face', target: 'out' }, { source: 'out', target: 'flux' }];
  assert.match(removedInPipeline('out', nodes, edges) || '', /^face: Replicate removed RestoreFormer\. Use GFPGAN/);
  assert.match(removedInPipeline('depth', nodes, edges) || '', /removed DPT depth/, 'a saved depth node is not moved to another model');
  assert.equal(removedInPipeline('alone', nodes, edges), null, 'the other pipelines still run');
});

test('agents are not offered removed models, and the new rates do not hide behind saved ones (#76 review)', () => {
  for (const page of ['ImageGeneration', 'VideoGeneration']) {
    const text = source(`../workspaces/${page}Workspace.tsx`);
    assert.match(text, /options: stillOffered\(MODEL_OPTIONS\)/, page);
    assert.match(text, /models: stillOffered\(MODEL_OPTIONS\)/, page);
  }
  // A project keeps its saved rates by id: a new model needs a new id.
  const app = source('../App.tsx');
  assert.match(app, /id: 'replicate-rife', provider: 'replicate', model: 'sczhou\/rife'/);
  assert.match(app, /id: 'replicate-rife-interpolation', provider: 'replicate', model: 'pollinations\/rife-video-interpolation'/);
  assert.match(app, /id: 'replicate-demucs-stems', provider: 'replicate', model: 'ryan5453\/demucs'/);
});

test('an old node graph with Rodin 3D says that it is gone (#106)', () => {
  assert.match(removedReason('Rodin 3D') || '', /^This version of the app removed Rodin 3D\. Use an image model instead/);
  assert.deepEqual(offeredNames(['Flux', 'Rodin 3D']), ['Flux']);
  assert.deepEqual(offeredNames(['Flux', 'Rodin 3D'], 'Rodin 3D'), ['Flux', 'Rodin 3D']);
});
