const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { assertBinaryTarget, readOwnFile, readProjectFile, writeProjectJsonAtomic, projectFilePath, projectBackupFilePath, PRE_V3_BACKUP_NAME, SUPPORTED_PROJECT_VERSION, assertMayReplaceProject, assertFolderNotNewer, assertOwnName, inTurn, prepareProjectSave, openProjectFile, placeInFolder, repairProjectFile, writeWhole } = require('./project-file');
const { messageOfError } = require('./disk-errors');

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

/** A folder with these files, removed at the end. */
const folderWith = (t, files) => {
  const folder = tempFolder();
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
  return { folder, read: (name) => fs.readFileSync(path.join(folder, name), 'utf8'), names: () => fs.readdirSync(folder).sort() };
};

test('the project from before format 3 is kept once, byte by byte (#96)', async (t) => {
  const original = '\uFEFF{ "version": 2,\r\n "name":"old" }\n';
  const { folder, read, names } = folderWith(t, { 'project.json': original });
  for (const name of ['first', 'second', 'third']) await writeProjectJsonAtomic(folder, { version: 3, name });
  assert.equal(read(PRE_V3_BACKUP_NAME), original);
  assert.equal(JSON.parse(read('project.json')).name, 'third');
  assert.deepEqual(names(), ['project.backup.json', 'project.json', PRE_V3_BACKUP_NAME]);
  // An older version of the app saved it again: the first copy stays.
  fs.writeFileSync(projectFilePath(folder), '{"version":2,"name":"older app"}');
  await writeProjectJsonAtomic(folder, { version: 3, name: 'fourth' });
  assert.equal(read(PRE_V3_BACKUP_NAME), original);
});

test('a new project, or one already in format 3, gets no copy; one without a version does', async (t) => {
  const made = folderWith(t, {});
  await writeProjectJsonAtomic(made.folder, { version: 3 });
  await writeProjectJsonAtomic(made.folder, { version: 3 });
  assert.equal(made.names().includes(PRE_V3_BACKUP_NAME), false);
  const bare = folderWith(t, { 'project.json': '{"name":"bare"}' });
  await writeProjectJsonAtomic(bare.folder, { version: 3 });
  assert.equal(bare.read(PRE_V3_BACKUP_NAME), '{"name":"bare"}');
});

test('without the copy nothing is saved, and one cut short is written again', async (t) => {
  const { folder, read } = folderWith(t, { 'project.json': '{"version":2}', [PRE_V3_BACKUP_NAME]: '{"vers' });
  const full = { ...fs.promises, writeFile: async (target, ...rest) => { if (String(target).includes('pre-v3')) throw new Error('ENOSPC'); return fs.promises.writeFile(target, ...rest); } };
  await assert.rejects(writeProjectJsonAtomic(folder, { version: 3 }, full), /nothing was saved: ENOSPC/);
  assert.equal(read('project.json'), '{"version":2}');
  await writeProjectJsonAtomic(folder, { version: 3 });
  assert.equal(read(PRE_V3_BACKUP_NAME), '{"version":2}');
});

test('a project of a newer format is never written over, nor taken back to an older one', async (t) => {
  const newer = `{"version":${SUPPORTED_PROJECT_VERSION + 1}}`;
  const { folder, read, names } = folderWith(t, { 'project.json': newer });
  await assert.rejects(writeProjectJsonAtomic(folder, { version: 3 }), /newer version of this app/);
  await assert.rejects(assertMayReplaceProject(folder), /newer version of this app/);
  assert.equal(read('project.json'), newer);
  assert.deepEqual(names(), ['project.json']);
  // Its project.json cannot be read: the backup tells.
  const torn = folderWith(t, { 'project.json': '{"ver', 'project.backup.json': newer });
  await assert.rejects(writeProjectJsonAtomic(torn.folder, { version: 3 }), /newer version of this app/);
  const current = folderWith(t, { 'project.json': '{"version":3}' });
  await assert.rejects(writeProjectJsonAtomic(current.folder, JSON.parse(newer)), /newer version of this app/);
  await writeProjectJsonAtomic(current.folder, { version: 2, name: 'pulled' });
  assert.deepEqual(JSON.parse(current.read('project.json')), { version: 3, name: 'pulled' });
});

