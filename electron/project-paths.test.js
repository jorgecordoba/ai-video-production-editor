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
