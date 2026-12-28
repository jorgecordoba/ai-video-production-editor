import assert from 'node:assert/strict';
import test from 'node:test';
import { nextPaint } from './nextPaint.ts';

test('an agent goes on in a hidden tab, which gets no frames and whose timers can take a minute (#120)', async (t) => {
  const real = setTimeout;
  Object.assign(globalThis, { window: globalThis, document: { hidden: true }, requestAnimationFrame: () => 0 });
  t.after(() => { for (const name of ['window', 'document', 'requestAnimationFrame']) Reflect.deleteProperty(globalThis, name); });
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const late = new Promise((_resolve, reject) => { real(() => reject(new Error('it waits for a timer')), 500).unref(); });
  await Promise.race([nextPaint(), late]);
  assert.ok(true);
});
