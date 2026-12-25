const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFolderOpener } = require('./open-folder');

test('only a folder is opened, never a program (#20)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avs-open-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'setup.bat'), 'x');
  fs.mkdirSync(path.join(dir, 'Tool.app'));
  const opened = [];
  const make = (platform) => createFolderOpener({ platform, openPath: async (folder) => { opened.push(folder); return ''; }, assertKnownComputer: (folder) => { if (/evil/.test(folder)) throw new Error('unknown computer'); } });
  assert.deepEqual(await make('linux')(dir), { ok: true, error: null });
  for (const bad of [path.join(dir, 'setup.bat'), path.join(dir, 'gone'), 'relative', '', null, '/evil/share']) assert.equal((await make('linux')(bad)).ok, false, String(bad));
  assert.equal((await make('darwin')(path.join(dir, 'Tool.app'))).ok, false);
  assert.deepEqual(opened, [dir]);
  if (process.platform === 'win32') return;
  fs.mkdirSync(path.join(dir, 'payload', 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'payload', 'Contents', 'Info.plist'), 'x');
  fs.mkdirSync(path.join(dir, 'plain'));
  for (const [name, to] of [['Open.app', 'payload'], ['link', 'plain']]) fs.symlinkSync(path.join(dir, to), path.join(dir, name));
  assert.equal((await make('darwin')(path.join(dir, 'Open.app'))).ok, false, 'a program under another name');
  assert.equal((await make('linux')(path.join(dir, 'link'))).ok, true);
  assert.equal(opened[1], fs.realpathSync(path.join(dir, 'plain')), 'what was checked is what opens');
});
