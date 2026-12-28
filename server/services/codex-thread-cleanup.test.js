const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { deleteCodexThread } = require('./codex-thread-cleanup');

/** A fake `codex app-server` that answers initialize and thread/delete like Codex 0.174. */
const fakeAppServer = (deleteReply) => {
  const sent = [];
  let stopped = false;
  const spawnFn = (command, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.args = args;
    child.stdin = {
      write: (line) => {
        const message = JSON.parse(line);
        sent.push(message);
        const reply = (body) => setImmediate(() => child.stdout.emit('data', `${JSON.stringify({ jsonrpc: '2.0', id: message.id, ...body })}\n`));
        if (message.method === 'initialize') reply({ result: {} });
        if (message.method === 'thread/delete') reply(deleteReply);
      },
    };
    return child;
  };
  return { spawnFn, stopFn: async () => { stopped = true; }, sent, wasStopped: () => stopped };
};

test('a Codex writer thread is deleted through app-server thread/delete, and the server is stopped (R5-5)', async () => {
  const fake = fakeAppServer({ result: {} });
  const outcome = await deleteCodexThread({ binary: 'codex', threadId: 't-1', spawnFn: fake.spawnFn, stopFn: fake.stopFn });
  assert.equal(outcome, 'deleted');
  assert.deepEqual(fake.sent.map((m) => m.method), ['initialize', 'initialized', 'thread/delete']);
  assert.deepEqual(fake.sent[2].params, { threadId: 't-1' });
  assert.ok(fake.wasStopped());
});

test('a thread Codex never saved is "missing"; other errors and silence are "failed", never thrown', async () => {
  const missing = fakeAppServer({ error: { code: -32600, message: 'no rollout found for thread id t-2' } });
  assert.equal(await deleteCodexThread({ binary: 'codex', threadId: 't-2', spawnFn: missing.spawnFn, stopFn: missing.stopFn }), 'missing');
  const broken = fakeAppServer({ error: { code: -32000, message: 'database is locked' } });
  assert.equal(await deleteCodexThread({ binary: 'codex', threadId: 't-3', spawnFn: broken.spawnFn, stopFn: broken.stopFn }), 'failed');
  const silent = fakeAppServer(null);
  silent.spawnFn = ((original) => (...args) => { const child = original(...args); child.stdin.write = () => {}; return child; })(silent.spawnFn);
  assert.equal(await deleteCodexThread({ binary: 'codex', threadId: 't-4', spawnFn: silent.spawnFn, stopFn: silent.stopFn, timeoutMs: 30 }), 'failed');
  assert.equal(await deleteCodexThread({ binary: null, threadId: 't-5' }), 'failed');
});
