import test from 'node:test';
import assert from 'node:assert/strict';
import { getOfferedShortcuts } from './shortcuts.ts';
import { developerTools } from '../config/offered.ts';

test('Design System has keys and a place in Settings only with the developer flag (#223)', () => {
  const has = (open: boolean) => getOfferedShortcuts(open).some(({ id }) => id === 'open_design_system');
  assert.deepEqual([has(developerTools('')), has(developerTools('?project=1')), has(developerTools('?dev'))], [false, false, true]);
});
