import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localAssetFileUrl, localAssetThumbUrl, type LocalLibrary } from './localAssetLibrary.ts';
import { fileUrlToPath } from '../utils/fileUrl.ts';
import type { LocalAsset } from '../utils/localAssetSearch.ts';

const library = (root: string): LocalLibrary => ({ root, assets: [], token: null, loadedAt: 0 });
const asset = { id: 'a1', path: 'clips/Ep #1/50% a?.mp4' } as LocalAsset;

test('the address of a file of the local library opens that same file, also on Windows', () => {
  for (const [root, folder] of [['/media/lib', '/media/lib'], ['C:/lib', 'C:/lib'], ['C:\\My lib\\', 'C:/My lib'], ['\\\\nas\\share', '//nas/share']]) {
    assert.equal(fileUrlToPath(localAssetFileUrl(library(root), asset)), `${folder}/clips/Ep #1/50% a?.mp4`);
    assert.equal(fileUrlToPath(localAssetThumbUrl(library(root), asset)), `${folder}/_Index/thumbs/a1.jpg`);
  }
});
