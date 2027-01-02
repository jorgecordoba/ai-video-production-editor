import assert from 'node:assert/strict';
import test from 'node:test';
import { providerResult, uploadPlace } from './providerMedia.ts';

test('a provider says where a file goes, but not to this computer, nor to who gets a key, nor with any header (#270)', () => {
  const store = { url: 'https://bucket.s3.amazonaws.com/a?X-Amz-Signature=1', headers: { 'x-amz-acl': 'private', 'Content-MD5': 'x', 'x-oss-date': '1', Authorization: 'Bearer x', 'X-Goog-Api-Key': 'x', Host: 'x' } };
  assert.deepEqual(uploadPlace(store, 'X').headers, { 'x-amz-acl': 'private', 'Content-MD5': 'x', 'x-oss-date': '1' });
  for (const url of ['http://127.0.0.1:8188/upload', 'file:///etc/a', 'https://api.openai.com/v1/files', 'https://queue.fal.run./x']) assert.throws(() => uploadPlace({ url }, 'X'), /Nothing was sent/, url);
  assert.throws(() => uploadPlace({ url: store.url, method: 'POST' }, 'X'), /Nothing was sent/);
});

test('a result that names a file or a program of this computer is not taken (#270)', () => {
  for (const url of ['http://127.0.0.1:8188/system_stats', 'file:///home/u/a.png', '/api/v1/a']) assert.throws(() => providerResult(url, 'MachGen'), /does not open/, url);
  assert.equal(providerResult('https://cdn.example.com/a.mp4', 'MachGen'), 'https://cdn.example.com/a.mp4');
});

test('Runway asks for a form, and no other provider may', () => {
  const url = 'https://store.example.com/';
  assert.equal(uploadPlace({ url, method: 'POST' }, 'Runway', 'POST').url, url);
  for (const wrong of ['https://api.dev.runwayml.com/v1/text_to_video', 'http://127.0.0.1/a']) assert.throws(() => uploadPlace({ url: wrong, method: 'POST' }, 'Runway', 'POST'), /Nothing was sent/, wrong);
});
