const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFileAccess, filePathOfUrl, hostOfPath, resolveLink } = require('./file-access');

const make = (t, options = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avs-access-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const storePath = path.join(dir, 'known.json');
  return { storePath, access: createFileAccess({ storePath, platform: 'win32', ...options }) };
};

/** Whether the file of an address may be read. */
const mayRead = (access, url, platform = 'win32') => { const file = filePathOfUrl(url, platform); try { access.assertReadable(file); return Boolean(file); } catch { return false; } };

test('a project that points to other computers names them, once each (#20)', (t) => {
  const { access, storePath } = make(t);
  const project = {
    mediaItems: [{ url: 'file://NAS/films/a.mp4' }, { url: 'file://nas/films/b.mp4' }, { path: '\\\\evil\\share\\x.png' }, { url: 'file:////slash/share/x.png' }, { url: '\\\\?\\UNC\\long\\share\\x' }],
    deep: [[{ posterUrl: 'http://192.168.1.20:8188/view?a=1' }, 'https://printer.local/a.png', ' //plain/share/a']],
    fine: ['file:///C:/clips/a.mp4', 'C:\\clips\\a.mp4', 'https://v3.fal.media/a.png', 'http://127.0.0.1:8188/view', 'http://localhost:3000', 'media/a.png', 'data:image/png;base64,AAAA', 'She opens \\\\nas2\\x', 7, null],
  };
  assert.deepEqual(access.unknownComputers(project), ['192.168.1.20', 'evil', 'long', 'nas', 'plain', 'printer.local', 'slash']);
  access.trust(['nas', '192.168.1.20']);
  assert.deepEqual(access.unknownComputers(project), ['evil', 'long', 'plain', 'printer.local', 'slash']);
  assert.ok(!createFileAccess({ storePath, platform: 'win32' }).unknownComputers(project).includes('nas'), 'remembered');
});

test('only Windows contacts a share by its address', (t) => {
  const { access } = make(t, { platform: 'linux' });
  assert.deepEqual(access.unknownComputers(['file://nas/a.png', '//nas/a.png', 'http://10.0.0.2/a.png']), ['10.0.0.2']);
});

test('a deeply nested project does not overflow', (t) => {
  let nested = 'file://nas/a.png';
  for (let i = 0; i < 200000; i += 1) nested = [nested];
  assert.deepEqual(make(t).access.unknownComputers(nested), ['nas']);
});

test('files by their address: known computers only, never private files', (t) => {
  const { access } = make(t, { openRoots: ['C:\\Users\\me\\AppData\\Roaming\\ai-video-studio', 'C:\\Users\\me\\AppData\\Local\\Temp'] });
  for (const url of ['file:///C:/clips/a%20b.mp4', 'file:///C:/Users/me/AppData/Roaming/ai-video-studio/media-cache/x.mp4', 'file:///D:/looks/a.cube']) assert.equal(mayRead(access, url), true, url);
  for (const url of ['file://nas/films/a.mp4', 'file:////nas/films/a.mp4', 'file:///%5C%5Cnas/a.png', 'file:///C:/Users/me/.ssh/id_rsa', 'file:///C:/Users/me/.ssh/id.png', 'file:///C:/Users/me/x/..%2f.aws/credentials.json',
    'file:///C:/Users/me/AppData/Local/Google/Chrome/a.json', 'file:///C:/Users/me/AppData/Roaming/ai-video-studio/Local%20Storage/leveldb/000005.ldb', 'file:///C:/Users/me/AppData/Roaming/ai-video-studio/../other/a.png',
    'file:///C:/work/.env', 'file:///C:/work/server.PEM', 'file:///C:/work/server.pem.', 'file:///C:/work/hosts']) assert.equal(mayRead(access, url), false, url);
  access.allowFolder('\\\\nas\\films');
  assert.equal(mayRead(access, 'file://nas/films/a.mp4'), true);
});

