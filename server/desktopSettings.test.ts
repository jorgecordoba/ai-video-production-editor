// Settings of the desktop app in the browser version (#122): read from a real Electron profile, whose values are made up.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { PROVIDER_KEYS } from '../src/backend/providerKeys.ts';
import { DESKTOP_PREFERENCES } from '../src/utils/desktopPreferences.ts';
import { createDesktopSettings, desktopFolders } from './desktopSettings.ts';
import { readLocalStorage, unsnappy } from './desktopStorage.ts';
import { createKeys } from './keys.ts';

const FILES: Record<string, string> = JSON.parse(readFileSync(new URL('../tests/fixtures/desktop-storage.json', import.meta.url), 'utf8'));
const ORIGINS = ['file://'];
const setup = (t: TestContext) => {
  const folder = mkdtempSync(join(tmpdir(), 'studio-desktop-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const store = join(folder, 'Local Storage', 'leveldb');
  mkdirSync(store, { recursive: true });
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(store, name), gunzipSync(Buffer.from(text, 'base64')));
  return { folder, store };
};

test('the newest value of each name is read, from the log and from a compressed table, and nothing is written', async (t) => {
  const { store } = setup(t);
  const before = readdirSync(store).map((name) => [name, statSync(join(store, name)).mtimeMs]);
  const values = (await readLocalStorage(store, ORIGINS))!.get('file://')!;
  assert.equal(values.get('gemini_api_key'), 'made-up-new-key');
  assert.equal(values.get('ui_theme_v1'), 'light');
  assert.ok(!values.has('replicate_api_key'), 'a removed one is gone');
  assert.match(values.get('custom_style_presets')!, /Lluvia ñ 雨/);
  assert.equal(values.get('custom_style_presets')!.length, 15044);
  assert.deepEqual(readdirSync(store).map((name) => [name, statSync(join(store, name)).mtimeMs]), before);
  assert.equal((await readLocalStorage(store, ['http://localhost:5173']))!.get('http://localhost:5173')!.size, 0);
  assert.equal(await readLocalStorage(join(store, 'none'), ORIGINS), null);
});

test('a damaged file is said, and never hangs or gives made-up values', async (t) => {
  const { store } = setup(t);
  const table = readdirSync(store).find((name) => name.endsWith('.ldb'))!;
  const log = readdirSync(store).find((name) => name.endsWith('.log'))!;
  const [whole, written] = [readFileSync(join(store, table)), readFileSync(join(store, log))];
  for (const cut of [0, 10, 47, whole.length - 1]) {
    writeFileSync(join(store, table), whole.subarray(0, cut));
    await assert.rejects(readLocalStorage(store, ORIGINS), /cannot be read/, `cut at ${cut}`);
  }
  // Any byte can be wrong: it is read or refused with that message, and quickly.
  for (let at = 0; at < whole.length; at += Math.ceil(whole.length / 150)) {
    const wrong = Buffer.from(whole);
    wrong[at] ^= 0xff;
    writeFileSync(join(store, table), wrong);
    await readLocalStorage(store, ORIGINS).catch((error) => assert.match(error.message, /cannot be read/, `byte ${at}`));
  }
  writeFileSync(join(store, table), whole);
  // The app may be writing the end of the log.
  for (const cut of [0, 5, Math.floor(written.length / 2), written.length - 3]) {
    writeFileSync(join(store, log), written.subarray(0, cut));
    assert.ok(await readLocalStorage(store, ORIGINS));
  }
});

/** A table with one block of entries, named as often as asked. Not compressed. */
const tableOf = (entries: Array<[number, Buffer, Buffer]>, times = 1) => {
  const number = (value: number) => { const bytes = []; for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) + 128); return Buffer.from([...bytes, value]); };
  const block = (each: Array<[number, Buffer, Buffer]>) => Buffer.concat([...each.flatMap(([shared, own, value]) => [number(shared), number(own.length), number(value.length), own, value]), Buffer.alloc(9)]);
  const data = block(entries);
  const index = block(Array.from({ length: times }, () => [0, Buffer.from('x12345678'), Buffer.concat([number(0), number(data.length - 5)])]));
  const footer = Buffer.alloc(48);
  Buffer.concat([number(0), number(0), number(data.length), number(index.length - 5)]).copy(footer);
  footer.writeBigUInt64LE(0xdb4775248b80fb57n, 40);
  return Buffer.concat([data, index, footer]);
};

