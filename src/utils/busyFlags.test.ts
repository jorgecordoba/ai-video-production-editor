import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clearBusyFlags } from './busyFlags.ts';

test('a project saved while an image was being made opens with its buttons enabled (#38)', () => {
  const saved = [{ id: 'c', name: 'Grak', creatureBusyStep: 'clay', isGeneratingSheet: true, tags: ['a'], imagePath: null, outfits: [{ id: 'o', isGenerating: true, isGeneratingAngles: false }] }];
  assert.deepEqual(clearBusyFlags(saved), [{ id: 'c', name: 'Grak', creatureBusyStep: null, isGeneratingSheet: false, tags: ['a'], imagePath: null, outfits: [{ id: 'o', isGenerating: false, isGeneratingAngles: false }] }]);
  assert.equal(saved[0].creatureBusyStep, 'clay');
  let deep: unknown = {};
  for (let level = 0; level < 5000; level += 1) deep = { deep };
  assert.doesNotThrow(() => clearBusyFlags(deep));
  assert.match(readFileSync(new URL('../services/projectService.ts', import.meta.url), 'utf8'), /project\.references = clearBusyFlags\(/);
});
