const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeInCheckedFolder } = require('./project-file');

test('a new file does not take the place of one that came meanwhile (#168)', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'checked-')));
  try {
    const file = path.join(root, 'a.txt');
    await writeInCheckedFolder(file, Buffer.from('first'), { isNew: true });
    await assert.rejects(writeInCheckedFolder(file, Buffer.from('second'), { isNew: true }), /Another program made this file/);
    assert.deepEqual([fs.readFileSync(file, 'utf8'), fs.readdirSync(root)], ['first', ['a.txt']]);
    await writeInCheckedFolder(file, Buffer.from('third'));
    assert.equal(fs.readFileSync(file, 'utf8'), 'third');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a folder changed for a link after the check gets nothing written (#163)', { skip: process.platform !== 'linux' }, async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'checked-')));
  try {
    const [mine, away, aside] = ['mine', 'away', 'aside'].map((name) => path.join(root, name));
    fs.mkdirSync(mine); fs.mkdirSync(away);
    await writeInCheckedFolder(path.join(mine, 'a.txt'), Buffer.from('a'));
    assert.deepEqual(fs.readdirSync(mine), ['a.txt']);
    // The same swap, before the write and many times while it runs.
    fs.renameSync(mine, aside); fs.symlinkSync(away, mine);
    await assert.rejects(writeInCheckedFolder(path.join(mine, '.bashrc'), Buffer.from('x')));
    for (let turn = 0; turn < 60; turn += 1) {
      const write = writeInCheckedFolder(path.join(mine, '.bashrc'), Buffer.from('x')).catch(() => undefined);
      for (let swap = 0; swap < 4; swap += 1) {
        await new Promise((resolve) => { setImmediate(resolve); });
        fs.unlinkSync(mine); fs.renameSync(aside, mine);
        await new Promise((resolve) => { setImmediate(resolve); });
        fs.renameSync(mine, aside); fs.symlinkSync(away, mine);
      }
      await write;
    }
    assert.deepEqual(fs.readdirSync(away), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
