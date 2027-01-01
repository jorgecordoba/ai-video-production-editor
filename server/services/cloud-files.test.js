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
  await stagePulledFile(folder, 'media/a.png', Buffer.from('new'), 'one');
  await stagePulledFile(folder, 'media/sub/b.png', Buffer.from('b'), 'one');
  assert.equal(read('media/a.png'), 'old');
  assert.equal(fs.existsSync(path.join(folder, 'media', 'sub')), false);
  assert.deepEqual(await applyPulledFiles(folder, ['media/a.png', 'media/sub/b.png'], 'stamp-1', 'one'), []);
  assert.equal(read('media/a.png'), 'new');
  assert.equal(read('media/sub/b.png'), 'b');
  assert.equal(read('conflicts/assets_stamp-1/media/a.png'), 'old');
  // A file that never arrived leaves the one of the project in place.
  const failed = await applyPulledFiles(folder, ['media/a.png'], 'stamp-2', 'one');
  assert.equal(failed.length, 1);
  assert.equal(read('media/a.png'), 'new');
  await clearPulledFiles(folder);
  assert.equal(fs.existsSync(path.join(folder, '.cloud-pull')), false);
});

test('a pull only writes media, inside the project (#79)', async (t) => {
  const folder = project(t);
  for (const bad of ['project.json', 'media/x.json', '../media/a.png', 'media/../project.json', '.cloud-pull/a.png']) {
    await assert.rejects(stagePulledFile(folder, bad, Buffer.from('x'), 'one'), /./, bad);
    assert.equal((await applyPulledFiles(folder, [bad], 's', 'one')).length, 1, bad);
  }
  await assert.rejects(applyPulledFiles(folder, [], '../x', 'one'), /Invalid pull/);
});

test('a link is replaced, not what it points to (#79)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = project(t);
  const outside = project(t);
  fs.writeFileSync(path.join(outside, 'mine.png'), 'mine');
  fs.symlinkSync(path.join(outside, 'mine.png'), path.join(folder, 'media', 'a.png'));
  fs.symlinkSync(outside, path.join(folder, '.cloud-pull'));
  await clearPulledFiles(folder);
  await stagePulledFile(folder, 'media/a.png', Buffer.from('new'), 'one');
  assert.deepEqual(await applyPulledFiles(folder, ['media/a.png'], 's', 'one'), []);
  assert.equal(fs.readFileSync(path.join(folder, 'media', 'a.png'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(outside, 'mine.png'), 'utf8'), 'mine');
  assert.deepEqual(fs.readdirSync(outside).sort(), ['media', 'mine.png']);
});

test('files of a linked folder are never moved or replaced, and conflicts can not leave the project (#79)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = project(t);
  const outside = project(t);
  fs.writeFileSync(path.join(outside, 'tax.pdf'), 'mine');
  fs.symlinkSync(outside, path.join(folder, 'media', 'ref'));
  await stagePulledFile(folder, 'media/ref/tax.pdf', Buffer.from('theirs'), 'one');
  assert.match((await applyPulledFiles(folder, ['media/ref/tax.pdf'], 's', 'one'))[0].reason, /linked folder/);
  assert.equal(fs.readFileSync(path.join(outside, 'tax.pdf'), 'utf8'), 'mine');
  fs.symlinkSync(outside, path.join(folder, 'conflicts'));
  fs.writeFileSync(path.join(folder, 'media', 'a.png'), 'old');
  await stagePulledFile(folder, 'media/a.png', Buffer.from('new'), 'one');
  assert.equal((await applyPulledFiles(folder, ['media/a.png'], 's', 'one')).length, 1);
  assert.equal(fs.readFileSync(path.join(folder, 'media', 'a.png'), 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(outside).sort(), ['media', 'tax.pdf']);
});

