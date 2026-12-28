import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { testComfyUiConnection } from './comfyUiService.ts';
import { isConnectionRefusedByUser } from './localLlmService.ts';

const failWith = async (error: Error, baseUrl: string) => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw error; };
  try {
    return await testComfyUiConnection(baseUrl).then(() => null, (caught) => caught as Error);
  } finally {
    globalThis.fetch = original;
  }
};

test('An unreachable ComfyUI says so, and mentions the permission only for another computer', async () => {
  const failed = new TypeError('Failed to fetch');
  const remote = await failWith(failed, 'http://192.168.1.50:8188/');
  assert.match(remote!.message, /^Could not reach ComfyUI at http:\/\/192\.168\.1\.50:8188\. .*restart the app to be asked again/);
  for (const own of ['http://127.0.0.1:8188', 'http://localhost:8188', 'http://[::1]:8188']) {
    assert.match((await failWith(failed, own))!.message, /^Could not reach ComfyUI at .* Check that it is running\.$/);
  }
  const aborted = Object.assign(new Error('stop'), { name: 'AbortError' });
  assert.equal(await failWith(aborted, 'http://127.0.0.1:8188'), aborted);
});

test("The page recognises the local server's refusal, and not a server that is off", () => {
  const source = fs.readFileSync(new URL('../../server/services/local-ai.js', import.meta.url), 'utf8');
  const refusal = /error: '(You did not allow[^']+)'/.exec(source)?.[1];
  assert.equal(isConnectionRefusedByUser(refusal), true);
  assert.equal(isConnectionRefusedByUser('connect ECONNREFUSED 127.0.0.1:11434'), false);
  assert.equal(isConnectionRefusedByUser(undefined), false);
});