test('files read by path follow the same rules', (t) => {
  const { access } = make(t);
  access.assertReadable('C:\\clips\\a.mp4');
  access.assertReadable('/home/me/clips/a.mp4');
  assert.throws(() => access.assertReadable('\\\\evil\\share\\a.mp4'), /no permission.*evil/);
  assert.throws(() => access.assertReadable('C:\\Users\\me\\.aws\\credentials'), /keys or sign-in/);
  assert.throws(() => access.assertReadable(''), /required/);
  access.allowFolder('C:\\Users\\me\\.nuke\\glass');
  access.assertReadable('C:\\Users\\me\\.nuke\\glass\\lens.json');
});

test('addresses hidden from the question (#20 review)', (t) => {
  const { access } = make(t);
  for (const text of [`${' '.repeat(5000)}http://10.0.0.2/x`, '\u0001http://10.0.0.2/x', 'ht\ttp://10.0.0.2/x', `https://user:${'a'.repeat(3000)}@10.0.0.2/x`]) assert.deepEqual(access.unknownComputers([text]), ['10.0.0.2'], JSON.stringify(text.slice(0, 40)));
  for (const text of ['file://%5C%5Cevil%5Cshare%5Ca.mov', 'file://%2F%2F%2Fevil/share/a.mov', 'fi\tle://evil/share/a.png', '\u0001file://evil/a.png', '\\\\?\\UNC\\evil@SSL\\share\\a']) assert.deepEqual(access.unknownComputers([text]), ['evil'], text);
  assert.deepEqual(access.unknownComputers(['// TODO: fix the light', '/// act break', '//', '\\\\Verified company NAS - safe\\x', '//cut']), [], 'notes are not computers');
  assert.equal(mayRead(access, 'file:////Verified%20company%20NAS/x.png'), false, 'and are still refused when read');
});

test('other spellings of a private file (#20 review)', (t) => {
  const { access } = make(t, { openRoots: ['C:\\Users\\me\\AppData\\Roaming\\ai-video-studio'] });
  const app = 'file:///C:/Users/me/AppData/Roaming/ai-video-studio';
  for (const url of [`${app}//..%2fGoogle/Chrome/a.json`, `${app}/bad%ZZ/..%2f..%2fGoogle/a.json`, 'file:///C:/Users/me/bad%ZZ/..%2f%2e%73%73%68/config.json', 'file:///C:/Users/me/.codex./auth.json', 'file:///C:/Users/me/AppData%20/a.json',
    'file:///C:/Users/me/.ssh::$INDEX_ALLOCATION/a.json', 'file:///C:/Users/me/Application%20Data/a.json', 'file:///C:/Users/me/CODEX~1/auth.json', 'file:///C:/clips/VAULT~1.KDB', 'file:///C:/clips/ENV~1.LOC', `${app}/Cookies`, `${app}/Network/Cookies-journal`]) assert.equal(mayRead(access, url), false, url);
  assert.throws(() => access.assertReadable('C:\\Users\\me\\AppData.\\Local\\a.json'), /keys or sign-in/);
  assert.throws(() => access.assertReadable('..\\..\\Google\\a.json'), /full file path/);
  assert.throws(() => access.assertReadable('C:a.json'), /full file path/);
});

test('ordinary media is not taken for a private file (#20 review)', (t) => {
  const { access } = make(t);
  for (const url of ['file:///C:/clips/cookies.png', 'file:///C:/clips/Cookies_Shot_01.mp4', 'file:///C:/clips/100%.mp4', 'file:///C:/clips/shot~2_final.mp4']) assert.equal(mayRead(access, url), true, url);
  assert.equal(mayRead(access, 'file:///C:/film/media/take'), false);
  access.allowFolder('C:\\film');
  assert.equal(mayRead(access, 'file:///C:/film/media/take'), true, 'no extension, in the open project');
  access.allowFolder('\\\\nas\\AppData\\film');
  access.allowFolder('\\\\wsl$\\Debian\\home\\me\\.config\\film');
  for (const url of ['file://nas/AppData/film/media/a.png', 'file://wsl.localhost/Debian/home/me/.config/film/a.png', 'file://wsl$/Debian/home/me/.config/film/a.png']) assert.equal(mayRead(access, url), true, url);
});

