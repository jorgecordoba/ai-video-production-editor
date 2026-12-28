import test from 'node:test';
import assert from 'node:assert/strict';
import { registerStudioTools } from './localAgentsService.ts';

test('a server that was started again is told the tools of the page (#152)', () => {
  const told: unknown[] = [];
  const back = new Set<() => void>();
  const page = globalThis as unknown as { window?: unknown };
  const before = page.window;
  page.window = { studioBackend: {
    session: { onBack: (goOn: () => void) => { back.add(goOn); return () => { back.delete(goOn); }; } },
    studioTools: { register: async (tools: unknown) => { told.push(tools); return { ok: true }; }, onCall: () => () => undefined, reply: () => undefined },
  } };
  try {
    const stop = registerStudioTools([{ name: 'look', description: 'Looks.', parameters: { type: 'object', properties: {} } }] as never, { look: () => 'seen' });
    assert.equal(told.length, 1);
    back.forEach((goOn) => goOn());
    assert.deepEqual(told[1], told[0]);
    stop();
    assert.equal(back.size, 0);
  } finally { page.window = before; }
});
