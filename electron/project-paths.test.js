const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveProjectTarget } = require('./project-paths');

const root = path.resolve('/tmp/project-x');

test('paths inside the project folder resolve; project.json is recognised however it is written', () => {
  assert.equal(resolveProjectTarget(root, 'media/images/a.png').target, path.join(root, 'media', 'images', 'a.png'));
  assert.equal(resolveProjectTarget(root, 'media\\images\\a.png').normalized, 'media/images/a.png');
  for (const name of ['project.json', './project.json', 'media/../project.json']) {
    assert.equal(resolveProjectTarget(root, name).normalized, 'project.json', name);
  }
});

test('paths that leave the project folder are refused', () => {
  for (const bad of ['../x.png', 'media/../../x', '..\\x', '/etc/passwd', 'C:\\Windows\\x', 'C:x', '\\\\server\\share\\x', '.', '', 'a\0b']) {
    assert.throws(() => resolveProjectTarget(root, bad), /outside the project folder|required|Invalid/, JSON.stringify(bad));
  }
  assert.throws(() => resolveProjectTarget('', 'a.png'), /required/);
  assert.throws(() => resolveProjectTarget(root, 42), /required/);
});

test('resolveProjectTarget: a filesystem root as the project folder still works', () => {
  const fsRoot = path.parse(process.cwd()).root;
  assert.equal(resolveProjectTarget(fsRoot, 'media/a.png').normalized, 'media/a.png');
});

test('writing over a link makes a file in the project; the file it points to is not changed (#20)', async (t) => {
  const fs = require('fs/promises');
  const { replaceLink } = require('./project-paths');
  const dir = await fs.mkdtemp(path.join(require('os').tmpdir(), 'avs-link-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const outside = path.join(dir, 'outside.txt');
  const target = path.join(dir, 'a.png');
  await fs.writeFile(outside, 'mine');
  try { await fs.symlink(outside, target); } catch { t.skip('links are not allowed here'); return; }
  await replaceLink(target);
  await fs.writeFile(target, 'new');
  assert.equal(await fs.readFile(outside, 'utf8'), 'mine');
  assert.equal(await fs.readFile(target, 'utf8'), 'new');
  await replaceLink(target);
  assert.equal(await fs.readFile(target, 'utf8'), 'new', 'a plain file stays');
  await replaceLink(path.join(dir, 'missing.png'));
  const hard = path.join(dir, 'b.png');
  await fs.link(outside, hard);
  await replaceLink(hard);
  await fs.writeFile(hard, 'new');
  assert.equal(await fs.readFile(outside, 'utf8'), 'mine', 'a hard link too');
});

test('a link that cannot be inspected stops the write', async () => {
  const { replaceLink } = require('./project-paths');
  const failing = { lstat: async () => { throw Object.assign(new Error('io'), { code: 'EIO' }); } };
  await assert.rejects(replaceLink('/x', failing), /io/);
});
