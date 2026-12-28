import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

test('no source file sends anything through a public CORS proxy (#20)', () => {
  for (const dir of ['src', 'electron', 'server', 'scripts']) {
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.(tsx?|[cm]?js)$/.test(file) || /\.test\.(tsx?|js)$/.test(file)) continue;
      assert.doesNotMatch(readFileSync(`${dir}/${file}`, 'utf8'), /corsproxy|cors-anywhere|allorigins/i, file);
    }
  }
});
