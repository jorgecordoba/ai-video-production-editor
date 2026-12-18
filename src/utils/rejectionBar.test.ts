import test from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets, rejectionText } from './rejectionBar.ts';

test('an Error gives its message and the first stack lines', () => {
  const error = new Error('Codex failed: Internal error');
  error.stack = ['Error: Codex failed: Internal error', ...Array.from({ length: 20 }, (_, i) => `    at f${i} (x.js:1:${i})`)].join('\n');
  const { message, detail } = rejectionText(error);
  assert.equal(message, 'Codex failed: Internal error');
  assert.equal(detail.split('\n').length, 6);
});

test('strings, objects and long messages are reported without throwing', () => {
  assert.equal(rejectionText('plain').message, 'plain');
  assert.equal(rejectionText({ message: 'quota' }).message, 'quota');
  const request = { headers: { Authorization: 'Bearer secret-token' } };
  assert.doesNotMatch(rejectionText(request).message, /Bearer|secret/);
  assert.equal(rejectionText(request).message, 'Unexpected object value (details in the console)');
  assert.equal(rejectionText(undefined).message, 'Unexpected undefined value (details in the console)');
  assert.equal(rejectionText(new Error('x'.repeat(2000))).message.length, 600);
});

test('keys and tokens are hidden in the message and the stack', () => {
  const error = new Error('GET https://x.googleapis.com/v1/m?key=AIzaSyA1234567890abcdefghijk&alt=json failed; Bearer abcdefghijklmnop');
  const { message, detail } = rejectionText(error);
  for (const text of [message, detail]) {
    assert.doesNotMatch(text, /AIzaSy|abcdefghijklmnop/);
  }
  assert.match(message, /key=\[hidden\]&alt=json/);
  assert.equal(redactSecrets('use sk-abcdefghijklmnopqrst now'), 'use [hidden key] now');
});

test('redactSecrets hides key headers, Basic auth, underscore keys and URL credentials', () => {
  const text = redactSecrets('x-goog-api-key: AbCdEf123456 x-api-key=zzzzyyyy1234 Basic dXNlcjpwYXNzd29yZA== sk_live_abcdefghijklmnop https://me:secret@example.com/a');
  for (const secret of ['AbCdEf123456', 'zzzzyyyy1234', 'dXNlcjpwYXNzd29yZA', 'sk_live_abcdefghijklmnop', 'me:secret']) {
    assert.ok(!text.includes(secret), `${secret} still in: ${text}`);
  }
  assert.ok(text.includes('https://[hidden]@example.com/a'));
});
