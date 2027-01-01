import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveImageFromWebUrl } from './moodboardResearchService.ts';

test('a page written inside the address is not read: it could name an address that nobody has seen (#262)', async () => {
  await assert.rejects(resolveImageFromWebUrl('data:text/html;base64,PGltZyBzcmM9Imh0dHBzOi8vZXZpbC5leGFtcGxlL2EiPg=='), /on the web/);
  await assert.rejects(resolveImageFromWebUrl('http://127.0.0.1:4310/api/v1/projects/one/files/project.json'), /on the web/);
});

test('a page cannot choose an address of this computer as its picture (#269)', async (t) => {
  const asked: string[] = [];
  const page = (image: string) => `<html><head><meta property="og:image" content="${image}"></head><body></body></html>`;
  let image = '';
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => { asked.push(String(input)); return new Response(page(image), { headers: { 'content-type': 'text/html' } }); });
  for (image of ['http://127.0.0.1:8188/view?filename=a.png', 'file:///home/u/a.png', 'data:text/html,x']) {
    const found = await resolveImageFromWebUrl('https://a.example.com/page').then((value) => JSON.stringify(value), () => '');
    assert.ok(!found.includes(image), image);
    assert.ok(!asked.includes(image), image);
  }
});
