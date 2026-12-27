// Files an agent names outside the project and the folders the user opened (#80).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { filesNamedIn, folderToList, outputOf, resolveFileArgs, assertProjectFolder } = require('./agent-file-args');
const { createFileConsent } = require('./consent');
const { createFileAccess } = require('./file-access');

const setup = (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'avs-agent-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name) => { const full = path.join(dir, name); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, 'x'); return full; };
  const access = createFileAccess({ storePath: path.join(dir, 'known.json'), openRoots: [dir], ownFolders: [path.join(dir, 'cache')] });
  return { dir, file, access };
};

const at = (file) => ({ path: file, real: file, isFolder: false });

test('only what the user opened, and what the app made, needs no question', (t) => {
  const { dir, file, access } = setup(t);
  const secret = file('home/tax.png');
  access.allowFolder(path.join(dir, 'project'));
  assert.equal(access.isOpened(file('project/media/a.png')), true);
  assert.equal(access.isOpened(file('cache/a.png')), true);
  assert.equal(access.isOpened(path.join(dir, 'project'), { isFolder: true }), true);
  assert.equal(access.isOpened(path.join(dir, 'home'), { isFolder: true }), false);
  assert.equal(access.isOpened(secret), false, 'readable, like the temporary folder, but nobody picked it');
  assert.equal(access.isOpened(path.join(dir, 'project/../home/tax.png')), false);
  assert.equal(access.isOpened(file('project-2/a.png')), false);
  fs.symlinkSync(secret, path.join(dir, 'project/link.png'));
  assert.equal(access.isOpened(path.join(dir, 'project/link.png')), false, 'a link that leaves the folder');
});

