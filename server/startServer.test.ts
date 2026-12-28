// `npm start` builds what is missing or old, and nothing else (#122).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { needsBuild } from '../scripts/start-server.mjs';

test('it builds when a build is missing or older than its sources', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'studio-start-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name: string, seconds: number) => { mkdirSync(join(root, name, '..'), { recursive: true }); writeFileSync(join(root, name), ''); utimesSync(join(root, name), seconds, seconds); };
  const settle = () => { for (const name of ['src/hub', 'src', 'server']) utimesSync(join(root, name), 100, 100); };
  put('src/hub/a.ts', 100); put('server/main.ts', 100);
  settle();
  assert.equal(needsBuild(root), true);
  put('dist/index.html', 200);
  assert.equal(needsBuild(root), true, 'the server is missing');
  put('dist-server/main.js', 200);
  assert.equal(needsBuild(root), false);
  put('src/hub/a.ts', 300);
  assert.equal(needsBuild(root), true);
  put('src/hub/a.ts', 100); settle();
  assert.equal(needsBuild(root), false);
  rmSync(join(root, 'src/hub/a.ts'));
  assert.equal(needsBuild(root), true, 'a file was removed');
});
