import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pullFiles, pushFiles, StoppedError } from './cloudCopyFiles.ts';
import { assertCloudNotNewer, dropboxArg, fetchCloudProjectMeta, findSameNameCopy, openCloudCopy } from './cloudSyncService.ts';
import { collectAssetPathsFromProjectJson } from './projectAssetService.ts';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
(globalThis as { window?: unknown }).window = { localStorage: { getItem: () => JSON.stringify({ accessToken: 'fake' }), setItem: () => undefined, removeItem: () => undefined } };

const bytes = (text: string) => new TextEncoder().encode(text);
const hash = (data: Uint8Array) => createHash('md5').update(data).digest('hex');
const print = (data: Uint8Array) => ({ size: data.byteLength, md5: hash(data), dropbox: hash(data) });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

/** Dropbox with its files by lower case path. The content hash is an MD5 here: only the comparison matters. */
const fakeDropbox = (files: Record<string, Uint8Array> = {}) => {
  const calls: string[] = [];
  const sessions = new Map<string, Uint8Array[]>();
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const endpoint = String(url).split('/2/files/')[1];
    const header = (init.headers as Record<string, string>)['Dropbox-API-Arg'];
    const arg = JSON.parse(header ?? String(init.body));
    const body = init.body as Uint8Array;
    calls.push(endpoint);
    const entry = (path: string) => ({ '.tag': 'file', path_lower: path, size: files[path].byteLength, content_hash: hash(files[path]), server_modified: '2026-01-01T00:00:00Z', rev: '1' });
    if (endpoint === 'list_folder' || endpoint === 'list_folder/continue') {
      const root = (arg.path ?? arg.cursor.split('|')[1]).toLowerCase();
      const found = Object.keys(files).filter((path) => path.startsWith(`${root}/`)).sort();
      if (!found.length) return json({ error_summary: 'path/not_found/..' }, 409);
      // One file per page.
      const index = arg.cursor ? Number(arg.cursor.split('|')[0]) : 0;
      return json({ entries: [entry(found[index])], has_more: index + 1 < found.length, cursor: `${index + 1}|${root}` });
    }
    if (endpoint === 'get_metadata' && Object.keys(files).some((path) => path.startsWith(`${arg.path.toLowerCase()}/`))) return json({ '.tag': 'folder' });
    if (endpoint === 'get_metadata') return files[arg.path.toLowerCase()] ? json(entry(arg.path.toLowerCase())) : json({ error_summary: 'path/not_found/' }, 409);
    if (endpoint === 'download' && !files[arg.path.toLowerCase()]) return json({ error_summary: 'path/not_found/' }, 409);
    if (endpoint === 'download') return new Response(files[arg.path.toLowerCase()] as BodyInit);
    if (endpoint === 'upload') files[arg.path.toLowerCase()] = body.slice();
    if (endpoint === 'upload_session/start') { sessions.set('s', [body.slice()]); return json({ session_id: 's' }); }
    if (endpoint.startsWith('upload_session/')) {
      const parts = sessions.get(arg.cursor.session_id)!;
      assert.equal(arg.cursor.offset, parts.reduce((sum, part) => sum + part.byteLength, 0));
      assert.equal(arg.cursor.offset % (4 * 1024 * 1024), 0);
      parts.push(body.slice());
      if (endpoint.endsWith('finish')) files[arg.commit.path.toLowerCase()] = new Uint8Array(Buffer.concat(parts));
    }
    return json({});
  }) as typeof fetch;
  return { files, calls };
};
const dropbox = { provider: 'dropbox', remotePath: '/AI Video Production Editor/My Film/project.json' } as const;
const root = '/ai video production editor/my film/';
const quiet = () => undefined;

test('every take goes to the cloud copy, not only the shown one (#79)', () => {
  const raw = JSON.stringify({ projectHub: { shotPrompts: [{ videoPath: 'media/v/b.mp4', videoVersionPaths: ['media/v/a.mp4', 'media/v/b.mp4', '../x.mp4'] }] } });
  assert.deepEqual(collectAssetPathsFromProjectJson(raw).sort(), ['media/v/a.mp4', 'media/v/b.mp4']);
});

