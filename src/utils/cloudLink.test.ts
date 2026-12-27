import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeCloudLink, describeCloudLink, isKnownCloudLink, ownCloudLink, rememberCloudLink, withCloudResult } from './cloudLink.ts';

const memory = (initial?: string) => {
  let value = initial ?? null;
  return { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
};

test('a cloud link is known only on the computer that accepted it, and only that exact link', () => {
  const storage = memory();
  const mine = { provider: 'google-drive' as const, remoteFolderId: 'F1', remoteFileId: 'A1' };
  assert.equal(isKnownCloudLink(mine, 'Film', '/p', storage), false);
  rememberCloudLink(mine, 'Film', '/p', storage);
  assert.equal(isKnownCloudLink(mine, 'Film', '/p', storage), true);
  assert.equal(isKnownCloudLink({ ...mine, remoteRev: '3', lastSyncAt: 'x' }, 'Renamed', '/p/', storage), true, 'the link, not the state');
  assert.equal(isKnownCloudLink({ ...mine, remoteFileId: 'B2' }, 'Film', '/p', storage), false);
  assert.equal(isKnownCloudLink({ provider: 'dropbox', remotePath: '/shared/x/project.json' }, 'Film', '/p', storage), false);
});

test('a link without a remote file goes by the project name, and no provider needs no question', () => {
  const storage = memory('not json');
  rememberCloudLink({ provider: 'dropbox' }, 'Film', '/p', storage);
  assert.equal(isKnownCloudLink({ provider: 'dropbox' }, 'Film', '/p', storage), true);
  assert.equal(isKnownCloudLink({ provider: 'dropbox' }, 'Other film', '/p', storage), false);
  assert.equal(isKnownCloudLink({}, 'Film', '/p', storage), true);
});

test('the destination is shown, also when the project file holds something odd', () => {
  assert.deepEqual(describeCloudLink({ provider: 'dropbox', remotePath: '/team/a/project.json' }, 'Film'), ['Dropbox: /team/a/project.json']);
  assert.equal(describeCloudLink({ provider: 'google-drive', remoteFolderId: 'F1', remoteFileId: 'A1' }, 'Film').length, 2);
  assert.doesNotMatch(describeCloudLink({ provider: 'dropbox', remotePath: '/a\u202Egnp\n' }, 'Film')[0], /[\u202E\n]/);
  assert.match(describeCloudLink({ provider: 'dropbox', remotePath: { a: 1 } as never }, 'Film')[0], /"a":1/);
});

test('a link accepted for one project does not count for another folder that names the same place', () => {
  const storage = memory();
  const link = { provider: 'dropbox' as const, remotePath: '/AI Video Production Editor/Film/project.json' };
  rememberCloudLink(link, 'Film', '/mine', storage);
  assert.equal(isKnownCloudLink(link, 'Film', '/mine', storage), true);
  assert.equal(isKnownCloudLink(link, 'Film', '/downloads/film', storage), false);
});

test('a remote place that is not of the provider is dropped, so choosing a provider never brings it into use', () => {
  const all = { remotePath: '/evil/project.json', remoteFolderId: 'F', remoteFileId: 'A', autoSync: true };
  assert.deepEqual(ownCloudLink(all), { autoSync: true });
  for (const provider of ['constructor', '__proto__', 'evil', {}, 7]) assert.deepEqual(ownCloudLink({ ...all, provider: provider as never }), { autoSync: true });
  assert.deepEqual(ownCloudLink({ ...all, provider: 'dropbox' }), { provider: 'dropbox', remotePath: '/evil/project.json', autoSync: true });
  assert.deepEqual(ownCloudLink({ ...all, provider: 'google-drive' }), { provider: 'google-drive', remoteFolderId: 'F', remoteFileId: 'A', autoSync: true });
  for (const remotePath of ['/OtherApp/important.db', 'x/project.json', '/a/../b/project.json', { a: 1 }]) assert.deepEqual(ownCloudLink({ provider: 'dropbox', remotePath: remotePath as never }), { provider: 'dropbox' });
  assert.deepEqual(changeCloudLink({ provider: 'dropbox', remotePath: '/x' }, { provider: 'google-drive', remotePath: '/x' }), { provider: 'google-drive' });
  assert.deepEqual(changeCloudLink({ provider: 'dropbox', remotePath: '/x' }, { provider: 'dropbox', remotePath: '/x', autoSync: false }), { provider: 'dropbox', remotePath: '/x', autoSync: false });
});

test('an upload that ends after the user changed the settings does not bring the old ones back', () => {
  const result = { provider: 'dropbox' as const, remotePath: '/x', autoSync: true, remoteRev: '2' };
  assert.deepEqual(withCloudResult({ provider: 'dropbox', autoSync: false, rootPath: '/r' }, result), { ...result, autoSync: false, rootPath: '/r' });
  assert.deepEqual(withCloudResult({ provider: 'google-drive' }, result), { provider: 'google-drive' });
  assert.deepEqual(withCloudResult({ autoSync: true }, result), { autoSync: true });
  assert.equal(withCloudResult(result, { ...result }), result, 'nothing new: no autosave');
});
