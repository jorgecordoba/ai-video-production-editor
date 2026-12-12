// Loads the real agent-writer.js with Electron and the ACP connection replaced by fakes (no agent
// is started): review 2 found it threw ReferenceError on every call after a refactor, which no
// other test noticed because nothing loaded this file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const Module = require('module');

const quitHandlers = [];
let lastConnection = null;
let promptBehaviour = 'answer';
let sessionModes = { currentModeId: 'read-only', availableModes: [{ id: 'read-only' }] };

class FakeConnection {
  constructor(id, agent, adapter, binary, opts) {
    this.opts = opts;
    this.sessionId = 's1';
    this.stopped = false;
    lastConnection = this;
  }
  start(cwd) { this.cwd = cwd; }
  async initialize() { return { modes: sessionModes }; }
  async request() { return {}; }
  async prompt() {
    // Like AcpConnection: stopping fails the waiting request.
    if (promptBehaviour === 'hang') return new Promise((_, reject) => { this.rejectPrompt = reject; });
    this.opts.emit({ type: 'update', sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello script' } } });
    return { stopReason: 'end_turn' };
  }
  cancel() {}
  async stop() { this.stopped = true; if (this.rejectPrompt) this.rejectPrompt(new Error('Fake agent was stopped.')); }
}

const fakes = {
  electron: { app: { on: (event, handler) => { if (event === 'before-quit') quitHandlers.push(handler); } } },
  './local-agents': {
    AGENTS: { fake: { label: 'Fake agent', binary: 'fake' } },
    AcpConnection: FakeConnection,
    findBinary: () => 'fake-binary',
    resolveAdapter: () => null,
    pickCodexPath: async () => null,
    list: () => [],
  },
};
const realLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(fakes, request)) return fakes[request];
  return realLoad.call(this, request, parent, isMain);
};
const writer = require('./agent-writer');
Module._load = realLoad;

test('writeText returns the agent text, stops it and removes its temp folder', async () => {
  promptBehaviour = 'answer';
  const result = await writer.writeText({ agent: 'fake', text: 'Write a scene', requestId: 'r1' });
  assert.equal(result.text, 'Hello script');
  assert.ok(lastConnection.stopped);
  assert.equal(fs.existsSync(lastConnection.cwd), false, 'temp folder removed');
});

test('cancelWrite and dispose work on a running turn', async () => {
  promptBehaviour = 'hang';
  const running = writer.writeText({ agent: 'fake', text: 'Write', requestId: 'r2' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const connection = lastConnection;
  assert.equal(writer.cancelWrite({ requestId: 'nope' }).ok, false);
  writer.dispose(); // app quit while the turn runs
  assert.ok(connection.stopped);
  assert.equal(fs.existsSync(connection.cwd), false, 'the running turn\'s temp folder is removed on quit');
  await assert.rejects(running, /Fake agent was stopped/, 'the waiting call returns at once');
});

test('an agent that reports no session modes is refused before it gets the prompt (review 4, #3)', async () => {
  promptBehaviour = 'answer';
  sessionModes = null;
  try {
    await assert.rejects(writer.writeText({ agent: 'fake', text: 'Write', requestId: 'r3' }), /no session modes/);
    assert.ok(lastConnection.stopped);
    assert.equal(fs.existsSync(lastConnection.cwd), false);
  } finally {
    sessionModes = { currentModeId: 'read-only', availableModes: [{ id: 'read-only' }] };
  }
});