test('the copy is also of the backup, when that is all there is, and of a folder copied with hard links', async (t) => {
  const old = '{ "version": 2, "name": "only here" }';
  const { folder, read } = folderWith(t, { 'project.json': '{"torn', 'project.backup.json': old });
  await repairProjectFile(folder, await openProjectFile(folder));
  await writeProjectJsonAtomic(folder, { version: 3 });
  assert.equal(read(PRE_V3_BACKUP_NAME), old, 'byte by byte, although the repair wrote project.json again');
  fs.linkSync(path.join(folder, PRE_V3_BACKUP_NAME), path.join(folder, 'snapshot.json'));
  fs.writeFileSync(projectFilePath(folder), '{"version":2,"name":"older app"}');
  await writeProjectJsonAtomic(folder, { version: 3 });
  assert.equal(read(PRE_V3_BACKUP_NAME), old);
});

test('the copy is made before the files of a save', async (t) => {
  const { folder, read } = folderWith(t, { 'project.json': '{"version":2}' });
  await prepareProjectSave(folder, { version: 3 });
  assert.equal(read(PRE_V3_BACKUP_NAME), '{"version":2}');
  const main = fs.readFileSync(path.join(__dirname, 'studio-services.js'), 'utf8');
  const save = main.slice(main.indexOf("ipc.handle('project:save'"));
  assert.ok(save.indexOf('prepareProjectSave(') > 0 && save.indexOf('prepareProjectSave(') < save.indexOf('writeInProject('));
});

test('a file the disk does not give now is not taken for a damaged one', async (t) => {
  const { folder, read } = folderWith(t, { 'project.json': '{"version":4}', 'project.backup.json': '{"version":3}' });
  const busy = { ...fs.promises, readFile: async () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); } };
  await assert.rejects(writeProjectJsonAtomic(folder, { version: 3 }, busy), /cannot be read now \(EIO\)/);
  assert.equal(read('project.json'), '{"version":4}');
});

test('only a repair writes, and the damaged file is kept (#84)', async (t) => {
  const { folder, read, names } = folderWith(t, { 'project.json': '{"torn', 'project.backup.json': '{"version":3,"name":"before"}' });
  const opened = await openProjectFile(folder);
  assert.equal(opened.project.name, 'before');
  assert.equal(opened.recovered.reason, 'it is damaged', 'without a word of the file');
  assert.deepEqual(names(), ['project.backup.json', 'project.json'], 'the Library only looks');
  assert.equal(await repairProjectFile(folder, opened), true);
  assert.equal(read('project.unreadable.json'), '{"torn');
  assert.equal(JSON.parse(read('project.json')).name, 'before');
  assert.equal((await openProjectFile(folder)).recovered, null);
  // Somebody put it right while the user was being asked.
  await assert.rejects(repairProjectFile(folder, opened), /changed while it was being opened/);
  fs.rmSync(projectFilePath(folder));
  const missing = await openProjectFile(folder);
  assert.match(missing.recovered.reason, /missing/);
  assert.equal(await repairProjectFile(folder, missing), false);
  assert.equal(JSON.parse(read('project.json')).name, 'before');
});

test('a damaged project of a newer format is left as it is', async (t) => {
  const { folder, names } = folderWith(t, { 'project.json': '{"torn', 'project.backup.json': '{"version":4}' });
  assert.equal(await repairProjectFile(folder, await openProjectFile(folder)), false);
  assert.deepEqual(names(), ['project.backup.json', 'project.json']);
});

test('two writes of a folder at once do not take each other\'s temp file', async (t) => {
  const { folder, read, names } = folderWith(t, { 'project.json': '{"version":2}' });
  await Promise.all(Array.from({ length: 8 }, (_, name) => writeProjectJsonAtomic(folder, { version: 3, name })));
  assert.equal(JSON.parse(read('project.json')).name, 7);
  assert.deepEqual(names(), ['project.backup.json', 'project.json', PRE_V3_BACKUP_NAME]);
});