test('a push uploads only what is new or changed (#79)', async () => {
  const local: Record<string, Uint8Array> = { 'media/Same.png': bytes('same'), 'media/changed.png': bytes('new!'), 'media/new.png': bytes('n') };
  const { files, calls } = fakeDropbox({ [`${root}media/same.png`]: bytes('same'), [`${root}media/changed.png`]: bytes('old!') });
  const push = async () => pushFiles(await openCloudCopy('dropbox', dropbox, 'My Film', true), [...Object.keys(local), 'media/gone.png'], async (path) => (local[path] ? print(local[path]) : null), async (path) => local[path], { onProgress: quiet });
  const first = await push();
  assert.deepEqual(first.copied, ['media/changed.png', 'media/new.png']);
  assert.deepEqual(first.failed.map((entry) => entry.path), ['media/gone.png']);
  assert.deepEqual(files[`${root}media/changed.png`], bytes('new!'));
  calls.length = 0;
  assert.deepEqual((await push()).copied, []);
  assert.equal(calls.includes('upload'), false);
});

test('a large file goes to Dropbox in parts (#79)', async () => {
  const { files, calls } = fakeDropbox();
  const data = new Uint8Array(130 * 1024 * 1024).fill(7);
  data[data.length - 1] = 9;
  await (await openCloudCopy('dropbox', dropbox, 'My Film', true)).upload('media/big.mp4', data);
  assert.deepEqual(calls.slice(1), ['upload_session/start', 'upload_session/append_v2', 'upload_session/finish']);
  assert.equal(hash(files[`${root}media/big.mp4`]), hash(data));
});

test('a pull downloads only what differs and says what the cloud does not have (#79)', async () => {
  fakeDropbox({ [`${root}media/same.png`]: bytes('same'), [`${root}media/other.png`]: bytes('cloud') });
  const staged: Record<string, string> = {};
  const result = await pullFiles(await openCloudCopy('dropbox', dropbox, 'My Film', false), ['media/same.png', 'media/other.png', 'media/none.png'],
    async (path) => (path === 'media/same.png' ? print(bytes('same')) : null), async (path, data) => { staged[path] = new TextDecoder().decode(data); }, { onProgress: quiet });
  assert.deepEqual(staged, { 'media/other.png': 'cloud' });
  assert.deepEqual(result.failed, [{ path: 'media/none.png', reason: 'The file is not in the cloud copy.' }]);
  assert.equal(result.left, 0);
});

test('a pull whose connection is gone stops, and says how many files are left (#79)', async () => {
  const paths = Array.from({ length: 9 }, (_, index) => `media/${index}.png`);
  const cloud = { sync: dropbox, has: () => false, size: () => 1, upload: async () => undefined, download: async () => { throw new Error('offline'); } };
  const result = await pullFiles(cloud, paths, async () => null, async () => undefined, { onProgress: quiet });
  assert.deepEqual([result.failed.length, result.left], [5, 4]);
});

test('a project that was never uploaded is not linked by its name (#79)', async () => {
  const { calls } = fakeDropbox({ [`${root}project.json`]: bytes('{}') });
  assert.equal(await fetchCloudProjectMeta('dropbox', { provider: 'dropbox' }, 'My Film'), null);
  assert.deepEqual(calls, []);
  const copy = await findSameNameCopy('dropbox', 'My Film');
  assert.equal(copy?.sync.remotePath, dropbox.remotePath);
  assert.equal(copy?.freeName, 'My Film 2');
  assert.equal(await findSameNameCopy('dropbox', 'Another'), null);
});

test('names with accents fit in a Dropbox header (#79)', () => {
  const header = dropboxArg({ path: '/Año 🎬/a.png' });
  assert.match(header, /^[\x20-\x7e]+$/);
  assert.equal(JSON.parse(header).path, '/Año 🎬/a.png');
});

