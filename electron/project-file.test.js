const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeProjectJsonAtomic, projectFilePath, projectBackupFilePath } = require('./project-file');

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
