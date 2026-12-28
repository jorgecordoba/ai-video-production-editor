import test from 'node:test';
import assert from 'node:assert/strict';
import { removedEffectsOf } from './removedEffects.ts';

test('the removed GPU effects of a clip are counted in every shape a project file can have', () => {
  assert.equal(removedEffectsOf({ fxStack: [{ id: 'a' }, { id: 'b', enabled: false }, { id: 'c', enabled: true }] }), 2);
  assert.equal(removedEffectsOf({ fxStack: { nodes: [{ id: 'n1' }] } }), 1); // an early format
  for (const fxStack of [undefined, null, [], {}, 'x', 3, [null, 'x'], { nodes: 'x' }]) assert.equal(removedEffectsOf({ fxStack }), 0);
});
