import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { contract, events, operations, testBackendContract, usable } from './backendContract.ts';
import { backend } from './client.ts';
import { electronBackend } from './electronAdapter.ts';

const { startMain } = createRequire(import.meta.url)('../../tests/support/electron-main.cjs');
const scope = globalThis as { window?: unknown };
const CHANNELS: Record<string, string> = { 'localAi.onStreamEvent': 'localAi:streamEvent', 'localAgents.onEvent': 'localAgents:event' };

const main = startMain(); // once: main.js registers itself when it loads
testBackendContract('Electron', () => {
  scope.window = { electron: main.bridge };
  return {
    client: electronBackend()!,
    pick: (path) => { main.picks.push(path); },
    emit: (event, value) => { main.emit(CHANNELS[event], value); },
    close: () => { main.close(); delete scope.window; },
  };
});

test('the contract holds together: one address per operation, and every schema can be used', () => {
  const used = Object.values(contract.paths).flatMap((methods) => Object.values(methods)).filter((entry) => entry?.operationId);
  assert.equal(operations.size, used.length, 'no two operations share a name');
  for (const [address, { post }] of Object.entries(contract.paths)) if (post && !post['x-planned'] && !post['x-http-only']) assert.equal(address, `/${post.operationId.replace('.', '/')}`);
  const schemas: any[] = [...Object.values(contract['x-events']), ...Object.values(contract.components.schemas)];
  const collect = (node: any) => { if (node && typeof node === 'object') for (const [name, value] of Object.entries(node)) { if (name === 'schema') schemas.push(value); else collect(value); } };
  collect(contract.paths);
  for (const schema of schemas) usable(schema);
  const refs = JSON.stringify(contract).match(/"\$ref":"#\/[^"]+"/g)!.map((entry) => entry.slice(8, -1).split('/'));
  for (const parts of refs) assert.ok(parts.slice(1).reduce((node: any, part) => node?.[part], contract), parts.join('/'));
});

test('the bridge has nothing that the contract lacks', () => {
  const known = new Set([...operations.keys(), ...events]);
  const extra = Object.entries(main.bridge as Record<string, object>).flatMap(([group, methods]) => Object.keys(methods).map((method) => `${group}.${method}`)).filter((id) => !known.has(id));
  // Two values that never change, and the window of the desktop app.
  assert.deepEqual(extra.sort(), ['providerMode.live', 'providerMode.mode', 'window.refocus']);
});

test('a refused call has the message of the main process, without the words of Electron', async () => {
  const before = scope.window;
  const failures: unknown[] = [new Error("Error invoking remote method 'project:load': Error: No such folder."), new Error("Error invoking remote method 'x': TypeError: odd"), new Error('plain'), 'text'];
  const group = Object.freeze({ loadProject: () => Promise.reject(failures.shift()), at: 5 });
  scope.window = { electron: Object.freeze({ project: group }) };
  for (const message of ['No such folder.', 'TypeError: odd', 'plain', 'text']) {
    await assert.rejects(backend().project!.loadProject({ folderPath: '/x' }), (error: Error) => error instanceof Error && error.message === message);
  }
  assert.equal((backend().project as any).at, 5);
  assert.equal(backend().project, backend().project, 'the same object: a React effect may depend on it');
  assert.equal(backend().prices, undefined);
  scope.window = before;
});

test('without the desktop app there is no backend', () => {
  const before = scope.window;
  delete scope.window;
  assert.deepEqual([backend().kind, backend().project], [undefined, undefined]);
  scope.window = {};
  assert.deepEqual([backend().kind, backend().project], [undefined, undefined]);
  scope.window = before;
});

test('only the adapter names the bridge of Electron', () => {
  const src = new URL('../', import.meta.url);
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.(tsx?|md)$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter((file) => /\.electron\b|\['electron'\]|\belectron\?:/.test(readFileSync(new URL(file, src), 'utf8')));
  assert.deepEqual(found, ['backend/electronAdapter.ts']);
});
