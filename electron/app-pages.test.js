const test = require('node:test');
const assert = require('node:assert/strict');
const { navigationFor, popupFor, isAppPage, appPagesArgument, appPagesFromArgv } = require('./app-pages');

test('only the app\'s own pages get the bridge (#20)', () => {
  const dist = ['file:///C:/Program%20Files/AI%20Video%20Studio/dist/'];
  assert.equal(isAppPage('file:///C:/Program%20Files/AI%20Video%20Studio/dist/studio.html?x=1#/a', dist), true);
  assert.equal(isAppPage('file:///c:/Program Files/AI Video Studio/dist/studio.html', dist), true);
  for (const other of ['file:///C:/Users/me/Downloads/page.html', 'file:///C:/Program%20Files/AI%20Video%20Studio/dist/../x.html', 'file:///C:/Program%20Files/AI%20Video%20Studio/dist/..%2fx.html',
    'https://accounts.google.com/', 'data:text/html,x', 'about:blank', '', null]) assert.equal(isAppPage(other, dist), false, String(other));
  const dev = ['http://localhost:5173/'];
  assert.equal(isAppPage('http://localhost:5173/studio.html', dev), true);
  assert.equal(isAppPage('http://localhost:5173.evil.test/studio.html', dev), false);
  assert.equal(isAppPage('http://localhost:51730/', dev), false);
  assert.equal(isAppPage('http://localhost:5173/', []), false);
  for (const trick of ['http://localhost:5173%2F@evil.test/', 'http://localhost:5173@evil.test/', 'https://localhost:5173/', 'http://evil.test/localhost:5173/']) assert.equal(isAppPage(trick, dev), false, trick);
  assert.equal(isAppPage('file://server/C:/Program%20Files/AI%20Video%20Studio/dist/studio.html', dist), false);
  assert.equal(isAppPage('http://localhost:5173/', [7, null, 'x']), false);
});

test('in the packaged app only the studio page counts, not the web pages next to it (#20)', () => {
  const page = ['file:///opt/app/dist/studio.html'];
  assert.equal(isAppPage('file:///opt/app/dist/studio.html?x=1#/a', page), true);
  for (const other of ['embed.html', 'studio.html.html', 'studio.html/x', '']) assert.equal(isAppPage(`file:///opt/app/dist/${other}`, page), false, other);
});

test('the list of pages survives the trip through the process arguments', () => {
  const bases = ['file:///home/me/a b/dist/', 'http://localhost:5173/'];
  assert.deepEqual(appPagesFromArgv(['electron', appPagesArgument(bases)]), bases);
  assert.deepEqual(appPagesFromArgv(['electron', '--app-pages=%']), []);
  assert.deepEqual(appPagesFromArgv([]), []);
  assert.deepEqual(appPagesFromArgv([appPagesArgument(['http://evil.test/']), appPagesArgument(bases)]), bases);
});

test('links leave for the browser; the main window stays on the app (#20)', () => {
  const dev = ['http://localhost:5173/'];
  assert.equal(navigationFor('http://localhost:5173/studio.html', dev), 'app');
  assert.equal(navigationFor('https://example.com/', dev), 'browser');
  assert.equal(navigationFor('file:///home/me/a.png', dev), 'no');
  assert.equal(navigationFor('https://accounts.google.com/o/oauth2', dev), 'browser');
  assert.equal(navigationFor('https://accounts.google.com/o/oauth2', dev, { signIn: true }), 'app');
  assert.equal(navigationFor('https://accounts.google.com.evil.test/', dev, { signIn: true }), 'browser');
  assert.equal(popupFor(''), 'app');
  assert.equal(popupFor('blob:http://localhost:5173/x'), 'app');
  assert.equal(popupFor('HTTPS://example.com'), 'browser');
  assert.equal(popupFor('http://example.com'), 'browser');
  assert.equal(navigationFor('mailto:me@example.com', dev), 'browser');
  for (const bad of ['file://server/share/a.png', 'data:text/html,x', 'ms-msdt:x', 'smb://server/x']) assert.equal(popupFor(bad), 'no', bad);
});
