const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { applyPulledFiles, clearPulledFiles, fingerprintProjectFile, stagePulledFile } = require('./cloud-files');

const project = (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-files-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(folder, 'media'));
  return folder;
};
const sha = (data) => crypto.createHash('sha256').update(data).digest();

test('fingerprints match the hashes of Dropbox and Google Drive (#79)', async (t) => {
  const folder = project(t);
  const block = 4 * 1024 * 1024;
  for (const size of [0, 5, block, block + 7, 2 * block]) {
    const data = crypto.randomBytes(size);
    fs.writeFileSync(path.join(folder, 'media', `f${size}.mp4`), data);
    const blocks = [];
    for (let start = 0; start < size; start += block) blocks.push(sha(data.subarray(start, start + block)));
    assert.deepEqual(await fingerprintProjectFile(folder, `media/f${size}.mp4`), {
      size, md5: crypto.createHash('md5').update(data).digest('hex'), dropbox: sha(Buffer.concat(blocks)).toString('hex'),
    });
  }
  assert.equal(await fingerprintProjectFile(folder, 'media/none.mp4'), null);
  await assert.rejects(fingerprintProjectFile(folder, '../x'), /outside/);
});

test('a changed file gets a new fingerprint (#79)', async (t) => {
  const folder = project(t);
  const file = path.join(folder, 'media', 'a.png');
  fs.writeFileSync(file, 'one');
  const before = await fingerprintProjectFile(folder, 'media/a.png');
  fs.writeFileSync(file, 'two');
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.notEqual((await fingerprintProjectFile(folder, 'media/a.png')).md5, before.md5);
});

test('a pull changes nothing until it is applied, and keeps what it replaces (#79)', async (t) => {
  const folder = project(t);
  const read = (name) => fs.readFileSync(path.join(folder, name), 'utf8');
  fs.writeFileSync(path.join(folder, 'media', 'a.png'), 'old');
  await clearPulledFiles(folder);
  await stagePulledFile(folder, 'media/a.png', Buffer.from('new'));
  await stagePulledFile(folder, 'media/sub/b.png', Buffer.from('b'));
  assert.equal(read('media/a.png'), 'old');
  assert.equal(fs.existsSync(path.join(folder, 'media', 'sub')), false);
  assert.deepEqual(await applyPulledFiles(folder, ['media/a.png', 'media/sub/b.png'], 'stamp-1'), []);
  assert.equal(read('media/a.png'), 'new');
  assert.equal(read('media/sub/b.png'), 'b');
  assert.equal(read('conflicts/assets_stamp-1/media/a.png'), 'old');
  // A file that never arrived leaves the one of the project in place.
  const failed = await applyPulledFiles(folder, ['media/a.png'], 'stamp-2');
  assert.equal(failed.length, 1);
  assert.equal(read('media/a.png'), 'new');
  await clearPulledFiles(folder);
  assert.equal(fs.existsSync(path.join(folder, '.cloud-pull')), false);
});

test('a pull only writes media, inside the project (#79)', async (t) => {
  const folder = project(t);
  for (const bad of ['project.json', 'media/x.json', '../media/a.png', 'media/../project.json', '.cloud-pull/a.png']) {
    await assert.rejects(stagePulledFile(folder, bad, Buffer.from('x')), /./, bad);
    assert.equal((await applyPulledFiles(folder, [bad], 's')).length, 1, bad);
  }
  await assert.rejects(applyPulledFiles(folder, [], '../x'), /Invalid pull/);
});

test('a link is replaced, not what it points to (#79)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = project(t);
  const outside = project(t);
  fs.writeFileSync(path.join(outside, 'mine.png'), 'mine');
  fs.symlinkSync(path.join(outside, 'mine.png'), path.join(folder, 'media', 'a.png'));
  fs.symlinkSync(outside, path.join(folder, '.cloud-pull'));
  await clearPulledFiles(folder);
  await stagePulledFile(folder, 'media/a.png', Buffer.from('new'));
  assert.deepEqual(await applyPulledFiles(folder, ['media/a.png'], 's'), []);
  assert.equal(fs.readFileSync(path.join(folder, 'media', 'a.png'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(outside, 'mine.png'), 'utf8'), 'mine');
  assert.deepEqual(fs.readdirSync(outside).sort(), ['media', 'mine.png']);
});

test('files of a linked folder are never moved or replaced, and conflicts can not leave the project (#79)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = project(t);
  const outside = project(t);
  fs.writeFileSync(path.join(outside, 'tax.pdf'), 'mine');
  fs.symlinkSync(outside, path.join(folder, 'media', 'ref'));
  await stagePulledFile(folder, 'media/ref/tax.pdf', Buffer.from('theirs'));
  assert.match((await applyPulledFiles(folder, ['media/ref/tax.pdf'], 's'))[0].reason, /linked folder/);
  assert.equal(fs.readFileSync(path.join(outside, 'tax.pdf'), 'utf8'), 'mine');
  fs.symlinkSync(outside, path.join(folder, 'conflicts'));
  fs.writeFileSync(path.join(folder, 'media', 'a.png'), 'old');
  await stagePulledFile(folder, 'media/a.png', Buffer.from('new'));
  assert.equal((await applyPulledFiles(folder, ['media/a.png'], 's')).length, 1);
  assert.equal(fs.readFileSync(path.join(folder, 'media', 'a.png'), 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(outside).sort(), ['media', 'tax.pdf']);
});

test('nothing is staged through a linked temporary folder (#79)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = project(t);
  const outside = project(t);
  fs.symlinkSync(outside, path.join(folder, '.cloud-pull'));
  await assert.rejects(stagePulledFile(folder, 'media/a.png', Buffer.from('x')), /link/);
  assert.deepEqual(fs.readdirSync(outside), ['media']);
  await clearPulledFiles(folder);
  fs.writeFileSync(path.join(outside, 'key'), 'mine');
  fs.mkdirSync(path.join(folder, '.cloud-pull', 'media'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'key'), path.join(folder, '.cloud-pull', 'media', 'a.png'));
  await stagePulledFile(folder, 'media/a.png', Buffer.from('x'));
  assert.equal(fs.readFileSync(path.join(outside, 'key'), 'utf8'), 'mine');
});

test('a file replaced with the same size and date gets a new fingerprint (#79)', async (t) => {
  const folder = project(t);
  const file = path.join(folder, 'media', 'a.png');
  const date = new Date(Date.now() - 60_000);
  fs.writeFileSync(file, 'one');
  fs.utimesSync(file, date, date);
  const before = await fingerprintProjectFile(folder, 'media/a.png');
  fs.writeFileSync(file, 'two');
  fs.utimesSync(file, date, date);
  assert.notEqual((await fingerprintProjectFile(folder, 'media/a.png')).md5, before.md5);
});

test('a file over 1 GB is not read (#79)', async (t) => {
  const folder = project(t);
  const file = path.join(folder, 'media', 'a.mp4');
  fs.writeFileSync(file, '');
  fs.truncateSync(file, 1024 ** 3 + 1);
  assert.deepEqual(await fingerprintProjectFile(folder, 'media/a.mp4'), { size: 1024 ** 3 + 1, md5: '', dropbox: '' });
});
