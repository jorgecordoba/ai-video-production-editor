import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { contract, operations, usable } from './backendContract.ts';
import { backend } from './client.ts';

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

test('a page that the local server did not give has no backend', () => {
  const scope = globalThis as { window?: unknown };
  const before = scope.window;
  delete scope.window;
  assert.equal(backend().project, undefined);
  scope.window = {};
  assert.equal(backend().project, undefined);
  const project = {};
  scope.window = { studioBackend: { project } };
  assert.equal(backend().project, project, 'the same object: a React effect may depend on it');
  scope.window = before;
});

test('only the client and its adapter name the place of the backend', () => {
  const src = new URL('../', import.meta.url);
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.(tsx?|md)$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter((file) => /studioBackend\b/.test(readFileSync(new URL(file, src), 'utf8')));
  assert.deepEqual(found.sort(), ['backend/client.ts', 'backend/httpAdapter.ts', 'mcp/mcpHarness.ts']);
});
