// Where files may be saved, and the links of a project folder (#82, #85).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFileAccess } = require('./file-access');
const { createOutputFolders, assertSameFolder, realFolderOf } = require('./output-folders');
const { holdsProject, findLinks, computersOf, someLeaves } = require('./project-links');
const { setFileGuard } = require('./ffmpeg-handler');
const { exportFilm } = require('./film-export');

const setup = (t, answer = () => true) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'avs-output-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const folder = (name) => { const full = path.join(dir, name); fs.mkdirSync(full, { recursive: true }); return full; };
  const project = folder('project/media');
  const access = createFileAccess({ storePath: path.join(dir, 'known.json') });
  access.allowFolder(path.dirname(project));
  const asked = [];
  const make = () => createOutputFolders({
    storePath: path.join(dir, 'output-folders.json'),
    isOpened: ({ path: name, real }) => [name, real].every((entry) => access.isOpened(entry, { isFolder: true })),
    ask: async ({ lines }) => { asked.push(lines[0]); return answer(); },
  });
  return { dir, folder, project: path.join(dir, 'project'), asked, make };
};

test('a folder outside the project is asked about once, also after a restart; one the user picks is not', async (t) => {
  const { folder, project, asked, make } = setup(t);
  const out = folder('out');
  await make().allow(out);
  await make().allow(out);
  await make().allow(path.join(out, 'below'));
  assert.deepEqual(asked, [out]);
  await make().allow(path.join(project, 'exports'));
  const picked = folder('picked');
  await make().remember(picked);
  await make().allow(picked);
  await make().allow(folder('picked-2'));
  assert.deepEqual(asked, [out, folder('picked-2')]);
});

test('a no is an error, and nothing is remembered', async (t) => {
  const { folder, asked, make } = setup(t, () => false);
  const outputs = make();
  for (let i = 0; i < 2; i += 1) await assert.rejects(outputs.allow(folder('out')), /did not allow/);
  assert.equal(asked.length, 2);
});

test('a linked folder of the project is asked about, with the place it leads to', async (t) => {
  const { dir, folder, project, asked, make } = setup(t);
  const outputs = make();
  await outputs.allowInside(project, path.join(project, 'exports/audio'));
  fs.symlinkSync(folder('home'), path.join(project, 'exports'));
  await outputs.allowInside(project, path.join(project, 'exports/audio'));
  assert.deepEqual(asked, [`${project}/exports/audio (leads to ${dir}/home/audio)`]);
  // A project the app has not read yet is not a reason to ask.
  await outputs.allowInside(folder('new'), folder('new/exports'));
  assert.equal(asked.length, 1);
});

test('an export asks about links on the way to its folder', async (t) => {
  const { project } = setup(t);
  const calls = [];
  const stop = (name) => async (...args) => { calls.push([name, ...args]); if (name === 'inside') throw new Error('stop'); };
  const allowAll = { assertReadable: () => undefined, assertKnownComputer: () => undefined, assertWritable: () => undefined };
  t.after(() => setFileGuard(allowAll));
  setFileGuard({ ...allowAll, allowInside: stop('inside') });
  const png = path.join(project, 'media/a.png');
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const timeline = {
    timelineTracks: [{ id: 'v1', type: 'video', name: 'V1' }],
    mediaItems: [{ id: 'm', type: 'image', name: 'a.png', path: 'media/a.png' }],
    timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v1', start: 0, end: 1, duration: 1, speed: 1 }],
  };
  const settings = { width: 320, height: 180, fps: 24, filename: 'a' };
  await assert.rejects(exportFilm(project, timeline, settings), /stop/);
  assert.deepEqual(calls, [['inside', project, path.join(project, 'exports'), undefined]]);
});

