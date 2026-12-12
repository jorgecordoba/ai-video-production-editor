// Review 4, L7: cancelling a turn (also done when the page reloads) answers the permission
// requests still waiting with "cancelled", as ACP asks, instead of leaving the agent blocked.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const Module = require('module');

const realLoad = Module._load;
Module._load = function load(request) {
  if (request === 'electron') return { app: { on() {}, getPath: () => os.tmpdir() }, ipcMain: { handle() {}, on() {} }, BrowserWindow: { getAllWindows: () => [] } };
  return realLoad.apply(this, arguments);
};
const { AcpConnection, AGENTS } = require('./local-agents');
Module._load = realLoad;

test('cancel sends session/cancel and answers waiting permission requests with cancelled', () => {
  const connection = new AcpConnection('codex', AGENTS.codex, null, null);
  connection.sessionId = 's1';
  const sent = [];
  connection.notify = (method, params) => sent.push([method, params]);
  const answers = [];
  connection.permissionWaiters.set('p1', (optionId) => answers.push(['p1', optionId]));
  connection.permissionWaiters.set('p2', (optionId) => answers.push(['p2', optionId]));
  connection.cancel();
  assert.deepEqual(sent, [['session/cancel', { sessionId: 's1' }]]);
  assert.deepEqual(answers, [['p1', null], ['p2', null]]);
  assert.equal(connection.permissionWaiters.size, 0);
  assert.equal(connection.answerPermission('p1', 'allow'), false, 'a late answer finds nothing to answer');
});