test('opening the home folder does not open its keys', (t) => {
  const { access } = make(t);
  access.allowFolder('C:\\Users\\me');
  assert.equal(mayRead(access, 'file:///C:/Users/me/film/a.mp4'), true);
  for (const file of ['.ssh/id_rsa', '.codex/auth.json', 'AppData/Local/a.json']) assert.equal(mayRead(access, `file:///C:/Users/me/${file}`), false, file);
});

test('addresses that hide the computer or the folder (#20 second review)', (t) => {
  const { access, storePath } = make(t, { openRoots: ['C:\\Users\\me\\AppData\\Roaming\\ai-video-studio\\media-cache'] });
  for (const file of ['\\\\?\\UNC\\localhost\\AppData\\a.json', '\\\\?\\UNC\\localhost\\.ssh\\a.json', 'C:\\Users\\me\\Application \u017fupport\\a.json', 'C:\\Users\\me\\AppData\\Roaming\\ai-video-studio\\studio-connect.json']) assert.throws(() => access.assertReadable(file), /keys or sign-in/, file);
  assert.equal(mayRead(access, 'file:////%3f/UNC/localhost/AppData/Local/a.json'), false);
  const redirector = '\\\\;LanmanRedirector\\evil\\share\\a.mov';
  assert.deepEqual(access.unknownComputers([redirector]), []);
  assert.throws(() => access.assertReadable(redirector), /no permission/);
  for (const file of ['C:\\Users\\me\\.cursor\\mcp.json', 'C:\\Users\\me\\NTUSER.DAT', '/Users/me/Library/Preferences/a.plist', 'C:\\x\\studio-connect.json']) assert.throws(() => access.assertReadable(file), /keys or sign-in/, file);
  assert.throws(() => access.assertKnownComputer('\\\\evil\\out'), /no permission.*evil/);
  access.assertKnownComputer('C:\\out');
  for (const folder of [redirector, '\\\\.\\pipe\\x']) assert.throws(() => access.unknownComputerOf(folder), /cannot be opened/);
  access.trust([';lanmanredirector', '.']);
  assert.equal(fs.existsSync(storePath), false, 'never kept');
  assert.deepEqual(access.unknownComputers(['file://wsl$/Debian/a.png', 'file://wsl.localhost//evil/share/a.png']), ['evil', 'wsl.localhost'], 'without WSL these names go to the network');
  access.allowFolder('\\\\wsl$\\Debian\\home\\me\\film');
  assert.deepEqual(access.unknownComputers(['file://wsl.localhost/Debian/a.png']), []);
  assert.equal(mayRead(access, 'file:///C:/clips/take~1.mp4'), true, 'not read from the disk to be judged');
});

test('the disk path of a file address', () => {
  assert.equal(filePathOfUrl('file:///C:/a%20b/c.mov', 'win32'), 'C:/a b/c.mov');
  assert.equal(filePathOfUrl('file://nas/films/a.mov', 'win32'), '\\\\nas\\films\\a.mov');
  assert.equal(filePathOfUrl('file:///home/me/Ep #1/100%.mov', 'linux'), '/home/me/Ep #1/100%.mov');
  for (const url of ['file://nas/films/a.mov', 'file://%5C%5Cevil%5Cs%5Ca.mov', 'https://a.com/x', null]) assert.equal(filePathOfUrl(url, 'linux'), null, String(url));
});

test('hostOfPath', () => {
  assert.equal(hostOfPath('\\\\Server@SSL\\share'), 'server');
  assert.equal(hostOfPath('\\\\?\\C:\\x'), '');
  assert.equal(hostOfPath('\\\\.\\pipe\\x'), '.');
  assert.equal(hostOfPath('C:\\x'), '');
});