test('the files the app keeps are not written or deleted by name, in any folder', () => {
  for (const name of [PRE_V3_BACKUP_NAME, 'Project.Pre-V3.Backup.JSON', `${PRE_V3_BACKUP_NAME}. `, `${PRE_V3_BACKUP_NAME}::$DATA`, `media/back/${PRE_V3_BACKUP_NAME}`, 'project.backup.json', 'PROJEC~1.JSO', 'project.jſon', 'Project.JSON',
    'media/back/project.json', 'project.json.', 'project.json::$DATA', 'media/back/pending-tasks.json', 'pending-tasks.json ']) assert.throws(() => assertOwnName(name), /is a file of the app/, name);
  for (const name of ['media/images/a.png', 'project.json', 'pending-tasks.json', 'runway-tasks.json', 'conflicts/project_conflict_1.json']) assertOwnName(name);
});

test('a pipe, an old temp file or a planted copy in the folder does not stop a save', { skip: process.platform !== 'linux' }, async (t) => {
  const old = '{"version":2,"name":"mine"}';
  const { folder, read, names } = folderWith(t, { 'project.json': old, 'project.json.tmp': 'crash', [PRE_V3_BACKUP_NAME]: '{}' });
  // Sockets: like pipes, they are not files, and the tests may make them.
  for (const name of [`${PRE_V3_BACKUP_NAME}.tmp`, 'project.backup.json']) {
    const server = require('net').createServer();
    await new Promise((done) => { server.listen(path.join(folder, name), done); });
    t.after(() => server.close());
  }
  await writeProjectJsonAtomic(folder, { version: 3 });
  assert.equal(read(PRE_V3_BACKUP_NAME), old);
  assert.deepEqual(names(), ['project.backup.json', 'project.json', PRE_V3_BACKUP_NAME]);
});

test('a file put back between two reads is not taken for the damaged one', async (t) => {
  const { folder, read } = folderWith(t, { 'project.backup.json': '{"version":3,"name":"old"}' });
  const opened = await openProjectFile(folder);
  assert.equal(opened.recovered.damaged, null);
  fs.writeFileSync(projectFilePath(folder), '{"version":3,"name":"synced"}');
  await assert.rejects(repairProjectFile(folder, opened), /changed while it was being opened/);
  assert.equal(JSON.parse(read('project.json')).name, 'synced');
});

test('a whole save is one turn, and a failed one does not stop the next', async () => {
  const order = [];
  const save = (name, fail) => inTurn('/made-up', async () => {
    order.push(`${name} files`);
    await new Promise((done) => { setTimeout(done, 5); });
    if (fail) throw new Error('full');
    order.push(`${name} project`);
  });
  const [first] = await Promise.allSettled([save('a', true), save('b'), save('c')]);
  assert.equal(first.status, 'rejected');
  assert.deepEqual(order, ['a files', 'b files', 'b project', 'c files', 'c project']);
});

test('a folder is looked at again when its project.json changes', async (t) => {
  const { folder } = folderWith(t, { 'project.json': '{"version":3}' });
  await assertFolderNotNewer(folder);
  await assertFolderNotNewer(folder);
  fs.writeFileSync(projectFilePath(folder), '{"version":4,"name":"synced"}');
  await assert.rejects(assertFolderNotNewer(folder), /newer version of this app/);
});

test('the page and the local server read the same project format', async () => {
  const page = await import('../../src/utils/projectVersion.ts');
  assert.equal(page.SUPPORTED_PROJECT_VERSION, SUPPORTED_PROJECT_VERSION);
  assert.deepEqual([{ version: 2 }, {}, null, { version: 3 }, { version: 4 }, { version: '5.0.1' }, { version: 'x' }, { version: Infinity }].map(page.newerProjectVersion), [null, null, null, null, 4, 5, null, Infinity]);
});

test('a save waits until its bytes are on the disk, and a copy cut short never replaces the last one (#155)', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'project-durable-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  await writeProjectJsonAtomic(folder, { version: 3, name: 'one' });
  await writeProjectJsonAtomic(folder, { version: 3, name: 'two' });
  const done = [];
  let cutAt = Infinity;
  const watched = {
    ...fs.promises,
    writeFile: async (target, data, options) => {
      done.push(`write ${path.basename(target)}${options?.flush ? ' to the disk' : ''}`);
      if (done.length === cutAt) { fs.writeFileSync(target, String(data).slice(0, 5)); throw new Error('the power went'); }
      return fs.promises.writeFile(target, data, options);
    },
    rename: async (from, to) => { done.push(`to ${path.basename(to)}`); return fs.promises.rename(from, to); },
  };
  const nameIn = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).name;
  cutAt = 1;
  await assert.rejects(writeProjectJsonAtomic(folder, { version: 3, name: 'three' }, watched), /the power went/);
  assert.deepEqual([nameIn(projectFilePath(folder)), nameIn(projectBackupFilePath(folder))], ['two', 'one']);
  done.length = 0;
  cutAt = Infinity;
  await writeProjectJsonAtomic(folder, { version: 3, name: 'three' }, watched);
  assert.deepEqual(done, ['write project.json.tmp to the disk', 'to project.backup.json', 'write project.json.tmp to the disk', 'to project.json']);
  assert.deepEqual([nameIn(projectFilePath(folder)), nameIn(projectBackupFilePath(folder))], ['three', 'two']);
});

