import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveImageFromWebUrl } from './moodboardResearchService.ts';

test('a page written inside the address is not read: it could name an address that nobody has seen (#262)', async () => {
  await assert.rejects(resolveImageFromWebUrl('data:text/html;base64,PGltZyBzcmM9Imh0dHBzOi8vZXZpbC5leGFtcGxlL2EiPg=='), /on the web/);
  await assert.rejects(resolveImageFromWebUrl('http://127.0.0.1:4310/api/v1/projects/one/files/project.json'), /on the web/);
});