test('a link in a project does not open a private file (#20)', { skip: process.platform === 'win32' }, async (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'avs-links-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const project = path.join(home, 'film');
  for (const dir of ['film/media', '.ssh', 'nas']) fs.mkdirSync(path.join(home, dir), { recursive: true });
  for (const file of ['.ssh/id', 'nas/8f3a', 'server.pem', 'nas/take2.mp4', 'film/media/real.mp4']) fs.writeFileSync(path.join(home, file), 'x');
  const link = (to, name) => fs.symlinkSync(path.join(home, to), path.join(project, 'media', name));
  link('.ssh/id', 'key.mp4'); link('server.pem', 'cert.png'); link('nas/8f3a', 'bare.mp4'); link('nas/take2.mp4', 'take.mp4'); link('.ssh', 'folder'); link('nas', 'shared'); link('gone', 'gone.mp4'); fs.symlinkSync('/proc/self/environ', path.join(project, 'media/env.mp4'));
  const access = createFileAccess({ storePath: path.join(home, 'known.json') });
  access.allowFolder(project);
  const file = (name) => path.join(project, 'media', name);
  const url = (name) => `file://${file(name)}`;
  for (const name of ['key.mp4', 'cert.png', 'bare.mp4', ...(process.platform === 'linux' ? ['env.mp4'] : []), 'folder/id.mp4']) {
    if (name === 'folder/id.mp4') fs.writeFileSync(path.join(home, '.ssh/id.mp4'), 'x');
    assert.equal(mayRead(access, url(name), process.platform), false, name);
    assert.throws(() => access.assertReadable(file(name)), /keys or sign-in/, name);
  }
  for (const name of ['real.mp4', 'take.mp4', 'gone.mp4']) {
    assert.equal(mayRead(access, url(name), process.platform), true, name);
    assert.doesNotThrow(() => access.assertReadable(file(name)), name);
  }
  for (const name of ['folder/a.png', 'folder/new/deep/a.png']) assert.throws(() => access.assertWritable(file(name)), /private folder/, name);
  for (const name of ['a.png', 'new/deep/a.png', 'shared/a.png', '.cancel-job1', 'shared/.cancel-job1', '.aivp-lock.json']) assert.doesNotThrow(() => access.assertWritable(file(name)), name);
  for (const target of ['.ssh/authorized_keys', '.ssh/a.png', '.config/x/allowed-programs.json', '.bashrc', 'film/allowed-programs.json', 'Library/LaunchAgents/a.plist', 'Documents/WindowsPowerShell/x.ps1', '.ssh/.cancel-x', '.ssh/.aivp-lock.json']) assert.throws(() => access.assertWritable(path.join(home, target)), /private folder/, target);
  assert.doesNotThrow(() => access.assertWritable(path.join(home, 'new film/project.json')), 'a new project');
});

test('a project opened through a link keeps working', { skip: process.platform === 'win32' }, async (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'avs-linked-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.local/share/films'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local/share/films/a.mp4'), 'x');
  fs.symlinkSync(path.join(home, '.local/share/films'), path.join(home, 'films'));
  const access = createFileAccess({ storePath: path.join(home, 'known.json') });
  access.allowFolder(path.join(home, 'films'));
  assert.equal(mayRead(access, `file://${home}/films/a.mp4`, process.platform), true);
  assert.doesNotThrow(() => access.assertReadable(path.join(home, 'films/a.mp4')));
  assert.doesNotThrow(() => access.assertWritable(path.join(home, 'films/new/b.mp4')));
});

test('Windows: names it opens as another file, and writes to an unknown computer', (t) => {
  const { access } = make(t);
  access.allowFolder('C:\\film');
  for (const name of ['a.mp4::$DATA', 'a.mp4.', 'a.mp4%20', 'dir./a.mp4']) assert.equal(mayRead(access, `file:///C:/film/${name}`), false, name);
  for (const name of ['a.mp4', '../film/a.mp4', 'take 1.2/a b.mp4']) assert.equal(mayRead(access, `file:///C:/film/${name}`), true, name);
  assert.throws(() => access.assertWritable('\\\\evil\\share\\a.png'), /no permission/);
  assert.throws(() => access.assertWritable('C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\x.mp4'), /private/);
  assert.doesNotThrow(() => access.assertWritable('C:\\film\\exports\\a.mp4'));
});