test('Google Drive: files in folders are compared by MD5, and a changed one keeps its id (#79)', async () => {
  const folder = 'application/vnd.google-apps.folder';
  const files = [
    { id: 'media1', name: 'media', mimeType: folder, parent: 'root1' },
    { id: 'images1', name: 'images', mimeType: folder, parent: 'media1' },
    { id: 'images2', name: 'images', mimeType: folder, parent: 'media1' },
    { id: 'dup', name: 'a.png', parent: 'images2', data: bytes('other') },
    { id: 'fake', name: 'images/a.png', parent: 'media1', data: bytes('fake') },
    { id: 'a1', name: 'a.png', parent: 'images1', data: bytes('a') },
    { id: 'b1', name: 'b.png', parent: 'images1', data: bytes('old') },
  ] as Array<{ id: string; name: string; mimeType?: string; parent: string; data?: Uint8Array }>;
  const patched: string[] = [];
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    if (init.method === 'PATCH') {
      const id = url.pathname.split('/').pop()!;
      patched.push(id);
      files.find((file) => file.id === id)!.data = (init.body as Uint8Array).slice();
      return json({});
    }
    if (init.method === 'POST') {
      const { name, parents } = JSON.parse(String(init.body));
      files.push({ id: `new${files.length}`, name, parent: parents[0] });
      return json({ id: files[files.length - 1].id });
    }
    const query = url.searchParams.get('q')!;
    const [, parent] = /'([^']+)' in parents/.exec(query)!;
    const name = /name='([^']+)'/.exec(query)?.[1];
    const found = files.filter((file) => file.parent === parent && (!name || file.name === name));
    // One per page.
    const index = Number(url.searchParams.get('pageToken') || 0);
    return json({ files: found.slice(index, index + 1).map((file) => ({ id: file.id, name: file.name, mimeType: file.mimeType, size: String(file.data?.byteLength ?? 0), md5Checksum: file.data && hash(file.data) })), nextPageToken: index + 1 < found.length ? String(index + 1) : undefined });
  }) as typeof fetch;
  const local: Record<string, Uint8Array> = { 'media/images/a.png': bytes('a'), 'media/images/b.png': bytes('new'), 'media/images/c.png': bytes('c') };
  const cloud = await openCloudCopy('google-drive', { provider: 'google-drive', remoteFolderId: 'root1' }, 'My Film', true);
  const result = await pushFiles(cloud, Object.keys(local), async (path) => print(local[path]), async (path) => local[path], { onProgress: quiet });
  assert.deepEqual(result, { failed: [], left: 0, copied: ['media/images/b.png', 'media/images/c.png'] });
  assert.deepEqual(patched, ['b1', 'new7']);
  assert.equal(files.filter((file) => file.mimeType === folder).length, 3);
});

test('a folder left by an upload that was cut is not a free name (#79)', async () => {
  fakeDropbox({ [`${root}media/a.png`]: bytes('a') });
  const copy = await findSameNameCopy('dropbox', 'My Film');
  assert.deepEqual([copy?.sync.remotePath, copy?.modifiedAt, copy?.freeName], [dropbox.remotePath, undefined, 'My Film 2']);
});

test('a name of dots or spaces stays inside the app folder of Dropbox (#79)', async () => {
  const { files } = fakeDropbox();
  for (const name of ['..', '  ']) await (await openCloudCopy('dropbox', { provider: 'dropbox' }, name, true)).upload('media/a.png', bytes('a'));
  assert.deepEqual(Object.keys(files).sort(), ['/ai video production editor/_/media/a.png', '/ai video production editor/untitled-project/media/a.png']);
});

test('a push that is not wanted any more stops, and nothing else is uploaded (#79)', async () => {
  const uploaded: string[] = [];
  const cloud = { sync: dropbox, has: () => false, size: () => 1, upload: async (path: string) => { uploaded.push(path); }, download: async () => bytes('') };
  await assert.rejects(pushFiles(cloud, ['media/a.png', 'media/b.png', 'media/c.png'], async () => print(bytes('x')), async () => bytes('x'), { onProgress: quiet, isStopped: () => uploaded.length > 0 }), StoppedError);
  assert.deepEqual(uploaded, ['media/a.png']);
});

test('a pull can be refused before anything is downloaded (#79)', async () => {
  const downloads: string[] = [];
  const cloud = { sync: dropbox, has: () => false, size: () => 10, upload: async () => undefined, download: async (path: string) => { downloads.push(path); return bytes(''); } };
  await assert.rejects(pullFiles(cloud, ['media/a.png', 'media/b.png'], async () => null, async () => undefined, { onProgress: quiet, accept: (files, size) => { throw new Error(`${files} ${size}`); } }), /2 20/);
  assert.deepEqual(downloads, []);
});

test('a file that is not the size of the listing is refused (#79)', async () => {
  const { files } = fakeDropbox({ [`${root}media/a.png`]: bytes('a') });
  const cloud = await openCloudCopy('dropbox', dropbox, 'My Film', false);
  files[`${root}media/a.png`] = bytes('changed');
  await assert.rejects(cloud.download('media/a.png'), /changed in the cloud/);
  files[`${root}media/a.png`] = new Uint8Array(100 * 1024);
  await assert.rejects(cloud.download('media/a.png'), /larger than/);
});

test('an upload does not replace a cloud copy of a newer format (#96)', async () => {
  const check = async (text?: string) => {
    fakeDropbox({ [`${root}media/a.png`]: bytes('a'), ...(text === undefined ? {} : { [`${root}project.json`]: bytes(text) }) });
    await assertCloudNotNewer('dropbox', dropbox, 'My Film');
  };
  for (const text of [undefined, '{"version":3}', '{"version":2}', '{"ver']) await check(text);
  await assert.rejects(check('{"version":4}'), /newer version of this app \(project format 4\)\. It was not replaced/);
});
