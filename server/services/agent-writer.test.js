// Loads the real agent-writer.js with the ACP connection replaced by fakes (no agent
// is started): review 2 found it threw ReferenceError on every call after a refactor, which no
// other test noticed because nothing loaded this file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const Module = require('module');

const quitHandlers = [];
const codexDeletes = [];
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
    if (promptBehaviour === 'tool') {
      this.opts.emit({ type: 'update', sessionId: 's1', update: { sessionUpdate: 'tool_call', toolCallId: 't', title: 'cat ~/.ssh/id' } });
      return { stopReason: 'end_turn' };
    }
    if (promptBehaviour === 'slow-stream') {
      for (const text of ['ab', 'cd', 'ef']) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        this.opts.emit({ type: 'update', sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });
      }
      return { stopReason: 'end_turn' };
    }
    this.opts.emit({ type: 'update', sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello script' } } });
    if (promptBehaviour.startsWith('stop:')) return { stopReason: promptBehaviour.slice(5) };
    return { stopReason: 'end_turn' };
  }
  cancel() {}
  async stop() {
    this.stopped = true;
    if (this.rejectPrompt) this.rejectPrompt(new Error('Fake agent was stopped.'));
    // Like a real agent, stopping takes a moment; its folder must still be there when it ends.
    await new Promise((resolve) => setImmediate(resolve));
    if (this.folderAtStop === undefined) this.folderAtStop = this.cwd ? fs.existsSync(this.cwd) : null;
  }
}

const fakes = {
  './local-agents': {
    AGENTS: { fake: { label: 'Fake agent', binary: 'fake' }, codex: { label: 'Codex', binary: 'codex' }, antigravity: { label: 'Antigravity', binary: 'agy', args: ['acp'] } },
    AcpConnection: FakeConnection,
    findBinary: () => 'fake-binary',
    resolveAdapter: () => null,
    pickCodexPath: async () => null,
    list: () => [],
    pathWithExtras: () => 'PATH',
    antigravityTextOnlyArgs: async (binary) => (binary === 'fake-binary' ? ['--sandbox', '--disable-telemetry'] : []),
  },
  './codex-thread-cleanup': { deleteCodexThread: (args) => { codexDeletes.push(args); return Promise.resolve('deleted'); } },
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
  await writer.dispose(); // app quit while the turn runs
  assert.ok(connection.stopped);
  assert.equal(connection.folderAtStop, true, 'the folder is removed only after the agent was stopped (review 5, R5-5)');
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

test('a turn that sends nothing is stopped after the idle limit; output keeps it alive (review 4, #19)', async () => {
  promptBehaviour = 'hang';
  const started = Date.now();
  await assert.rejects(writer.writeText({ agent: 'fake', text: 'Write', requestId: 'r4' }, { idleMs: 80 }), /sent nothing for/);
  assert.ok(Date.now() - started < 2000, 'ended at the idle limit, not the total cap');
  assert.ok(lastConnection.stopped);
  assert.equal(fs.existsSync(lastConnection.cwd), false);

  // A turn that keeps streaming is not idle, even past the idle limit.
  promptBehaviour = 'slow-stream';
  const result = await writer.writeText({ agent: 'fake', text: 'Write', requestId: 'r5' }, { idleMs: 80 });
  assert.equal(result.text, 'abcdef');
});

test('cancelWrite ends a running turn with a cancelled message', async () => {
  promptBehaviour = 'hang';
  const running = writer.writeText({ agent: 'fake', text: 'Write', requestId: 'r6' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(writer.cancelWrite({ requestId: 'r6' }).ok, true);
  await assert.rejects(running, /Fake agent turn was cancelled/);
});

test('a turn streams its activity to the renderer, batched, and flushes it before returning', async () => {
  const sent = [];
  writer.setActivityBroadcast((payload) => sent.push(payload));
  try {
    promptBehaviour = 'slow-stream';
    await writer.writeText({ agent: 'fake', text: 'Write', requestId: 'r7' });
    const items = sent.filter((payload) => payload.requestId === 'r7').flatMap((payload) => payload.items);
    assert.equal(items.map((item) => item.text).join(''), 'abcdef');
    assert.ok(items.every((item) => item.kind === 'text'));
  } finally {
    writer.setActivityBroadcast(null);
  }
});

test('a reply cut off at the output limit, or refused, is an error, not a finished script (review 6, L16)', async () => {
  for (const [reason, pattern] of [['max_tokens', /output limit \(max_tokens\).*cut off/], ['max_turn_requests', /request limit/], ['refusal', /refused/]]) {
    promptBehaviour = 'stop:' + reason;
    await assert.rejects(writer.writeText({ agent: 'fake', text: 'Write a scene', requestId: 'r-' + reason }), pattern);
  }
  promptBehaviour = 'answer';
});

test('after a Codex writer turn its saved thread is deleted; other agents are left alone (R5-5)', async () => {
  promptBehaviour = 'answer';
  codexDeletes.length = 0;
  await writer.writeText({ agent: 'fake', text: 'Write a scene', requestId: 'r-fake' });
  assert.equal(codexDeletes.length, 0);
  const result = await writer.writeText({ agent: 'codex', text: 'Write a scene', requestId: 'r-codex' });
  assert.equal(result.text, 'Hello script');
  assert.equal(codexDeletes.length, 1);
  assert.equal(codexDeletes[0].threadId, 's1');
  assert.equal(codexDeletes[0].binary, 'fake-binary');
  assert.ok(lastConnection.stopped, 'the adapter is stopped before the thread is deleted');
});

test('an Antigravity writer turn starts with the text-only flags its agy supports (R5-5)', async () => {
  promptBehaviour = 'answer';
  await writer.writeText({ agent: 'antigravity', text: 'Write a scene', requestId: 'r-agy' });
  assert.deepEqual(lastConnection.extraArgs, ['--sandbox', '--disable-telemetry']);
  await writer.writeText({ agent: 'fake', text: 'Write a scene', requestId: 'r-fake-2' });
  assert.equal(lastConnection.extraArgs, undefined);
});

test('a Codex text turn that uses a tool ends, and its text is not used (#273)', async () => {
  promptBehaviour = 'tool';
  await assert.rejects(writer.writeText({ agent: 'codex', text: 'Write', requestId: 'tool' }), /tried to use a tool/);
  assert.equal(lastConnection.stopped, true);
  promptBehaviour = 'answer';
});

test('the turns work in a folder of the app, not below the temporary one of every account (#273)', async () => {
  const own = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'avpe-writers-'));
  try {
    writer.useWritersFolder(own);
    await writer.writeText({ agent: 'fake', text: 'Write', requestId: 'folder' });
    assert.ok(lastConnection.cwd.startsWith(own));
    assert.deepEqual(fs.readdirSync(own), []);
  } finally { fs.rmSync(own, { recursive: true, force: true }); }
});
