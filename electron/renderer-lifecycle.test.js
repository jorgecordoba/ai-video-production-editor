// Review 4, L7: a reload or closed window must cancel the agent turns that page started.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { whileRendererLives, untilRendererResets } = require('./renderer-lifecycle');

for (const event of ['did-navigate', 'render-process-gone', 'destroyed']) {
  test(`${event} resets the work once and stops watching`, () => {
    const sender = new EventEmitter();
    let resets = 0;
    whileRendererLives(sender, () => { resets += 1; });
    sender.emit(event);
    sender.emit('did-navigate');
    assert.equal(resets, 1);
    assert.equal(sender.listenerCount('did-navigate') + sender.listenerCount('destroyed') + sender.listenerCount('render-process-gone'), 0);
  });
}

test('untilRendererResets: finished work stops watching; a reload during the work calls onReset', async () => {
  const sender = new EventEmitter();
  let resets = 0;
  assert.equal(await untilRendererResets(sender, () => { resets += 1; }, async () => 'done'), 'done');
  sender.emit('did-navigate');
  assert.equal(resets, 0, 'work already ended');
  assert.equal(sender.listenerCount('did-navigate'), 0);

  let finish;
  const running = untilRendererResets(sender, () => { resets += 1; finish('cancelled'); }, () => new Promise((resolve) => { finish = resolve; }));
  sender.emit('did-navigate'); // reload
  assert.equal(await running, 'cancelled');
  assert.equal(resets, 1);
});

test('no sender (tests, internal callers): nothing to watch', async () => {
  assert.equal(await untilRendererResets(null, () => { throw new Error('no'); }, async () => 1), 1);
});
