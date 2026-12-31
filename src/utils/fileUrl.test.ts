import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { fileUrlToLocalPath } from '../services/videoIngestService.ts';
import { isSendableViewUrl } from './characterAngleViews.ts';
import { isOfferableLibraryAudioUrl, isOfferableLibraryUrl, isSendableReferenceImageUrl } from './libraryImages.ts';
import { classifyTakeFailure, libraryVideoDurability } from './shotTakes.ts';
import { localOriginalUrl } from './videoFrameStill.ts';
import { asFileUrl, fileAddress, filePathToUrl, isServedAddress, mapAddresses, mediaOfUrl, playbackAddress, projectFileUrl, projectRelativePath, sameFileUrl, serveFolder, trimFolderPath } from './fileUrl.ts';

const node = (path: string) => pathToFileURL(path, { windows: true }).href;

test('filePathToUrl builds the same URL as Node (pathToFileURL)', () => {
  for (const path of [
    'C:\\Projects\\Ep #1\\media\\shot_01.mp4',
    'C:/Projects/What?/a b/[x]^|{}`%;=,@$&+!\'()~*/é ñ.mp4',
    'D:\\Música\\100% take.mp4',
    '\\\\server\\share\\Ep #2\\take.mp4',
  ]) {
    assert.equal(filePathToUrl(path), node(path), path);
  }
});

test('a folder with # or ? round-trips through new URL', () => {
  const url = filePathToUrl('C:/Projects/Ep #1?draft/media/videos/take.mp4');
  const parsed = new URL(url);
  assert.equal(parsed.hash, '');
  assert.equal(parsed.search, '');
  assert.equal(decodeURIComponent(parsed.pathname), '/C:/Projects/Ep #1?draft/media/videos/take.mp4');
});

test('POSIX paths', () => {
  assert.equal(filePathToUrl('/Users/me/Ep #1/take.mp4'), 'file:///Users/me/Ep%20%231/take.mp4');
});

test('trimFolderPath drops trailing slashes but keeps a drive root', () => {
  assert.equal(trimFolderPath('C:/proj/'), 'C:/proj');
  assert.equal(trimFolderPath('C:\\proj\\\\'), 'C:\\proj');
  assert.equal(trimFolderPath('C:/'), 'C:/');
  assert.equal(trimFolderPath('/'), '/');
});

test('a project at the root of a drive or of the disk recognises its own files (review 2, #7)', async () => {
  const { projectFileUrl } = await import('./fileUrl.ts');
  for (const root of ['C:/', 'C:\\', 'C:', '/']) {
    const folderUrl = projectFileUrl(root, '');
    const take = projectFileUrl(root, 'media/videos/a.mp4');
    assert.ok(!/^file:\/\/[^/]/.test(take), `${root}: a local file, not a network host (${take})`);
    assert.equal(projectRelativePath(take, folderUrl), 'media/videos/a.mp4', root);
  }
  assert.equal(projectFileUrl('C:/proj/', 'a b.mp4'), 'file:///C:/proj/a%20b.mp4');
  assert.equal(projectFileUrl('/home/me/proj', ''), 'file:///home/me/proj');
});

test('sameFileUrl gives one address to a file, however another program wrote it', () => {
  for (const [written, ours] of [
    ['file:///x/a%26b%20c.mp4', 'file:///x/a&b%20c.mp4'], ['file:///x/ñ (1).mp4', 'file:///x/%C3%B1%20(1).mp4'], ['file://localhost/x/a.mp4', 'file:///x/a.mp4'],
    ['file:///D:/x/%23 1.mp4', 'file:///D:/x/%23%201.mp4'], ['file://NAS/films/a.mp4', 'file://nas/films/a.mp4'],
    ['file:///x/100%.mp4', 'file:///x/100%.mp4'], ['file:///x/a#1.mp4', 'file:///x/a#1.mp4'], ['https://x.example/a%26b', 'https://x.example/a%26b'],
  ]) assert.equal(sameFileUrl(written), ours);
});