test('a disk that gets full leaves no file cut short, and says it in words (#158)', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'whole-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const target = path.join(folder, 'take.mp4');
  const noSpace = { ...fs.promises, writeFile: async (file, data, options) => { await fs.promises.writeFile(file, data.subarray(0, 2), options); throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', syscall: 'write' }); } };
  const failure = await writeWhole(target, Buffer.from('whole'), noSpace).then(() => null, (error) => error);
  assert.match(messageOfError(failure), /^The disk is full/);
  assert.deepEqual(fs.readdirSync(folder), []);
  await writeWhole(target, Buffer.from('whole'));
  await assert.rejects(writeWhole(target, Buffer.from('other'), noSpace));
  assert.equal(fs.readFileSync(target, 'utf8'), 'whole');
  assert.deepEqual(fs.readdirSync(folder), ['take.mp4']);
  assert.match(messageOfError(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES', syscall: 'open', path: '/films/a.png' })), /permissions of the folder\. \(\/films\/a\.png\)/);
  assert.equal(messageOfError(new Error('Something else')), 'Something else');
});

test('a file changed for a link after it was checked is not the one that is read (#259)', { skip: process.platform === 'win32' }, async (t) => {
  const { folder } = folderWith(t, { 'project.json': '{"version":3}', 'a.txt': 'mine' });
  const secret = path.join(folderWith(t, { key: 'secret' }).folder, 'key');
  const changing = (name) => ({ ...fs.promises, readFile: async (file, ...rest) => {
    fs.rmSync(path.join(folder, name));
    fs.symlinkSync(secret, path.join(folder, name));
    return fs.promises.readFile(file, ...rest);
  } });
  assert.equal(String(await readOwnFile(folder, 'project.json', changing('project.json'))), '{"version":3}');
  assert.equal(String(await readProjectFile(folder, 'a.txt', changing('a.txt'))), 'mine');
});

test('a finished file takes a free name, in that folder and no other (#263)', { skip: process.platform === 'win32' }, async (t) => {
  const { folder } = folderWith(t, { 'taken.mp4': 'old' });
  const real = fs.realpathSync(folder);
  const source = path.join(folderWith(t, { film: 'new' }).folder, 'film');
  assert.equal(await placeInFolder(source, real, 'taken.mp4', { copyName: '.c' }), null);
  assert.equal(await placeInFolder(source, real, 'film.mp4', { copyName: '.c' }), path.join(real, 'film.mp4'));
  assert.deepEqual(fs.readdirSync(real).sort(), ['film.mp4', 'taken.mp4']);
  // Another disk, where the name of the copy is taken: an error, not one more name to try without end.
  const { link } = fs.promises;
  t.mock.method(fs.promises, 'link', async (from, to) => { if (from === source) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); return link(from, to); });
  fs.writeFileSync(path.join(real, '.c'), 'x');
  await assert.rejects(placeInFolder(source, real, 'far.mp4', { copyName: '.c' }), { code: 'EEXIST' });
  assert.equal(await placeInFolder(source, real, 'far.mp4', { copyName: '.d' }), path.join(real, 'far.mp4'));
  assert.deepEqual(fs.readdirSync(real).sort(), ['.c', 'far.mp4', 'film.mp4', 'taken.mp4']);
  const linked = `${real}-link`;
  fs.symlinkSync(real, linked);
  t.after(() => fs.rmSync(linked));
  await assert.rejects(placeInFolder(source, linked, 'other.mp4', { copyName: '.c' }));
  assert.equal(fs.readFileSync(path.join(real, 'taken.mp4'), 'utf8'), 'old');
});