test('the links of a project are found without following them', async (t) => {
  const { dir, folder, project } = setup(t);
  assert.equal(await someLeaves(project, await findLinks(project)), false);
  fs.writeFileSync(path.join(project, 'media/a.png'), 'x');
  fs.symlinkSync('a.png', path.join(project, 'media/same.png'));
  assert.equal(await someLeaves(project, await findLinks(project)), false, 'one that stays in the folder');
  fs.symlinkSync(folder('home/deep'), path.join(project, 'media/disk'));
  fs.symlinkSync(path.join(dir, 'gone'), path.join(project, 'media/disk-2'));
  const { links, incomplete } = await findLinks(project);
  assert.equal(incomplete, false);
  assert.deepEqual(links.map(({ path: name, target }) => [path.basename(name), target]).sort(), [['disk', path.join(dir, 'home/deep')], ['disk-2', path.join(dir, 'gone')], ['same.png', path.join(project, 'media/a.png')]]);
  assert.equal(await someLeaves(project, { links }), true);
  assert.equal(await someLeaves(project, { links: links.filter((link) => link.path.endsWith('disk-2')) }), true, 'its disk may be connected later');
});

test('a folder that cannot be listed, or too many files, count as links that leave the project', async (t) => {
  const { folder, project } = setup(t);
  assert.equal(await someLeaves(project, await findLinks(project, { maxEntries: 0 })), true);
  if (process.getuid?.() === 0 || process.platform === 'win32') return; // root lists everything
  const closed = folder('project/media/closed');
  fs.symlinkSync(folder('home'), path.join(closed, 'cover.png'));
  fs.chmodSync(closed, 0o111); // its files still open by name
  const found = await findLinks(project).finally(() => fs.chmodSync(closed, 0o755));
  assert.deepEqual(found, { links: [], incomplete: true });
  assert.equal(await someLeaves(project, found), true);
});

test('a project is found by its file on the disk, also as a link that leads nowhere', async (t) => {
  const { project } = setup(t);
  assert.equal(await holdsProject(project, ['project.json']), false);
  fs.symlinkSync('/nowhere/x', path.join(project, 'project.json'));
  assert.equal(await holdsProject(project, ['project.json', 'project.backup.json']), true);
  const main = fs.readFileSync(path.join(__dirname, 'studio-services.js'), 'utf8');
  const load = main.slice(main.indexOf("ipc.handle('project:load'"));
  assert.ok(load.indexOf('allowUncheckedLinks(') > 0 && load.indexOf('allowUncheckedLinks(') < load.indexOf('openProjectFile('));
});

test('on Windows a link says which computer it leads to; one that hides it is refused', (t) => {
  const { dir } = setup(t);
  const access = createFileAccess({ storePath: path.join(dir, 'known-2.json'), platform: 'win32' });
  const of = (...targets) => computersOf(targets.map((target) => ({ target })), access, 'win32');
  assert.deepEqual(of('C:\\a', '\\\\nas\\x', '\\\\?\\UNC\\nas\\y', '\\\\?\\Volume{1b2c}\\', '\\\\?\\C:\\a'), ['nas']);
  assert.throws(() => of('\\\\;LanmanRedirector\\nas\\x'), /cannot be opened/);
  assert.throws(() => of('\\\\.\\pipe\\x'), /cannot be opened/);
});

test('what the app saves by itself asks once about a linked folder, and a no does not stop the save', async (t) => {
  let answer = false;
  const { folder, project, asked, make } = setup(t, () => answer);
  const outputs = make();
  assert.equal(await outputs.maySaveInside(project, path.join(project, 'scripts')), true);
  fs.symlinkSync(folder('home'), path.join(project, 'scripts'));
  const atOnce = Array.from({ length: 7 }, () => outputs.maySaveInside(project, path.join(project, 'scripts')));
  assert.ok((await Promise.all(atOnce)).every((yes) => !yes));
  assert.equal(await outputs.maySaveInside(project, path.join(project, 'scripts')), false);
  assert.equal(asked.length, 1);
  answer = true;
  assert.equal(await outputs.isAllowedInside(project, path.join(project, 'scripts')), false);
  const again = make();
  assert.equal(await again.maySaveInside(project, path.join(project, 'scripts')), true);
  // After the yes: without a question, and not for where the link leads later.
  assert.equal(await again.isAllowedInside(project, path.join(project, 'scripts')), true);
  fs.unlinkSync(path.join(project, 'scripts'));
  fs.symlinkSync(folder('elsewhere'), path.join(project, 'scripts'));
  assert.equal(await again.isAllowedInside(project, path.join(project, 'scripts')), false);
  assert.equal(asked.length, 2);
});