test('an address says its name and what it holds', () => {
  for (const [url, name, kind] of [
    ['file:///x/d%C3%ADa%20%231.MOV', 'día #1.MOV', 'video'], ['https://x.example/a/still.webp?size=2#top', 'still.webp', 'image'], ['file:///x/100%.wav', '100%.wav', 'audio'],
    ['file:///x/notes.txt', 'notes.txt', null], ['https://x.example/', 'Imported file', null], ['data:audio/mpeg;base64,AA', 'Imported file', 'audio'], ['data:text/html,x', 'Imported file', null],
  ] as const) assert.deepEqual(mediaOfUrl(url), { name, kind }, url);
});

const ROOT = 'http://127.0.0.1:4310/api/v1/projects';

test('a served file is the file of the disk, and comes back as it was (#111)', () => {
  for (const [index, folder] of ['/films/My film ñ #1', 'C:\\Films\\p', '\\\\server\\share\\p', '/films/My film ñ #1/inner', 'D:/'].entries()) {
    const folderUrl = projectFileUrl(folder, '');
    serveFolder(folderUrl, ROOT, `id${index}`);
    for (const path of ['media/a.mp4', 'media/videos/ñ #1? 100%/a+b & (c).mp4']) {
      const file = projectFileUrl(folder, path);
      const played = playbackAddress(file);
      assert.ok(played.startsWith(`${ROOT}/id${index}/files/media/`), played);
      assert.equal(fileAddress(played), file);
      assert.equal(projectRelativePath(played, folderUrl), path);
      assert.equal(asFileUrl(played), file);
      assert.equal(fileAddress(playbackAddress(`${file}#t=1`)), `${file}#t=1`);
    }
  }
  // The server was started again: the page still knows what the old address was.
  const file = projectFileUrl('C:\\Films\\p', 'media/a.mp4');
  const before = playbackAddress(file);
  serveFolder(projectFileUrl('C:\\Films\\p', ''), ROOT, 'later');
  assert.ok(playbackAddress(file).includes('/later/files/'));
  assert.equal(fileAddress(before), file);
  serveFolder(projectFileUrl('c:\\films\\P', ''), ROOT, 'again');
  assert.ok(playbackAddress(file).includes('/later/files/'));
  for (const other of ['file:///c:/FILMS/p/media/a.mp4', 'file:///C:/Films/p/media/a%2Emp4']) assert.equal(playbackAddress(other), other, 'another spelling would come back changed');
  assert.equal(classifyTakeFailure(`${ROOT}/of-an-earlier-start/files/a.mp4`, new Error('x')), 'permanent');
});

test('no other address is taken for a file of a project (#111)', () => {
  serveFolder(projectFileUrl('/films/p', ''), ROOT, 'one');
  for (const url of [`${ROOT}/two/files/a.mp4`, `${ROOT}/one/files/../a.mp4`, `${ROOT}/one/files/media/%2e%2e/%2e%2e/a.mp4`, `${ROOT}/one/files/media%2F..%2F..%2Fa.mp4`, `${ROOT}/one/files/media//a.mp4`, `${ROOT}/one/files/`,
    `${ROOT}/one/files/a%5Cb.mp4`, `${ROOT}/one/files/%zz.mp4`, `${ROOT}/one/file/a.mp4`, 'http://127.0.0.1:9999/api/v1/projects/one/files/a.mp4', 'http://127.0.0.1.example.com:4310/api/v1/projects/one/files/a.mp4', 'https://example.com/a.mp4', 'blob:x', 'data:image/png;base64,AA', 'hello']) {
    assert.equal(fileAddress(url), url, url);
    assert.equal(projectRelativePath(url, projectFileUrl('/films/p', '')), null, url);
  }
  for (const url of ['file:///films/other/a.mp4', 'file:///films/p2/a.mp4', 'file:///films/p/../a.mp4', 'https://example.com/a.mp4', 'media/a.mp4']) assert.equal(playbackAddress(url), url);
  assert.ok(isServedAddress(`${ROOT}/of-an-earlier-start/files/a.mp4`));
  assert.ok(!isServedAddress('https://example.com/api/v1/projects/one/files/a.mp4'));
  for (const url of ['/api/v1/projects/one/files/project.json', 'api/v1/x', ' ./a/../api/v1/x', `${'\n'.repeat(30_000)}/api/v1/x`, '\\api\\v1\\x', ...['\u00a0', '\ufeff', '\u3000', '\u2028'].map((space) => `${space}/api/v1/x`)]) assert.ok(isServedAddress(url), url);
  for (const text of ['/films/api/v1.mp4', 'A line about api/v1/x', 'C:\\api\\v1\\x', '']) assert.ok(!isServedAddress(text), text);
  assert.throws(() => serveFolder('file:///films/p', 'https://example.com/api/v1/projects', 'one'), /only played from this computer/);
  for (const id of ['..', '.', '', 'a/b', 'a?b']) assert.throws(() => serveFolder('file:///films/p', ROOT, id), undefined, id);
  // However it is written, it is the server of the app; a ComfyUI on this computer is not.
  for (const url of [' http://127.0.0.1:4310/api/v1/projects/one/files/a.mp4', 'HTTP://LOCALHOST:4310/api/v1/x', 'http://0x7f000001:4310/api/v1/x', 'http://127.1/api/v1/x', 'http://[::ffff:127.0.0.1]:4310/api/v1/x', 'http://127.0.0.1:4310/x/../api/v1/./projects/one/files/a.mp4', 'http://127.0.0.1:4310/api/v1/pro\tjects/one']) assert.ok(isServedAddress(url), url);
  for (const url of ['http://127.0.0.1:8188/view?filename=a.png', 'file:///api/v1/x', 'media/a.png', 'https://example.com/api/v1/x']) assert.ok(!isServedAddress(url), url);
});