test('nothing is staged through a linked temporary folder (#79)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = project(t);
  const outside = project(t);
  fs.symlinkSync(outside, path.join(folder, '.cloud-pull'));
  await assert.rejects(stagePulledFile(folder, 'media/a.png', Buffer.from('x'), 'one'), /link/);
  assert.deepEqual(fs.readdirSync(outside), ['media']);
  await clearPulledFiles(folder);
  fs.writeFileSync(path.join(outside, 'key'), 'mine');
  fs.mkdirSync(path.join(folder, '.cloud-pull', 'one', 'media'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'key'), path.join(folder, '.cloud-pull', 'one', 'media', 'a.png'));
  await stagePulledFile(folder, 'media/a.png', Buffer.from('x'), 'one');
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

test('two pulls of one project never share a file, and each clears its own (#116)', async (t) => {
  const folder = project(t);
  await stagePulledFile(folder, 'media/a.png', Buffer.from('first'), 'one');
  await stagePulledFile(folder, 'media/a.png', Buffer.from('second'), 'two');
  fs.mkdirSync(path.join(folder, '.cloud-pull', 'crashed'));
  // One that starts while the names are being read is kept too.
  const { readdir } = fs.promises;
  t.after(() => { fs.promises.readdir = readdir; });
  const inUse = new Set(['one']);
  fs.promises.readdir = async (...args) => { fs.promises.readdir = readdir; inUse.add('late'); await stagePulledFile(folder, 'media/a.png', Buffer.from('late'), 'late'); return readdir(...args); };
  await clearPulledFiles(folder, (name) => inUse.has(name));
  assert.deepEqual(fs.readdirSync(path.join(folder, '.cloud-pull')).sort(), ['late', 'one']);
  await clearPulledFiles(folder, (name) => name === 'one');
  assert.deepEqual(fs.readdirSync(path.join(folder, '.cloud-pull')), ['one']);
  assert.deepEqual(await applyPulledFiles(folder, ['media/a.png'], 's', 'one'), []);
  assert.equal(fs.readFileSync(path.join(folder, 'media', 'a.png'), 'utf8'), 'first');
  await assert.rejects(stagePulledFile(folder, 'media/a.png', Buffer.from('x'), '../media'), /Invalid pull/);
});

test('when project.json cannot be written, the files of a pull go back (#116)', async (t) => {
  const folder = project(t);
  const read = (name) => fs.readFileSync(path.join(folder, name), 'utf8');
  fs.writeFileSync(path.join(folder, 'media', 'a.png'), 'old');
  const stage = async () => { for (const name of ['a', 'b']) await stagePulledFile(folder, `media/${name}.png`, Buffer.from('new'), 'one'); };
  await stage();
  const full = () => { throw new Error('ENOSPC'); };
  await assert.rejects(applyPulledFiles(folder, ['media/a.png', 'media/b.png'], 's', 'one', full), (error) => error.message === 'ENOSPC' && !error.isMixed);
  assert.equal(read('media/a.png'), 'old');
  assert.equal(fs.existsSync(path.join(folder, 'media', 'b.png')), false);
  // One that cannot go back is said, with where the earlier ones are.
  await stage();
  fs.writeFileSync(path.join(folder, 'media', 'b.png'), 'old b');
  await assert.rejects(applyPulledFiles(folder, ['media/a.png', 'media/b.png'], 's2', 'one', () => { fs.rmSync(path.join(folder, 'conflicts/assets_s2/media/b.png')); full(); }), (error) => error.isMixed && /1 of its files.*conflicts\/assets_s2/.test(error.message));
  assert.equal(read('media/a.png'), 'old');
});

test('a pull that cannot put back a file it moved away stops, and writes no project.json (#116)', async (t) => {
  const folder = project(t);
  const inMedia = (name) => path.join(folder, 'media', name);
  for (const name of ['a', 'b']) { fs.writeFileSync(inMedia(`${name}.png`), 'old'); await stagePulledFile(folder, `media/${name}.png`, Buffer.from('new'), 'one'); }
  const staged = path.join(folder, '.cloud-pull', 'one', 'media', 'b.png');
  const { rename } = fs.promises;
  t.after(() => { fs.promises.rename = rename; });
  // The disk fails at the second file, both ways.
  fs.promises.rename = async (from, to) => { if (to === inMedia('b.png')) throw Object.assign(new Error('EIO'), { code: 'EIO' }); return rename(from, to); };
  let isWritten = false;
  await assert.rejects(applyPulledFiles(folder, ['media/a.png', 'media/b.png'], 's', 'one', () => { isWritten = true; }), (error) => error.isMixed && /EIO/.test(error.message));
  assert.equal(isWritten, false);
  assert.equal(fs.readFileSync(inMedia('a.png'), 'utf8'), 'old');
  assert.ok(fs.existsSync(staged) && fs.existsSync(path.join(folder, 'conflicts/assets_s/media/b.png')));
});

test('a file changed for a link after its check is not read for the cloud copy (#272)', { skip: process.platform === 'win32' }, async (t) => {
  const folder = fs.realpathSync(project(t));
  const file = path.join(folder, 'media', 'a.png');
  const secret = path.join(folder, 'secret');
  fs.writeFileSync(file, 'picture');
  fs.writeFileSync(secret, 'private');
  const stat = fs.promises.stat;
  let isSwapped = false;
  t.mock.method(fs.promises, 'stat', async (name, ...rest) => {
    const found = await stat(name, ...rest);
    if (!isSwapped && name === file) { isSwapped = true; fs.unlinkSync(file); fs.symlinkSync(secret, file); }
    return found;
  });
  await assert.rejects(fingerprintProjectFile(folder, 'media/a.png'));
  assert.ok(isSwapped);
});
