const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { assertBinaryTarget, readOwnFile, readProjectFile, writeProjectJsonAtomic, projectFilePath, projectBackupFilePath } = require('./project-file');

const tempFolder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-project-file-'));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('the backup holds the project.json a save replaced, not the new one (review 4, L8)', async () => {
  const folder = tempFolder();
  try {
    await writeProjectJsonAtomic(folder, { name: 'first' });
    assert.equal(readJson(projectFilePath(folder)).name, 'first');
    assert.equal(readJson(projectBackupFilePath(folder)).name, 'first', 'the first save still leaves a copy');
    await writeProjectJsonAtomic(folder, { name: 'second' });
    assert.equal(readJson(projectFilePath(folder)).name, 'second');
    assert.equal(readJson(projectBackupFilePath(folder)).name, 'first', 'the replaced project can be recovered');
    assert.equal(fs.existsSync(path.join(folder, 'project.json.tmp')), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('an unreadable project.json is not copied over a good backup', async () => {
  const folder = tempFolder();
  try {
    await writeProjectJsonAtomic(folder, { name: 'good' });
    await writeProjectJsonAtomic(folder, { name: 'good 2' });
    fs.writeFileSync(projectFilePath(folder), '{"name": "torn', 'utf8');
    await writeProjectJsonAtomic(folder, { name: 'recovered' });
    assert.equal(readJson(projectFilePath(folder)).name, 'recovered');
    assert.equal(readJson(projectBackupFilePath(folder)).name, 'good', 'the backup still holds the last good file');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('saving never writes through a linked backup or temp file (#20)', async (t) => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'avs-links-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const outside = path.join(dir, 'outside.txt');
  const folder = path.join(dir, 'project');
  await fs.promises.mkdir(folder);
  await fs.promises.writeFile(outside, 'mine');
  await fs.promises.writeFile(path.join(folder, 'project.json'), '{"v":1}');
  try {
    await fs.promises.symlink(outside, path.join(folder, 'project.backup.json'));
    await fs.promises.symlink(outside, path.join(folder, 'project.json.tmp'));
  } catch { t.skip('links are not allowed here'); return; }
  await writeProjectJsonAtomic(folder, { v: 2 });
  assert.equal(await fs.promises.readFile(outside, 'utf8'), 'mine');
  assert.equal(JSON.parse(await fs.promises.readFile(path.join(folder, 'project.json'), 'utf8')).v, 2);
  assert.equal(JSON.parse(await fs.promises.readFile(path.join(folder, 'project.backup.json'), 'utf8')).v, 1);
});

test('a project.json that is a link to another file is neither read nor copied into the backup (#20)', { skip: process.platform === 'win32' }, async (t) => {
  const outside = tempFolder();
  const folder = tempFolder();
  t.after(() => [outside, folder].forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
  const secret = path.join(outside, 'token.json');
  fs.writeFileSync(secret, '{"token":"mine"}');
  fs.symlinkSync(secret, projectFilePath(folder));
  await assert.rejects(readOwnFile(folder, 'project.json'), /outside the project folder/);
  await writeProjectJsonAtomic(folder, { name: 'new' });
  assert.equal(readJson(projectFilePath(folder)).name, 'new');
  assert.equal(readJson(projectBackupFilePath(folder)).name, 'new');
  assert.equal(readJson(secret).token, 'mine');
  const link = path.join(outside, 'linked project');
  fs.symlinkSync(folder, link);
  assert.equal(JSON.parse(await readOwnFile(link, 'project.json')).name, 'new', 'a linked project folder is fine');
});

test('a project file is not read through a link that leaves the folder, file or folder (#78)', { skip: process.platform === 'win32' }, async (t) => {
  const outside = tempFolder();
  const folder = tempFolder();
  t.after(() => [outside, folder].forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
  fs.writeFileSync(path.join(outside, 'key.png'), 'mine');
  fs.mkdirSync(path.join(folder, 'media'));
  fs.writeFileSync(path.join(folder, 'media', 'a.png'), 'own');
  fs.symlinkSync(path.join(outside, 'key.png'), path.join(folder, 'media', 'b.png'));
  fs.symlinkSync(outside, path.join(folder, 'media', 'linked'));
  fs.symlinkSync(path.join(folder, 'media', 'a.png'), path.join(folder, 'media', 'c.png'));
  assert.equal(String(await readProjectFile(folder, 'media/a.png')), 'own');
  assert.equal(String(await readProjectFile(folder, 'media/c.png')), 'own', 'a link inside the project is fine');
  assert.equal(await readProjectFile(folder, 'media/none.png'), null);
  await assert.rejects(readProjectFile(folder, 'media/b.png'), /outside the project folder/);
  await assert.rejects(readProjectFile(folder, 'media/linked/key.png'), /outside the project folder/);
  await assert.rejects(readProjectFile(folder, '../x'), /outside the project folder/);
  await assert.rejects(readProjectFile(folder, 'media/linked/..'), /./);
  fs.mkdirSync(path.join(folder, 'media', 'dir.png'));
  await assert.rejects(readProjectFile(folder, 'media/dir.png'), /not a file/);
});

test('the JSON files next to project.json are not written as binary data (#78)', () => {
  for (const name of ['project.json', 'Project.JSON', 'project.backup.json', 'pending-tasks.json', 'project.json.', 'project.json::$DATA', 'media/project.json']) {
    assert.throws(() => assertBinaryTarget(name), /Refusing/, name);
  }
  for (const name of ['media/images/a.png', 'conflicts/assets_x/media/a.png', 'media/notes.json.png', 'upscaled.png']) assertBinaryTarget(name);
});

test('a project.json with something else in it counts as unreadable, so the backup is opened (#80)', () => {
  const { parseProjectJson } = require('./project-file');
  for (const raw of ['null', '[]', '"x"', '7']) assert.throws(() => parseProjectJson(raw), /not a project/);
  assert.deepEqual(parseProjectJson('{"name":"A"}'), { name: 'A' });
});
