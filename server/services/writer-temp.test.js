const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TEMP_PREFIX, isOurs, sweepStaleFolders, withTimeout } = require('./writer-temp');

test('withTimeout fails a start-up that hangs (review #15a)', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20, 'did not start within 45 s'), /did not start/);
  assert.equal(await withTimeout(Promise.resolve('ok'), 1000, 'x'), 'ok');
});

test('sweepStaleFolders removes writer temp folders older than an hour, keeps recent ones and others', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-sweep-'));
  const old = path.join(dir, `${TEMP_PREFIX}old`);
  const recent = path.join(dir, `${TEMP_PREFIX}recent`);
  const other = path.join(dir, 'something-else');
  for (const folder of [old, recent, other]) fs.mkdirSync(folder, { mode: 0o700 }); // as mkdtemp does
  fs.writeFileSync(path.join(old, 'x.txt'), 'x');
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  fs.utimesSync(old, twoHoursAgo, twoHoursAgo);
  fs.utimesSync(other, twoHoursAgo, twoHoursAgo);
  sweepStaleFolders(Date.now(), dir);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(recent), true);
  assert.equal(fs.existsSync(other), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a folder that somebody else made, or can change, is not cleaned (#266)', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-sweep-'));
  const open = path.join(dir, `${TEMP_PREFIX}open`);
  fs.mkdirSync(open);
  fs.chmodSync(open, 0o777);
  fs.utimesSync(open, 0, 0);
  sweepStaleFolders(Date.now(), dir);
  assert.equal(fs.existsSync(open), true);
  assert.equal(isOurs({ isDirectory: () => true, uid: 1001, mode: 0o40700 }, 1000), false, 'of another user');
  assert.equal(isOurs({ isDirectory: () => true, uid: 1000, mode: 0o40700 }, 1000), true);
  fs.rmSync(dir, { recursive: true, force: true });
});
