import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ASPECT_RATIO_PRESETS } from '../data/extraAssetTypes.ts';
import { marketingAspect, marketingImageSize, marketingSizeLabel, marketingInputs, type MarketingReference } from './marketingImageInputs.ts';

const REFS: MarketingReference[] = [
  { role: 'character', url: 'c1', name: 'Ana' },
  { role: 'character', url: 'c2', name: 'Leo' },
  { role: 'character', url: 'c3', name: 'Mia' },
  { role: 'environment', url: 'e1', name: 'Harbour' },
  { role: 'shot', url: 's1', name: 'Shot 4: storm' },
];

test('a marketing image sends the references its model takes, and its text names only the ticked ones (#38)', () => {
  const inputs = marketingInputs('nano-banana-pro', 'current', REFS);
  assert.deepEqual(inputs.sentFor([]), ['c1', 'c2', 'c3', 'e1', 's1']);
  assert.deepEqual(inputs.sentFor(['c2', 's1']), ['c1', 'c3', 'e1']);
  const text = inputs.textFor('A poster', ['c2', 's1']);
  assert.match(text, /Primary characters: Ana, Mia\n- Primary environment: Harbour/);
  assert.doesNotMatch(text, /Leo|Shot 4/);
  assert.match(text, /Use the reference images/);
  assert.equal(inputs.textFor('A poster', ['c1', 'c2', 'c3', 'e1', 's1']), 'A poster');
  assert.deepEqual(marketingInputs('wan-2.7-pro-fal', undefined, REFS).sentFor([]), ['c1', 'c2', 'c3', 'e1']);
});

test('text-only and edit models: what they do not take is neither sent nor promised', () => {
  const textOnly = marketingInputs('imagen', 'current', REFS);
  assert.deepEqual([textOnly.images, textOnly.sentFor([])], [[], []]);
  assert.doesNotMatch(textOnly.textFor('A poster', []), /Use the reference images/);
  const optional = marketingInputs('flux-klein', 'current', REFS);
  assert.deepEqual([optional.sentFor([]), optional.sentFor(['current'])], [['current'], []]);
  const edit = marketingInputs('qwen', 'current', REFS);
  assert.equal(edit.images[0].fixed, true);
  assert.deepEqual(edit.sentFor(['current']), ['current']);
  assert.match(marketingInputs('qwen', undefined, REFS).problemFor([]) || '', /upload one/);
  // The asset's image is also a reference: once.
  assert.deepEqual(marketingInputs('firered', 'c1', REFS).sentFor([]), ['c1', 'c2', 'c3', 'e1', 's1']);
  assert.equal(marketingInputs('qwen-multiangle', 'current', REFS).textFor('A poster', []), 'A poster');
});

test('the size shown is the size asked for', () => {
  assert.equal(marketingImageSize('nano-banana-pro', '4K'), '1K');
  assert.equal(marketingImageSize('seedream', '1K'), '2K');
  assert.equal(marketingImageSize('nano-3', '4K'), '4K');
  assert.match(marketingSizeLabel('flux', '4K'), /default size/);
  assert.equal(marketingSizeLabel('nano-3', '4K'), '4K');
  assert.match(marketingInputs('flux-3-edit-fal', undefined, []).problemFor([]) || '', /edits images/);
});

test('every model of the Marketing list has its own branch, and changes go on the latest assets', () => {
  const source = readFileSync(new URL('../workspaces/ProjectHubWorkspace.tsx', import.meta.url), 'utf8');
  const list = source.slice(source.indexOf('const MARKETING_PICKER_OPTIONS = (['), source.indexOf('] as MarketingImageModel[])'));
  const start = source.indexOf('const renderMarketingImage = async (');
  const render = source.slice(start, source.indexOf('\n    };\n', start));
  const ids = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(ids.length > 20);
  assert.equal(render.match(/editMultiAngleImages\(/g)?.length, render.match(/numOutputs: 1 \}\);\n\s+return images\[0\]/g)?.length, 'one image per approval');
  for (const id of ids) assert.ok(render.includes(`model === '${id}'`), `${id} has no branch`);
  const section = readFileSync(new URL('../components/ExtraAssetsSection.tsx', import.meta.url), 'utf8');
  assert.match(section, /onChange\(\(latest\) => /);
});

test('the format picked is the format made: cropped when the model does not have it', () => {
  for (const preset of ASPECT_RATIO_PRESETS) {
    for (const model of ['nano-banana-pro', 'z-image']) {
      const aspect = marketingAspect(model, preset.ratio);
      assert.equal(aspect.wanted, preset.ratio);
      if (aspect.sent === preset.ratio) assert.equal(aspect.crop, null);
      else assert.ok(Math.abs(aspect.crop! - preset.width / preset.height) < 0.4, preset.id);
      // Older projects saved the preset's id.
      assert.deepEqual(marketingAspect(model, preset.id), aspect, preset.id);
    }
  }
  assert.deepEqual(marketingAspect('nano-banana-pro', '2:3'), { wanted: '2:3', sent: '2:3', crop: null });
  assert.equal(marketingAspect('z-image', '2:3').sent, '3:4');
  assert.equal(marketingAspect('z-image', '16:3').sent, '16:9');
  assert.equal(marketingAspect('z-image', 'nonsense').sent, '16:9');
});

test('the text names only the references a limited model gets', () => {
  assert.doesNotMatch(marketingInputs('krea-2-large-fal', undefined, REFS).textFor('A poster', []), /Harbour|Shot 4/);
});
