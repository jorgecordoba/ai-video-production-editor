const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHandoff } = require('./resolve-handoff');

const setup = (t, look) => {
  const folderPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-contract-handoff-')));
  t.after(() => fs.rmSync(folderPath, { recursive: true, force: true }));
  const calls = { looks: 0 };
  const write = createHandoff({ look: async (file) => { calls.looks += 1; return look ? look(file) : { exists: true, duration: null, width: 64, height: 36 }; }, guard: { assertWritable: (file) => { if (calls.isRefused) throw new Error(`not ${path.basename(file)}`); }, allowInside: async (_root, _folder, sender) => sender?.answer } });
  const url = `file://${folderPath}/media/a.png`;
  const project = { mediaItems: [{ id: 'm', name: 'a', type: 'image', url }], timelineTracks: [{ id: 'v', type: 'video' }], timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v', start: 0, end: 1 }] };
  return { folderPath, calls, write, payload: { folderPath, project, formats: ['otio'], settings: { filename: 'Film', width: 64, height: 36, fps: 24 } } };
};

test('one at a time, and it stops when its page goes (#117)', async (t) => {
  let go;
  const { folderPath, write, payload } = setup(t, () => new Promise((done) => { go = () => done({ exists: true, duration: null, width: 64, height: 36 }); }));
  const stop = new AbortController();
  const first = write(payload, null, stop.signal);
  while (!go) await new Promise(setImmediate);
  await assert.rejects(write(payload), /being made/);
  stop.abort();
  go();
  await assert.rejects(first);
  assert.equal(fs.existsSync(path.join(folderPath, 'deliver')), false);
  go = null;
  const again = write(payload); // the next one can
  while (!go) await new Promise(setImmediate);
  go();
  assert.equal((await again).files.length, 2);
  // One that waits for the user keeps nobody else waiting.
  let answer;
  const asking = write(payload, { answer: new Promise((done) => { answer = done; }) });
  go = null;
  const other = write(payload);
  while (!go) await new Promise(setImmediate);
  go();
  assert.equal((await other).files.length, 2);
  go = null;
  answer();
  while (!go) await new Promise(setImmediate);
  go();
  assert.equal((await asking).files.length, 2);
});

test('what cannot be written is known before the files are measured, and a project too large is refused (#117)', async (t) => {
  const { calls, write, payload } = setup(t);
  calls.isRefused = true;
  await assert.rejects(write(payload), /not Film/);
  calls.isRefused = false;
  await assert.rejects(write({ ...payload, project: { ...payload.project, markers: Array(100_001) } }), /too large/);
  await assert.rejects(write({ ...payload, project: { ...payload.project, mediaItems: [{ ...payload.project.mediaItems[0], type: 'x"/>' }] } }), /lost its media/);
  assert.equal(calls.looks, 0);
});

test('when one file cannot be replaced, the earlier export stays whole (#117)', async (t) => {
  const { folderPath, write, payload } = setup(t);
  const { files } = await write(payload);
  const all = () => fs.readdirSync(path.join(folderPath, 'deliver')).sort().map((name) => [name, fs.readFileSync(path.join(folderPath, 'deliver', name), 'utf8')]);
  const before = all();
  const promises = require('fs/promises');
  const { rename } = promises;
  t.after(() => { promises.rename = rename; });
  promises.rename = async (from, to) => { if (to.endsWith('.paths.json') && from.endsWith('.partial')) throw new Error('EPERM'); return rename(from, to); };
  const longer = { ...payload, project: { ...payload.project, timelineClips: [{ ...payload.project.timelineClips[0], end: 3 }] } };
  await assert.rejects(write(longer), /EPERM/);
  assert.deepEqual(all(), before);
  promises.rename = rename;
  await write(longer);
  assert.deepEqual(all().map(([name]) => `deliver/${name}`), [...files].sort());
  assert.notDeepEqual(all(), before);
});

test('a deliver folder changed for a link after it was checked gets nothing (#272)', { skip: process.platform === 'win32' }, async (t) => {
  for (const swapAt of [2, 3]) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-contract-handoff-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const [folderPath, away] = ['film', 'away'].map((name) => { fs.mkdirSync(path.join(root, name)); return path.join(root, name); });
    const deliver = path.join(folderPath, 'deliver');
    fs.mkdirSync(deliver);
    fs.writeFileSync(path.join(away, 'Film.otio'), 'of somebody');
    let checks = 0;
    const allowInside = async (_root, folder) => {
      if (!fs.realpathSync(folder).startsWith(folderPath)) throw new Error('outside');
      checks += 1;
      if (checks === swapAt) { fs.renameSync(deliver, `${deliver} before`); fs.symlinkSync(away, deliver); }
    };
    const write = createHandoff({ look: async () => ({ exists: true, duration: null, width: 64, height: 36 }), guard: { assertWritable: () => undefined, allowInside } });
    const project = { mediaItems: [{ id: 'm', name: 'a', type: 'image', url: `file://${folderPath}/media/a.png` }], timelineTracks: [{ id: 'v', type: 'video' }], timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v', start: 0, end: 1 }] };
    await assert.rejects(write({ folderPath, project, formats: ['otio'], settings: { filename: 'Film', width: 64, height: 36, fps: 24 } }));
    assert.equal(checks, swapAt);
    assert.deepEqual(fs.readdirSync(away), ['Film.otio']);
    assert.equal(fs.readFileSync(path.join(away, 'Film.otio'), 'utf8'), 'of somebody');
  }
});