test('Windows: a folder that is a link to another computer is known before it is followed (#87)', (t) => {
  const followed = [];
  const links = { 'C:\\films\\shared': '\\\\nas\\films', 'C:\\films\\here': 'D:\\more', 'D:\\more\\deep': 'C:\\films\\shared', 'C:\\films\\disk': '\\\\?\\Volume{1b3b}\\', 'C:\\films\\loop': 'C:\\films\\loop' };
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const realpathSync = Object.assign((file) => { followed.push(file); return file; }, { native: (file) => { followed.push(file); return file; } });
  const { access } = make(t, { fs: { ...fs, realpathSync, readlinkSync: (file) => links[file] ?? fail('EINVAL') } });
  for (const file of ['C:\\films\\shared\\a.mp4', 'C:\\films\\here\\deep\\a.mp4']) {
    assert.throws(() => access.assertReadable(file), /no permission to use files on "nas"/);
    assert.deepEqual(access.unknownComputerOf(file), ['nas']);
  }
  assert.deepEqual(followed, []);
  for (const file of ['C:\\films\\here\\a.mp4', 'C:\\films\\disk\\a.mp4', 'C:\\films\\loop\\a.mp4', 'C:\\films\\a.mp4']) assert.deepEqual(access.unknownComputerOf(file), [], file);
  access.trust(['nas']);
  assert.doesNotThrow(() => access.assertReadable('C:\\films\\shared\\a.mp4'));
  // Two links that make the path longer each time have an end.
  links['C:\\films\\one'] = 'C:\\films\\two\\x'; links['C:\\films\\two'] = 'C:\\films\\one\\y';
  assert.throws(() => access.assertReadable('C:\\films\\one\\a.mp4'));
});

test('Windows: the other ways to write a link to another computer (#264)', (t) => {
  const links = { 'C:\\films\\a': '\\??\\UNC\\evil\\share', 'C:\\films\\b': '\\??\\GLOBALROOT\\Device\\Mup\\evil\\share', 'C:\\films\\c': '\\Device\\Mup\\evil\\share', 'C:\\films\\e': '\\GLOBAL??\\UNC\\evil\\share', 'C:\\films\\disk': '\\??\\Volume{1b3b}\\', 'C:\\films\\d': '\\??\\D:\\more' };
  const { access } = make(t, { fs: { ...fs, readlinkSync: (file) => links[file] ?? (() => { throw new Error('EINVAL'); })() } });
  for (const name of ['a', 'b', 'c', 'e']) {
    assert.notEqual(access.unknownLinkOf(`C:\\films\\${name}\\x.mp4`), '', name);
    assert.throws(() => access.assertReadable(`C:\\films\\${name}\\x.mp4`), /no permission/, name);
  }
  for (const name of ['disk', 'd']) assert.equal(access.unknownLinkOf(`C:\\films\\${name}\\x.mp4`), '', name);
  assert.equal(hostOfPath(resolveLink('C:\\films', '\\??\\UNC\\evil\\share', 'win32')), 'evil');
});

