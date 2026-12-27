const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('url');
const { resolveFileArgs } = require('./agent-file-args');

const allow = { assertReadable: () => undefined, assertKnownComputer: () => undefined };

test('files an agent names become addresses, also inside lists', () => {
  const args = resolveFileArgs({ imagePath: __filename, items: [{ videoPath: 'https://a.com/x.mp4' }, { audioPath: __filename }], prompt: 'x' }, allow);
  assert.deepEqual(args, { imagePath: pathToFileURL(__filename).href, items: [{ videoPath: 'https://a.com/x.mp4' }, { audioPath: pathToFileURL(__filename).href }], prompt: 'x' });
  assert.throws(() => resolveFileArgs({ imagePath: '/missing/a.png' }, allow), /File not found/);
});

test('a file or folder that is not allowed is refused before looking for it (#20)', () => {
  const refuse = { assertReadable: () => { throw new Error('refused file'); }, assertKnownComputer: () => { throw new Error('refused folder'); } };
  assert.throws(() => resolveFileArgs({ list: [{ imagePath: '/missing/a.png' }] }, refuse), /refused file/);
  assert.throws(() => resolveFileArgs({ folderPath: '/missing' }, refuse), /refused folder/);
});

test('a folder is taken without spaces at its ends, as the page does (#80)', () => {
  assert.equal(resolveFileArgs({ folderPath: '/films/new \u00A0' }, allow).folderPath, require('path').resolve('/films/new'));
});