test('a small file cannot use up the memory, and a pipe is not waited for', { timeout: 20_000 }, async (t) => {
  const { store } = setup(t);
  const key = (text: string) => Buffer.concat([Buffer.from(`_file://\0\x01${text}`), Buffer.from([1, 255, 255, 255, 0, 0, 0, 0])]);
  const put = (table: Buffer) => writeFileSync(join(store, '000009.ldb'), table);
  put(tableOf([[0, key('ui_theme_v1'), Buffer.from('\x01mine')]]));
  assert.equal((await readLocalStorage(store, ORIGINS))!.get('file://')!.get('ui_theme_v1'), 'mine', 'such a table is read');
  put(tableOf([[0, key('ui_theme_v1'), Buffer.from('\x01mine')]], 1000));
  await assert.rejects(readLocalStorage(store, ORIGINS), /cannot be read/);
  const long = Buffer.alloc(1024 * 1024, 97);
  put(tableOf([[0, long, Buffer.alloc(0)], ...Array.from({ length: 4000 }, () => [long.length, Buffer.alloc(0), Buffer.alloc(0)] as [number, Buffer, Buffer])]));
  await assert.rejects(readLocalStorage(store, ORIGINS), /larger than expected/);
  rmSync(join(store, '000009.ldb'));
  mkdirSync(join(store, '000010.ldb'));
  if (process.platform !== 'win32') symlinkSync('/dev/zero', join(store, '000011.ldb'));
  assert.ok((await readLocalStorage(store, ORIGINS))!.get('file://')!.size, 'what is not a file is left out');
});

test('a batch of the log that is half written, or has no start, is left out whole', async (t) => {
  const { store } = setup(t);
  for (const name of readdirSync(store)) rmSync(join(store, name));
  const text = (value: Buffer) => Buffer.concat([Buffer.from([value.length]), value]);
  const batch = (order: number, count: number, ...pairs: Array<[string, string]>) => { const head = Buffer.alloc(12); head.writeUInt32LE(order, 0); head.writeUInt32LE(count, 8); return Buffer.concat([head, ...pairs.flatMap(([name, value]) => [Buffer.from([1]), text(Buffer.from(`_file://\0\x01${name}`)), text(Buffer.from(`\x01${value}`))])]); };
  const record = (kind: number, body: Buffer) => { const head = Buffer.alloc(7); head.writeUInt16LE(body.length, 4); head[6] = kind; return Buffer.concat([head, body]); };
  const read = async (...records: Buffer[]) => { writeFileSync(join(store, '000001.log'), Buffer.concat(records)); return Object.fromEntries((await readLocalStorage(store, ORIGINS))!.get('file://')!); };
  const whole = record(1, batch(1, 1, ['a', 'old']));
  const next = batch(2, 2, ['a', 'new'], ['b', 'new']);
  assert.deepEqual(await read(whole, record(2, next.subarray(0, 20)), record(4, next.subarray(20))), { a: 'new', b: 'new' });
  assert.deepEqual(await read(whole, record(1, batch(2, 2, ['a', 'new']))), { a: 'old' });
  assert.deepEqual(await read(whole, record(1, next.subarray(0, next.length - 2))), { a: 'old' });
  assert.deepEqual(await read(whole, record(4, next)), { a: 'old' });
});

test('snappy: copies that repeat what they write, and what does not fit', () => {
  assert.equal(unsnappy(Buffer.from([6, 0b100, 97, 98, 0b1, 2])).toString(), 'ababab');
  for (const bad of [[6, 0b100, 97, 98], [2, 0b100, 97, 98, 0b1, 2], [6, 0b1, 1], [5, 0b100, 97, 98, 0b1, 9], [255, 255, 255, 255, 255, 1], []]) assert.throws(() => unsnappy(Buffer.from(bad)), `${bad}`);
});

