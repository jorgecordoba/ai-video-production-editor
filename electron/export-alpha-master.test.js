// The export must keep the alpha of overlay titles: it prefers the imported alpha master
// over the project's playback copy and decodes VP9 alpha with libvpx.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveExportSourcePath, resolveSourcePath, setFileGuard, needsLibvpxAlphaDecode } = require('./ffmpeg-handler');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-alpha-'));
const touch = (file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'x'); return file; };

const allowAll = { assertReadable: () => undefined, assertWritable: () => undefined, assertKnownComputer: () => undefined };

test('export prefers the alpha master next to a playback copy', () => {
    const dir = tmp();
    touch(path.join(dir, 'media/videos/title_playback.mp4'));
    const master = touch(path.join(dir, 'media/videos/title_collect.mov'));
    const item = { type: 'video', path: 'media/videos/title_playback.mp4', sourceUrl: `file://${master}` };
    assert.equal(resolveExportSourcePath(dir, item), master);
});

test('a file the app may not read is not exported (#20)', (t) => {
    const dir = tmp();
    const master = touch(path.join(dir, 'private/title.mov'));
    t.after(() => setFileGuard(allowAll));
    setFileGuard({ ...allowAll, assertReadable: (file) => { if (file.includes('private')) throw new Error('no'); } });
    assert.equal(resolveExportSourcePath(dir, { type: 'video', sourceUrl: `file://${master}` }), null);
    assert.equal(resolveSourcePath(dir, { type: 'video', url: `file://${master}` }), null);
    assert.equal(resolveSourcePath(dir, { type: 'video', path: 'private/title.mov' }), null, 'nor one of the project');
});

test('export keeps the project copy when there is no different master', () => {
    const dir = tmp();
    const copy = touch(path.join(dir, 'media/videos/shot.mp4'));
    const sameKind = touch(path.join(dir, 'downloads/shot_original.mp4'));
    assert.equal(resolveExportSourcePath(dir, { type: 'video', path: 'media/videos/shot.mp4', sourceUrl: `file://${sameKind}` }), copy);
    assert.equal(resolveExportSourcePath(dir, { type: 'video', path: 'media/videos/shot.mp4', sourceUrl: 'file:///missing/title.mov' }), copy);
    assert.equal(resolveExportSourcePath(dir, { type: 'video', path: 'media/videos/shot.mp4', sourceUrl: 'https://example.com/a.mov' }), copy);
    const image = touch(path.join(dir, 'media/images/still.jpg'));
    const imageMaster = touch(path.join(dir, 'masters/still.png'));
    assert.equal(resolveExportSourcePath(dir, { type: 'image', path: 'media/images/still.jpg', sourceUrl: `file://${imageMaster}` }), image);
});

test('only VP9 with alpha_mode needs the libvpx decoder', () => {
    assert.equal(needsLibvpxAlphaDecode({ codec: 'vp9', alphaMode: true }), true);
    assert.equal(needsLibvpxAlphaDecode({ codec: 'vp9', alphaMode: false }), false);
    assert.equal(needsLibvpxAlphaDecode({ codec: 'prores', alphaMode: false }), false);
    assert.equal(needsLibvpxAlphaDecode(null), false);
});
