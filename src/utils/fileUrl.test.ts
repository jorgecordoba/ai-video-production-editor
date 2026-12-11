import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { filePathToUrl, trimFolderPath } from './fileUrl.ts';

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