test('looking gives names only; taking gives the preferences to the page and the keys to the server', async (t) => {
  const { folder } = setup(t);
  const data = mkdtempSync(join(tmpdir(), 'studio-desktop-data-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const keys = await createKeys({ folder: data, env: { STUDIO_FAL_API_KEY: 'given-at-the-start' } });
  const desktop = createDesktopSettings({ folders: [join(folder, 'older'), folder], keys });

  const seen = await desktop.look();
  assert.equal(seen.folder, folder);
  assert.deepEqual([...seen.keys].sort(), ['fal', 'gemini', 'huggingface']);
  assert.ok(seen.preferences.includes('ui_theme_v1') && seen.preferences.includes('recent_projects_v1'));
  assert.doesNotMatch(JSON.stringify(seen), /made-up|cloud_dropbox/);

  const nothing = await desktop.take({ preferences: 'yes', keys: 'gemini' });
  assert.deepEqual(nothing, { preferences: {}, refused: [] });
  assert.equal(keys.get('gemini') ?? '', '');

  const taken = await desktop.take({ preferences: true, keys: ['gemini', 'fal', 'huggingface', 'runway', '__proto__'] });
  assert.equal(taken.preferences.ui_theme_v1, 'light');
  assert.doesNotMatch(JSON.stringify(taken), /made-up/, 'no key, not even the one inside other settings');
  assert.ok(!Object.keys(taken.preferences).some((name) => /cloud_|api_key/.test(name)));
  assert.deepEqual(taken.refused.map(({ provider }) => provider), ['fal'], 'the one given at the start stays');
  assert.deepEqual([keys.get('gemini'), keys.get('fal'), keys.get('huggingface')], ['made-up-new-key', 'given-at-the-start', 'made-up-hf-token']);
});

test('a preference with a key inside does not go to the page', async (t) => {
  const { folder, store } = setup(t);
  const text = (name: string, value: string): [number, Buffer, Buffer] => [0, Buffer.concat([Buffer.from(`_file://\0\x01${name}`), Buffer.from([1, 255, 255, 255, 0, 0, 0, 0])]), Buffer.from(`\x01${value}`)];
  for (const settings of ['{"hfToken":"hidden-token",', '[{"hfToken":"hidden-token"}]']) {
    writeFileSync(join(store, '000009.ldb'), tableOf([text('local_models_settings_v1', settings), text('comfyui_presets_v1', '[{"workflow":{"key":"made-up-new-key"}}]')]));
    const { preferences } = await createDesktopSettings({ folders: [folder], keys: {} as never }).take({ preferences: true });
    assert.equal(preferences.ui_theme_v1, 'light');
    assert.doesNotMatch(JSON.stringify(preferences), /hidden-token|made-up/, settings);
  }
});

test('in a container the recent projects are named by their paths in it, and those of other folders stay out', async (t) => {
  const { folder } = setup(t);
  const recent = async (there: string) => JSON.parse((await createDesktopSettings({ folders: [folder], keys: {} as never, around: { here: '/projects', there } }).take({ preferences: true })).preferences.recent_projects_v1);
  assert.deepEqual(await recent('C:\\Films'), [{ name: 'Película', path: '/projects/Película' }]);
  assert.deepEqual(await recent('D:\\Films'), []);
});

test('without the desktop app it says where it looked', async (t) => {
  const { folder } = setup(t);
  const folders = desktopFolders({ XDG_CONFIG_HOME: join(folder, 'none') }, 'linux');
  const desktop = createDesktopSettings({ folders, keys: {} as never });
  assert.deepEqual(await desktop.look(), { folder: null, preferences: [], keys: [], looked: folders });
  await assert.rejects(desktop.take({ preferences: true }), /not there any more/);
  assert.deepEqual(desktopFolders({ STUDIO_DESKTOP_DATA: '/desktop' }), ['/desktop']);
  assert.match(desktopFolders({ APPDATA: '/Roaming' }, 'win32')[0], /Roaming.ai-video-studio$/);
});

test('no preference of the list is a key or a sign-in', () => {
  const secret = new Set<string>(Object.values(PROVIDER_KEYS));
  assert.deepEqual(DESKTOP_PREFERENCES.filter((name) => secret.has(name) || /cloud_|auth|token|secret|api_key/.test(name)), []);
});