test('a file is found however an agent writes it', async (t) => {
  const { dir, file, access } = setup(t);
  const target = file('home/my clip #1.png');
  const url = pathToFileURL(target).href;
  const spellings = [
    { paths: [target] }, { ids: [`  ${target}\n`] }, { urls: [url] }, { urls: [url.replace('file://', 'FILE:')] }, { urls: [`file://${target}`] }, { urls: [`${url}?v=1`] },
    { filePath: encodeURI(target).replace('#', '%23') }, { deep: [{ settings: { image: target } }] }, { json: JSON.stringify({ nodes: [{ path: target }] }) },
    { path: target.replace(/\//g, '//') }, { path: path.relative(path.join(dir, 'app/dist'), target) },
    ...(process.platform === 'win32' ? [] : [{ path: target.replace(/\//g, '\\') }]),
  ];
  const pageFolder = path.join(dir, 'app/dist');
  const found = async (args) => (await filesNamedIn(args, access, { pageFolder })).map((entry) => entry.path);
  const parent = path.dirname(target);
  spellings.push(
    { path: `\u00A0${target}\uFEFF` }, { url: `${url}?${'a'.repeat(9000)}` }, { url: url.replace('file', 'fi\nle') }, { url: url.replace('clip', 'c\tlip') }, { path: target.replace('clip', 'c\nlip') },
    { url: `${parent}/%zz/../${encodeURIComponent('my clip #1.png').replace('c', '%63')}` }, { url: `file:../../home/${encodeURIComponent('my clip #1.png')}` }, { url: `../../home/${encodeURIComponent('my clip #1.png')}` },
    { path: `${parent}/${'x/../'.repeat(3000)}my clip #1.png` }, { url: `%2e%2e/../home/${encodeURIComponent('my clip #1.png')}` },
  );
  for (const args of spellings) assert.deepEqual(await found(args), [target], JSON.stringify(args).slice(0, 200));
  const nothing = { workspace: 'EDIT', prompt: 'A slow dolly / in', folderPath: dir, url: 'https://a.com/x.png', data: `data:image/png;base64,${'A'.repeat(20000)}`, missing: '/no/such.png', other: '//nas/share/x.png', key: file('home/.ssh/id_rsa') };
  assert.deepEqual(await filesNamedIn(nothing, access), []);
  assert.deepEqual(await found({ path: `${' '.repeat(2_200_000)}${target}` }), [target]);
  for (const start of ['fi\nle', `f${'\t'.repeat(2_200_000)}ile`]) assert.deepEqual(await found({ url: `${start}://${parent}/x.png/../${encodeURIComponent('my clip #1.png')}?${'a'.repeat(2_200_000)}` }), [target]);
  // Through a link, ".." is another folder on disk.
  file('other/deep/in/x.png'); file('other/deep/up.png');
  fs.symlinkSync(path.join(dir, 'other/deep/in'), path.join(dir, 'home/link'));
  assert.deepEqual((await filesNamedIn({ path: `${parent}/link/../up.png` }, access)).map((entry) => entry.real), [path.join(dir, 'other/deep/up.png')]);
  const itself = { path: target }; itself.again = itself;
  assert.deepEqual(await found(itself), [target]);
  fs.symlinkSync(path.join(dir, 'home/.ssh'), path.join(dir, 'home/notes'));
  for (const name of ['home/.ssh', 'home/notes']) await assert.rejects(folderToList(path.join(dir, name), access), /keys/);
  // The folder a page lists, also a relative one.
  assert.deepEqual(await folderToList('electron', access), { path: path.resolve('electron'), real: fs.realpathSync('electron'), isFolder: true });
});

test('long texts do not hold the app', async (t) => {
  const { access } = setup(t);
  const startedAt = performance.now();
  await filesNamedIn({ prompt: `a${' '.repeat(1_000_000)}b`, script: `// ${'word '.repeat(300_000)}`, first: `first ${'. '.repeat(500_000)}`, many: Array.from({ length: 20_000 }, (_, i) => `Shot ${i}`), dots: `/${'../a/'.repeat(120_000)}`, inside: `/${'b/../'.repeat(60_000)}home/x.png` }, access);
  for (const call of [() => folderToList(`/${'b/../'.repeat(60_000)}`, access), async () => resolveFileArgs({ folderPath: `/${'b/../'.repeat(60_000)}` }, access), () => filesNamedIn({ many: Array.from({ length: 300_000 }, (_, i) => `/a/${i}`) }, access)]) await assert.rejects(call(), /too (long|many)/);
  const allow = createFileConsent({ isOpened: () => true, ask: () => assert.fail('asked') });
  await allow(Array.from({ length: 20_000 }, (_, i) => at(`/clips/${i}.png`)));
  assert.ok(performance.now() - startedAt < 3000);
});

test('the user is asked once per file, or per folder when they tick it, and a no reaches the agent', async () => {
  const asked = [];
  let answer = true;
  const ask = createFileConsent({ isOpened: ({ path: file }) => file.startsWith('/project/'), ask: async (question) => { asked.push(question); return answer; } });
  const allow = (paths) => ask(paths.map(at));
  await allow(['/project/a.png']);
  assert.equal(asked.length, 0);
  await allow(['/home/a.png', '/project/a.png', '/home/a.png']);
  assert.deepEqual(asked, [{ lines: ['/home/a.png'], total: 1, folders: 1, isFolder: false }]);
  await allow(['/home/a.png']);
  assert.equal(asked.length, 1);
  answer = 'checked';
  await Promise.all([allow(['/clips/1.mp4']), allow(['/clips/2.mp4'])]);
  assert.equal(asked.length, 2, 'the second one was allowed by the first answer');
  answer = false;
  await assert.rejects(allow(['/clips/private/3.mp4']), /did not allow/);
  await assert.rejects(allow(['/home/a\u202Eb 1\u202FPM.png']), /did not allow/);
  assert.equal(asked.length, 4);
  assert.deepEqual(asked[3].lines, ['/home/a\\u{202e}b 1\\u{202f}PM.png'], 'letters that hide something are shown as codes');
});

test('many files are listed by folder, and an agent cannot insist', async () => {
  const asked = [];
  let answer = true;
  const ask = createFileConsent({ isOpened: () => false, ask: async (question) => { asked.push(question.lines); return answer; } });
  const allow = (paths) => ask(paths.map(at));
  await allow(Array.from({ length: 40 }, (_, i) => `/clips/${i}.mp4`));
  assert.deepEqual(asked, [['/clips (40 files)']]);
  await assert.rejects(allow(Array.from({ length: 40 }, (_, i) => `/f${i}/a.mp4`)), /40 folders/);
  answer = false;
  for (let i = 0; i < 5; i += 1) await assert.rejects(allow(['/x/a.png']), /did not allow/);
  await assert.rejects(allow(['/x/a.png']), /does not ask any more/);
  assert.equal(asked.length, 6);
});

test('a link is shown and remembered by where it leads', async () => {
  const asked = [];
  const ask = createFileConsent({ isOpened: () => false, ask: async (question) => { asked.push(question.lines[0]); return 'checked'; } });
  await ask([{ path: '/project/ok.png', real: '/clips/ok.png', isFolder: false }]);
  await ask([at('/clips/2.png')]);
  await ask([{ path: '/clips/cover.png', real: '/home/tax.png', isFolder: false }]);
  assert.deepEqual(asked, ['/project/ok.png (leads to /clips/ok.png)', '/clips/cover.png (leads to /home/tax.png)']);
  await ask([{ path: '/pictures', real: '/pictures', isFolder: true }]);
  await ask([at('/pictures/a.png')]);
  assert.equal(asked.length, 3, 'a folder the user let the agent see');
});

test('an agent cannot make a folder with files count as opened by starting a project in it', (t) => {
  const { dir, file, access } = setup(t);
  file('documents/tax.png'); file('film/project.json'); fs.mkdirSync(path.join(dir, 'empty')); file('mac/.DS_Store');
  for (const tool of ['project_new', 'project_save', 'project_save_as']) {
    assert.throws(() => assertProjectFolder(tool, path.join(dir, 'documents')), /not empty/);
    assert.throws(() => assertProjectFolder(tool, path.join(dir, 'film')), /already contains a project/);
    assert.throws(() => assertProjectFolder(tool, path.join(dir, 'documents/x.json')), /not a .json/);
    for (const name of ['documents /', 'documents/\u00A0/', 'documents/x.json /']) assert.throws(() => resolveFileArgs({ folderPath: path.join(dir, name) }, access), /space/);
    for (const name of ['empty', 'mac', 'new']) assertProjectFolder(tool, path.join(dir, name));
  }
  // The folder that is asked about is the one that opens, and its project.json is not followed (#85).
  assert.throws(() => assertProjectFolder('project_open', path.join(dir, 'documents')), /No project.json/);
  file('film/copy.json/project.json');
  for (const name of ['film/copy.json', 'film/copy.json/']) assert.throws(() => assertProjectFolder('project_open', path.join(dir, name)), /not a .json/);
  fs.mkdirSync(path.join(dir, 'linked')); fs.symlinkSync('/nowhere/project.json', path.join(dir, 'linked/project.json'));
  for (const name of ['film', 'linked']) assertProjectFolder('project_open', path.join(dir, name));
});

test('another computer is not contacted before the user answers', async (t) => {
  const { dir } = setup(t);
  const touched = [];
  const touch = (name) => { touched.push(name); throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
  const disk = { ...fs, realpathSync: Object.assign(touch, { native: touch }), promises: { ...fs.promises, realpath: touch } };
  const access = createFileAccess({ storePath: path.join(dir, 'known.json'), openRoots: [], platform: 'win32', fs: disk });
  touched.length = 0;
  assert.equal(access.isOpened('\\\\evil.example\\share', { isFolder: true }), false);
  assert.deepEqual(touched, []);
});

test('the files of a whole project are asked about in parts when they are in many folders', async () => {
  const asked = [];
  const ask = createFileConsent({ isOpened: () => false, ask: async (question) => { asked.push(question); return true; } });
  const entries = Array.from({ length: 32 }, (_, i) => ({ path: `/project/${i}.png`, real: `/else/${i}/a.png`, isFolder: false }));
  await assert.rejects(ask(entries, {}), /32 folders/);
  await ask(entries, { inParts: true });
  assert.deepEqual(asked.map((question) => question.lines.length), [15, 15, 2]);
  await ask(entries, {});
  assert.equal(asked.length, 3);
});

test('a folder an agent chooses to write in is found, with its full path, for every tool that takes one (#81)', async (t) => {
  const { dir, file, access } = setup(t);
  file('home/a.mp4'); file('home/.ssh/id_rsa');
  const home = path.join(dir, 'home');
  const folderOf = async (tool, args) => (await outputOf(tool, args, access)).folder?.path ?? null;
  assert.equal(await folderOf('upscale_ai_set_output_folder', { path: ` ${home}/x/.. ` }), home);
  assert.equal(await folderOf('export_settings_set', { outputDirectory: home }), home);
  assert.equal(await folderOf('vr_spherical_metadata', { inputPath: `${dir}/b.mp4`, outputPath: `${home}/c.mp4` }), home);
  assert.equal(await folderOf('vr_spherical_metadata', { inputPath: `${home}/a.mp4` }), home, 'next to the input');
  const { reads } = await outputOf('vr_spherical_metadata', { inputPath: `${dir}/b.mp4`, outputPath: `${home}/a.mp4` }, access);
  assert.deepEqual(reads, { inputPath: `${dir}/b.mp4` }, 'a file it replaces is not asked about as one to read');
  assert.deepEqual((await outputOf('export_settings_set', { outputDirectory: `${home}/x/..`, filename: 'a' }, access)).args, { outputDirectory: home, filename: 'a' }, 'the page gets the path that was asked about');
  assert.equal(await folderOf('vr_spherical_metadata', { inputPath: `${home}/a.mp4`, inspectOnly: true }), null);
  for (const args of [{}, { outputDirectory: '' }, { outputDirectory: null }]) assert.equal(await folderOf('export_settings_set', args), null, 'back to the project');
  assert.equal(await folderOf('export_queue_list', { path: home }), null);
  for (const name of ['exports', '../x', './x']) await assert.rejects(outputOf('export_settings_set', { outputDirectory: name }, access), /full path/);
  await assert.rejects(outputOf('export_settings_set', { outputDirectory: `${home} /` }, access), /space/);
  await assert.rejects(outputOf('export_settings_set', { outputDirectory: path.join(home, '.ssh') }, access), /private/);
  const inHome = await outputOf('vr_spherical_metadata', { inputPath: '~/clip.mp4' }, access);
  assert.equal(inHome.reads.inputPath, path.join(os.homedir(), 'clip.mp4'), 'the file it reads is asked about too');
  await assert.rejects(outputOf('vr_spherical_metadata', { inputPath: `${dir}/b.mp4`, outputPath: `${home}/.c.mp4` }, access), /private/);
  // Only the VR tool has a call that writes nothing; the others would take the folder without the question.
  for (const [tool, key] of [['export_settings_set', 'outputDirectory'], ['upscale_ai_set_output_folder', 'path']]) assert.equal(await folderOf(tool, { [key]: home, inspectOnly: true }), home);
  if (path.sep === '/') for (const name of ['..\\c.mp4', 'a\\..\\../c.mp4']) await assert.rejects(outputOf('vr_spherical_metadata', { inputPath: `${dir}/b.mp4`, outputPath: `${home}/${name}` }, access), /cannot have/);
  await assert.rejects(outputOf('export_settings_set', { outputDirectory: home + '/a'.repeat(3000) }, access), /too long/);
  // The same file under another name, as on a disk that ignores capital letters.
  fs.linkSync(path.join(home, 'a.mp4'), path.join(home, 'B.mp4'));
  for (const inputPath of [`${home}/a.mp4`, ` ${home}/x/../a.mp4 `]) await assert.rejects(outputOf('vr_spherical_metadata', { inputPath, outputPath: `${home}/B.mp4` }, access), /another file/);
  assert.equal((await outputOf('vr_spherical_metadata', { inputPath: ` ${home}/x/../a.mp4 `, outputPath: `${home}/c.mp4` }, access)).args.inputPath, `${home}/a.mp4`, 'the page reads the file that was compared');
  // A new folder below a link is where the link leads.
  file('project/project.json'); access.allowFolder(path.join(dir, 'project'));
  fs.symlinkSync(home, path.join(dir, 'project/out'));
  const { folder } = await outputOf('export_settings_set', { outputDirectory: path.join(dir, 'project/out/new') }, access);
  assert.equal(folder.real, path.join(home, 'new'));
  fs.symlinkSync(path.join(dir, 'gone'), path.join(dir, 'project/lost'));
  await assert.rejects(outputOf('export_settings_set', { outputDirectory: path.join(dir, 'project/lost') }, access), /cannot be found/);
  assert.equal(access.isOpened(folder.real, { isFolder: true }), false);
});

test('a folder with "\\" in its name does not open another one (#81)', { skip: path.sep !== '/' }, (t) => {
  const { dir, file, access } = setup(t);
  file('home/a.mp4');
  const odd = `${dir}/new\\..\\home`;
  for (const key of ['folderPath', 'folder']) assert.throws(() => resolveFileArgs({ [key]: odd }, access), /cannot have/);
  fs.mkdirSync(odd);
  access.allowFolder(odd); // picked by the user, or a project in it
  assert.equal(access.isOpened(path.join(dir, 'home'), { isFolder: true }), false);
  // A link in the project to a folder whose name only looks like one inside it.
  file('project/project.json'); access.allowFolder(path.join(dir, 'project'));
  fs.mkdirSync(`${dir}/project\\outside`);
  fs.symlinkSync(`${dir}/project\\outside`, path.join(dir, 'project/out'));
  assert.equal(access.isOpened(path.join(dir, 'project/out'), { isFolder: true }), false);
});

test('an agent asks before it opens or makes a project in a folder the user has not opened (#85)', async (t) => {
  const { dir, file, access } = setup(t);
  file('home/other/project.json'); file('project/project.json');
  access.allowFolder(path.join(dir, 'project'));
  for (const tool of ['project_open', 'project_new', 'project_save', 'project_save_as']) {
    const { folder, isProject } = await outputOf(tool, { folderPath: `${dir}/home/other` }, access);
    assert.deepEqual([folder.path, isProject], [path.join(dir, 'home/other'), true], tool);
    assert.equal((await outputOf(tool, {}, access)).folder, null, 'without a folder there is nothing to ask');
  }
});

test('two folders of a Mac disk that tells capital letters apart are not the same (#85)', (t) => {
  const { dir } = setup(t);
  const access = createFileAccess({ storePath: path.join(dir, 'known.json'), platform: 'darwin' });
  for (const name of ['Work', 'work']) fs.mkdirSync(path.join(dir, name));
  access.allowFolder(path.join(dir, 'Work'));
  const isOpened = (name) => access.isOpened(path.join(dir, name), { isFolder: true });
  assert.deepEqual(['Work', 'Work/new', 'work', 'work/new'].map(isOpened), [true, true, false, false]);
});
