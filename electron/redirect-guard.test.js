const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRedirectGuard } = require('./redirect-guard');
const { isLocalWebUrl } = require('./file-access');

test('a public address cannot lead a request to this computer or network (#78)', () => {
  const guard = createRedirectGuard(isLocalWebUrl);
  const ask = (id, url, resourceType = 'xhr') => guard.allows({ id, url, resourceType });
  assert.equal(ask(1, 'https://cdn.example.com/a.png'), true);
  assert.equal(ask(1, 'https://other.example.com/a.png'), true);
  for (const url of ['http://127.0.0.1:8188/x', 'http://localhost/x', 'http://[::1]/x', 'http://192.168.1.20/x']) assert.equal(ask(1, url), false, url);
  assert.equal(ask(2, 'http://127.0.0.1:8188/x'), true, 'the user’s own local server, asked for directly');
  assert.equal(ask(2, 'http://127.0.0.1:8188/y'), true);
  assert.equal(ask(3, 'https://accounts.example.com/', 'mainFrame'), true);
  assert.equal(ask(3, 'http://localhost:5173/callback', 'mainFrame'), true);
  guard.done({ id: 1 });
  assert.equal(ask(1, 'http://127.0.0.1:8188/x'), true);
});