test('served files follow the rules of files of the disk (#111)', () => {
  serveFolder(projectFileUrl('/films/p', ''), ROOT, 'rules');
  const [own, image, sound] = ['media/a.mp4', 'media/a.png', 'media/a.mp3'].map((path) => `${ROOT}/rules/files/${path}`);
  const unknown = `${ROOT}/other/files/media/a.png`;
  assert.ok(isOfferableLibraryUrl(image, 'recent', '/films/p'));
  assert.ok(!isOfferableLibraryUrl(image, 'recent', '/films/q'), 'of another project');
  assert.ok(isOfferableLibraryAudioUrl(sound, 'recent', '/films/p'));
  assert.ok(isSendableReferenceImageUrl(image, '/films/p'));
  assert.ok(isSendableViewUrl(image));
  for (const rule of [(url: string) => isOfferableLibraryUrl(url, 'current', '/films/p'), (url: string) => isSendableReferenceImageUrl(url, '/films/p'), isSendableViewUrl]) assert.equal(rule(unknown), false);
  assert.equal(libraryVideoDurability(own, true), 'keep');
  assert.equal(libraryVideoDurability(unknown, true), 'copy');
  assert.equal(localOriginalUrl('blob:x', own), own);
  assert.equal(localOriginalUrl(own, 'file:///films/p/media/a.mp4'), undefined, 'the same file');
  assert.equal(fileUrlToLocalPath(own), '/films/p/media/a.mp4');
  assert.equal(fileUrlToLocalPath('file://nas/share/film/a%20b.mov'), '//nas/share/film/a b.mov');
});

test('mapAddresses changes texts and names of fields, and copies only what changes', () => {
  const bytes = new Uint8Array([1]);
  const data = { same: { list: ['a', 1, null] }, records: { old: { url: 'old' } }, bytes, 'other old': 'an old text' };
  const change = (text: string) => (text === 'old' ? 'new' : text);
  const next = mapAddresses(data, change) as any;
  assert.deepEqual(next, { same: { list: ['a', 1, null] }, records: { new: { url: 'new' } }, bytes, 'other old': 'an old text' });
  assert.equal(next.same, data.same);
  assert.equal(next.bytes, bytes);
  assert.equal(mapAddresses(data, (text) => text), data);
  // Two addresses of one file: no record is lost.
  assert.deepEqual(mapAddresses({ a1: 1, a2: 2, b: 3 }, (text) => text.replace(/^a\d/, 'a')), { a: 1, a2: 2, b: 3 });
  assert.deepEqual(mapAddresses({ a1: 1, a: 2 }, (text) => text.replace(/^a\d/, 'a')), { a1: 1, a: 2 });
  let deep: unknown = 'old';
  for (let level = 0; level < 100_000; level++) deep = [deep];
  assert.equal(mapAddresses(deep, change), deep, 'what no project has does not stop it');
  assert.equal(Object.getPrototypeOf(mapAddresses(Object.assign(Object.create(null), { a: 'old' }), change)), null);
});