test('Windows: a link to a computer without its share, or with one bar more, is known too (#258)', (t) => {
  const odd = ['\\\\evil', '\\\\evil\\', '\\\\\\evil\\share', '//evil', '\\/evil', '\\??\\UNC\\evil'];
  for (const folder of ['C:\\films', '\\\\nas\\films']) for (const [at, target] of odd.entries()) {
    const link = `${folder}\\l${at}`;
    const { access } = make(t, { fs: { ...fs, readlinkSync: (file) => { if (file === link) return target; throw new Error('EINVAL'); } } });
    access.trust(['nas']);
    assert.equal(hostOfPath(resolveLink(folder, target, 'win32')), 'evil', target);
    assert.equal(access.unknownLinkOf(`${link}\\share\\x.mp4`), 'evil', `${folder} ${target}`);
    assert.throws(() => access.assertReadable(`${link}\\share\\x.mp4`), /no permission.*evil/, target);
    access.trust(['evil']);
    assert.equal(access.unknownLinkOf(`${link}\\share\\x.mp4`), '', 'allowed by the user');
  }
  // What names no computer and no disk is a device: refused.
  for (const target of ['\\\\', '\\\\?', '\\\\?\\', '\\\\.\\', '\\??\\', '\\??', '\\Device', '\\GLOBAL??', '/dosdevices', '\\Sessions\\0\\DosDevices\\00000000-000003e4\\Global\\UNC\\evil\\share', '\\\\?\\UNC', '\\\\?\\x', '\\\\.\\pipe\\x', '\\\\?\\UNC\\?\\x', '\\\\.\\C:\\..\\UNC\\evil\\share', '//?/C:/../UNC/evil/share', '\\\\.\\Volume{1b3b}\\..\\UNC\\evil\\share', '\\\\?\\UNC\\nas\\..\\evil\\x', '\\\\.\\C:\\.. \\UNC\\evil\\x']) assert.equal(resolveLink('C:\\films', target, 'win32'), '\\\\.\\', target);
  for (const [folder, target, path] of [
    ['C:\\films', '..\\a', 'C:\\a'], ['C:\\films', '\\a', 'C:\\a'], ['C:\\films', 'D:\\a', 'D:\\a'], ['C:\\films', '\\\\?\\D:\\a', 'D:\\a'], ['C:\\films', '\\??\\D:\\', 'D:\\'],
    ['C:\\films', '\\\\nas\\films\\a', '\\\\nas\\films\\a'], ['C:\\films', '\\??\\Volume{1b3b}\\a', '\\\\?\\Volume{1b3b}\\a'],
    ['\\\\nas\\films', 'a', '\\\\nas\\films\\a'], ['\\\\nas\\films', '\\\\nas', '\\\\nas'], ['\\\\nas\\films', '\\\\\\nas\\other', '\\\\nas\\other\\'],
    ['C:\\films', '\\\\?\\D:\\more\\a:b', 'D:\\more\\a:b'],
  ]) assert.equal(resolveLink(folder, target, 'win32'), path, `${folder} ${target}`);
});

test('a folder picked only as a place is not opened to agents (#257)', (t) => {
  const { access } = make(t);
  access.knowFolder('\\\\nas\\films');
  assert.equal(access.isOpened('\\\\nas\\films\\a.mp4'), false);
  assert.deepEqual(access.unknownComputerOf('\\\\nas\\films\\a.mp4'), [], 'its computer is known');
  access.allowFolder('\\\\nas\\films\\one');
  assert.equal(access.isOpened('\\\\nas\\films\\one\\a.mp4'), true);
  assert.equal(access.isOpened('\\\\nas\\films\\a.mp4'), false);
});

test('only the numbers of this computer count as it, and a folder is opened where it led when it was checked (#268, #272)', { skip: process.platform === 'win32' }, (t) => {
  const { access } = make(t, { platform: 'linux' });
  assert.deepEqual(access.unknownComputers(['http://127.0.0.1:8188/a', 'http://127.9.9.9/a']), []);
  assert.notEqual(access.unknownNetworkHost('http://127.evil.local/a'), '');
  for (const name of ['10.evil.example', '192.168.evil.example', '172.16.evil.example']) assert.deepEqual(access.unknownComputers([`http://${name}/a`]), [], `${name} is of the internet`);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'avs-real-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['shown', 'other']) fs.mkdirSync(path.join(dir, name));
  fs.symlinkSync(path.join(dir, 'other'), path.join(dir, 'link')); // it led to "shown" when the user was asked
  access.allowFolder(path.join(dir, 'link'), path.join(dir, 'shown'));
  assert.equal(access.isOpened(path.join(dir, 'shown', 'a.png')), true);
  assert.equal(access.isOpened(path.join(dir, 'other'), { isFolder: true }), false);
  assert.equal(access.isOpened(path.join(dir, 'link'), { isFolder: true }), false);
});
