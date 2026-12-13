const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { migrateUserDataOnce, MARKER } = require('./user-data-migration');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'avs-migrate-'));

test('the first start of AI Video Studio copies the previous data folder once, without caches', () => {
  const appData = tmp();
  const old = path.join(appData, 'ai-video-production-editor');
  fs.mkdirSync(path.join(old, 'Local Storage', 'leveldb'), { recursive: true });
  fs.writeFileSync(path.join(old, 'Local Storage', 'leveldb', '000003.log'), 'keys');
  fs.writeFileSync(path.join(old, 'Preferences'), '{}');
  fs.mkdirSync(path.join(old, 'Cache'), { recursive: true });
  fs.writeFileSync(path.join(old, 'Cache', 'big'), 'x');
  const to = path.join(appData, 'ai-video-studio');
  const result = migrateUserDataOnce({ fs, appData, to });
  assert.equal(result.copied, true);
  assert.equal(fs.readFileSync(path.join(to, 'Local Storage', 'leveldb', '000003.log'), 'utf8'), 'keys');
  assert.equal(fs.existsSync(path.join(to, 'Cache')), false, 'caches are not copied');
  assert.equal(fs.existsSync(path.join(to, MARKER)), true);
  assert.equal(fs.existsSync(path.join(old, 'Preferences')), true, 'the original stays for upstream');
  fs.writeFileSync(path.join(old, 'Preferences'), '{"changed":true}');
  assert.equal(migrateUserDataOnce({ fs, appData, to }).copied, false, 'only once');
  assert.equal(fs.readFileSync(path.join(to, 'Preferences'), 'utf8'), '{}');
  fs.rmSync(appData, { recursive: true, force: true });
});

test('nothing is copied into a data folder that already has its own data, or when there is none', () => {
  const appData = tmp();
  const to = path.join(appData, 'ai-video-studio');
  assert.equal(migrateUserDataOnce({ fs, appData, to }).reason, 'no previous data');
  fs.mkdirSync(path.join(appData, 'ai-video-production-editor'), { recursive: true });
  fs.mkdirSync(path.join(to, 'Local Storage'), { recursive: true });
  assert.equal(migrateUserDataOnce({ fs, appData, to }).reason, 'has its own data');
  fs.rmSync(appData, { recursive: true, force: true });
});
