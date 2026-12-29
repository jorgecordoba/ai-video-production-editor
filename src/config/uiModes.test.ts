import assert from 'node:assert/strict';
import test from 'node:test';
import { getAllowedWorkspacesForMode, getPageBarLabel, isOpenedFromSettings, normalizeUIMode, UI_MODE_META } from './uiModes.ts';

test('there are two modes, and who had Standard gets Pro (#180)', () => {
  assert.deepEqual(Object.values(UI_MODE_META).map(({ label }) => label), ['Simple', 'Pro']);
  assert.deepEqual(['advanced', 'pro', 'beginner', null, '', 'constructor', 7].map(normalizeUIMode), ['pro', 'pro', 'beginner', 'beginner', 'beginner', 'beginner', 'beginner']);
  const [simple, pro] = (['beginner', 'pro'] as const).map((uiMode) => getAllowedWorkspacesForMode(uiMode));
  assert.ok(simple.every((workspace) => pro.includes(workspace)));
  assert.deepEqual(pro.filter((workspace) => !simple.includes(workspace)), ['MOODBOARD', 'UPSCALE', 'REVIEW', 'REQUESTS']);
});

test('the last pages have one name in each mode, and Simple opens Local AI from Settings (#216)', () => {
  const pages = ['ASSET_LIBRARY', 'EDIT', 'EXPORT'] as const;
  assert.deepEqual(pages.map((page) => getPageBarLabel(page, 'beginner')), ['Library', 'Edit', 'Download']);
  assert.deepEqual(pages.map((page) => getPageBarLabel(page, 'pro')), ['Library', 'Edit', 'Deliver']);
  assert.ok(isOpenedFromSettings('LOCAL_AI', 'beginner') && getAllowedWorkspacesForMode('beginner').includes('LOCAL_AI'), 'it can still be opened');
  assert.ok(!isOpenedFromSettings('LOCAL_AI', 'pro'));
});
