import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { filePathToUrl, mediaOfUrl, sameFileUrl, trimFolderPath } from './fileUrl.ts';

const node = (path: string) => pathToFileURL(path, { windows: true }).href;

test('filePathToUrl builds the same URL as Electron main (pathToFileURL)', () => {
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
  const { projectRelativePath } = await import('./shotTakes.ts');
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