test('a failed question is not a no: the next save asks again', async (t) => {
  let fails = true;
  const { folder, project, make } = setup(t, () => { if (fails) throw new Error('window closed'); return true; });
  const outputs = make();
  fs.symlinkSync(folder('home'), path.join(project, 'scripts'));
  assert.equal(await outputs.maySaveInside(project, path.join(project, 'scripts')), false);
  fails = false;
  assert.equal(await outputs.maySaveInside(project, path.join(project, 'scripts')), true);
});

test('project.json that is a link is judged by its text, also in two steps, without following it', async (t) => {
  const { folder, project } = setup(t);
  const { readOwnFile } = require('./project-file');
  fs.writeFileSync(path.join(project, 'real.json'), '{}');
  fs.symlinkSync('real.json', path.join(project, 'inside.json'));
  assert.equal((await readOwnFile(project, 'inside.json')).toString(), '{}');
  // Nothing is there: following the link would say ENOENT.
  fs.symlinkSync(path.join(folder('home'), 'gone.json'), path.join(folder('project/deep'), 'next.json'));
  fs.symlinkSync(path.join('deep', 'next.json'), path.join(project, 'project.json'));
  await assert.rejects(readOwnFile(project, 'project.json'), /outside the project folder/);
});

test('a link changed while the question is open is not used', async (t) => {
  const { folder, project, make, dir } = setup(t, () => { fs.unlinkSync(path.join(dir, 'out')); fs.symlinkSync(folder('other'), path.join(dir, 'out')); return true; });
  const link = path.join(dir, 'out');
  fs.symlinkSync(folder('home'), link);
  const before = { path: link, real: await realFolderOf(link) };
  await assert.rejects(make().allow(link), /changed while/);
  await assert.rejects(assertSameFolder(before), /changed while/);
  await assertSameFolder({ path: project, real: project });
});

test('the project save asks before a linked folder, and each question has its own yes (#85)', () => {
  // Read, not run.
  const main = fs.readFileSync(path.join(__dirname, 'studio-services.js'), 'utf8');
  const save = main.slice(main.indexOf('const saveProject = '), main.indexOf("ipc.handle('project:load'"));
  assert.ok(save.indexOf('isAllowedInside') > 0 && save.indexOf('isAllowedInside') < save.indexOf('makeFolderOf(') && save.includes('maySaveInside'));
  assert.match(main, /context\.isProject \? askAboutAgentProject : askAboutAgentOutput/);
});

test('a link that leaves the folder is not followed to find that out', async (t) => {
  const { dir, folder, project } = setup(t);
  fs.symlinkSync(path.join(dir, 'home/next'), path.join(project, 'media/a.png'));
  fs.symlinkSync(folder('far'), path.join(folder('home'), 'next'));
  const real = fs.promises.realpath;
  t.after(() => { fs.promises.realpath = real; });
  const followed = [];
  fs.promises.realpath = async (name) => { followed.push(name); return real(name); };
  assert.equal(await someLeaves(project, await findLinks(project)), true);
  assert.deepEqual(followed, []);
  // One to the folder itself stays in it.
  fs.unlinkSync(path.join(project, 'media/a.png'));
  fs.symlinkSync('..', path.join(project, 'media/top'));
  assert.equal(await someLeaves(project, await findLinks(project)), false);
});

test('a folder the user takes out of the list is asked about again (#87)', async (t) => {
  const { folder, asked, make } = setup(t);
  const [one, two] = [folder('out'), folder('picked')];
  const outputs = make();
  await outputs.allow(one);
  await outputs.remember(two);
  assert.deepEqual(outputs.list(), [one, two].sort());
  [one, two].forEach(outputs.forget);
  assert.deepEqual([outputs.list(), make().list()], [[], []], 'also after a restart');
  await outputs.allow(one);
  await outputs.allow(two);
  assert.deepEqual(asked, [one, one, two]);
});

test('a yes is kept for the folder that was shown, not for where its name leads by then (#272)', async (t) => {
  const { dir, folder, asked, make } = setup(t);
  const [shown, other] = [folder('shown'), folder('other')];
  fs.symlinkSync(other, path.join(dir, 'link'));
  const folders = make();
  folders.rememberReal(shown);
  assert.deepEqual(folders.list(), [shown]);
  await folders.allow(path.join(dir, 'link'));
  assert.equal(asked.length, 1);
});
