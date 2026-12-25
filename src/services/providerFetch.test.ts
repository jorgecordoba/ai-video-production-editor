import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { providerFetch } from './providerFetch.ts';
import { isTransientProviderError } from './providerTasks.ts';

test('a provider call goes straight to the provider, and a refused one explains itself (#20)', async (t) => {
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => { seen.push(url); throw new TypeError('Failed to fetch'); });
  await assert.rejects(providerFetch('https://api.x.ai/v1/videos?a=1', { method: 'POST' }), (error: unknown) => {
    assert.ok(isTransientProviderError(error));
    assert.match((error as Error).message, /api\.x\.ai could not be reached.*desktop app/);
    return true;
  });
  assert.deepEqual(seen, ['https://api.x.ai/v1/videos?a=1']);
});

test('no source file sends anything through a public CORS proxy (#20)', () => {
  for (const dir of ['src', 'services', 'electron', 'api']) {
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.(tsx?|[cm]?js)$/.test(file) || file.endsWith('providerFetch.ts') || /\.test\.(tsx?|js)$/.test(file)) continue;
      assert.doesNotMatch(readFileSync(`${dir}/${file}`, 'utf8'), /corsproxy|cors-anywhere|allorigins/i, file);
    }
  }
});
