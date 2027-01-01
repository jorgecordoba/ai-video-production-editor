// The MP4 of the film, with a real FFmpeg and synthetic clips: every frame is measured, so that no cut leaves a black one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const ffmpegStatic = require('ffmpeg-static');
const { prepareVideoProxy, setFileGuard } = require('./ffmpeg-handler');
const { createHeldFiles } = require('./held-files');
const { cleanLeftExports, exportFilm, exactRate, fileStem, registerFilmExportIpc } = require('./film-export');

const options = { skip: !ffmpegStatic || !fs.existsSync(ffmpegStatic), timeout: 120000 };
const RED = 81;
const BLUE = 41;
const WHITE = 235;
const BLACK = 16;
const near = (luma, target) => Math.abs(luma - target) < 8;

const folders = [];
test.after(() => { for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true }); });
const makeFolder = () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-film-test-'));
    folders.push(folder);
    fs.mkdirSync(path.join(folder, 'media'));
    return folder;
};
const run = (args) => execFileSync(ffmpegStatic, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' });
const describe = (file) => { try { run(['-i', file]); return ''; } catch { try { execFileSync(ffmpegStatic, ['-hide_banner', '-i', file], { stdio: 'pipe' }); return ''; } catch (error) { return String(error.stderr); } } };

/** Mean light (0–255) of every frame. */
const lights = (file) => execFileSync(ffmpegStatic, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { stdio: 'pipe' })
    .toString().split('\n').filter((line) => line.includes('YAVG')).map((line) => Number(line.split('=')[1]));
/** How loud a part of a file is, in dB. */
const loudness = (file, from, seconds) => {
    const raw = execFileSync(ffmpegStatic, ['-hide_banner', '-loglevel', 'error', '-ss', String(from), '-t', String(seconds), '-i', file, '-ac', '1', '-f', 's16le', '-'], { stdio: 'pipe' });
    let sum = 0;
    for (let at = 0; at + 1 < raw.length; at += 2) sum += raw.readInt16LE(at) ** 2;
    return 20 * Math.log10(Math.sqrt(sum / Math.max(1, raw.length / 2)) / 32768 || 1e-9);
};

const solid = (color, rate, frames, soundSeconds) => (file) => run([
    '-f', 'lavfi', '-i', `color=c=${color}:s=160x90:r=${rate}`, ...(soundSeconds ? ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:d=${soundSeconds}`, '-c:a', 'aac'] : []),
    '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file,
]);
const redThenBlue = (file) => run([
    '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=1',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file,
]);
/** Every picture has its own light: 20, 23, 26… */
const steps = (rate, frames, ...clock) => (file) => run(['-f', 'lavfi', '-i', `color=s=160x90:r=${rate},format=yuv420p,geq=lum='20+3*N':cb=128:cr=128`, '-frames:v', String(frames), '-c:v', 'libx264', '-crf', '8', ...clock, file]);
const pictures = (file) => lights(file).map((light) => Math.round((light - 20) / 3));
const tone = (seconds) => (file) => run(['-f', 'lavfi', '-i', `sine=frequency=880:sample_rate=44100:d=${seconds}`, file]);

/** `clips`: track, media, start, end, sourceIn and anything else of the clip. The tracks go from the bottom to the top. */
const makeProject = (folder, media, clips, tracks = ['v1', 'v2', 'a1']) => {
    for (const [name, make] of Object.entries(media)) make(path.join(folder, 'media', name));
    return {
        mediaItems: Object.keys(media).map((name) => ({ id: name, name, type: name.endsWith('.wav') ? 'audio' : name.endsWith('.png') ? 'image' : 'video', url: '', path: `media/${name}` })),
        timelineTracks: tracks.map((track) => (typeof track === 'string' ? { id: track, name: track, type: track.startsWith('a') ? 'audio' : 'video' } : track)),
        timelineClips: clips.map(([trackId, mediaId, start, end, sourceIn = 0, extra = {}], index) => ({
            id: `c${index}`, mediaId, trackId, start, end, duration: end - start, speed: 1, sourceIn, sourceOut: sourceIn + (end - start) * (extra.speed ?? 1), effect: null, ...extra,
        })),
    };
};
const SETTINGS = { width: 160, height: 90, fps: 30, filename: 'film' };
const film = async (media, clips, settings = {}, tracks) => {
    const folder = makeFolder();
    return (await exportFilm(folder, makeProject(folder, media, clips, tracks), { ...SETTINGS, ...settings })).outputPath;
};

for (const spec of [
    // The cut at 80/30 s was written as 2.66667 s, after its frame.
    { name: 'rounding up', rate: 30, frames: [80, 80], fps: 30, cut: 80 / 30, end: 160 / 30 },
    { name: 'off the grid', rate: 24, frames: [121, 121], fps: 30, cut: 121 / 24, end: 242 / 24 },
    // A real project: 121 + 241 frames at 24, the second clip stated as 10.08 s.
    { name: 'the same rate', rate: 24, frames: [121, 241], fps: 24, cut: 5.041667, end: 15.121667 },
    { name: '29.97', rate: '30000/1001', frames: [100, 100], fps: 29.97, cut: 100 * 1001 / 30000, end: 200 * 1001 / 30000 },
    { name: 'a picture shorter than its clip', rate: 30, frames: [147, 147], fps: 30, cut: 5, end: 10 },
    { name: 'a sound longer than its picture', rate: 30, frames: [60, 60], fps: 30, cut: 2.12, end: 4.24, sound: 2.12 },
]) {
    test(`no black frame at a cut nor at the end: ${spec.name}`, options, async () => {
        const seen = lights(await film(
            { 'a.mp4': solid('red', spec.rate, spec.frames[0], spec.sound), 'b.mp4': solid('blue', spec.rate, spec.frames[1], spec.sound) },
            [['v1', 'a.mp4', 0, spec.cut], ['v1', 'b.mp4', spec.cut, spec.end]], { fps: spec.fps },
        ));
        const cut = Math.round(spec.cut * spec.fps);
        assert.equal(seen.length, Math.round(spec.end * spec.fps));
        assert.deepEqual(seen.flatMap((light, frame) => (near(light, frame < cut ? RED : BLUE) ? [] : [[frame, light]])), []);
    });
}

test('an intended gap stays black, and a track covers the ones below', options, async () => {
    const seen = lights(await film(
        { 'r.mp4': solid('red', 30, 30), 'b.mp4': solid('blue', 30, 30), 'w.mp4': solid('white', 30, 15) },
        [['v2', 'w.mp4', 0.5, 1], ['v1', 'r.mp4', 0, 1], ['v1', 'b.mp4', 1.5, 2.5]],
    ));
    assert.deepEqual(seen.map((light) => [RED, WHITE, BLACK, BLUE].findIndex((target) => near(light, target))), [...Array(15).fill(0), ...Array(15).fill(1), ...Array(15).fill(2), ...Array(30).fill(3)]);
});

test('a clip before 0 s: only what comes after it is seen and heard', options, async () => {
    const out = await film({ 'early.mp4': solid('white', 30, 30, 1), 'rb.mp4': redThenBlue, 'tone.wav': tone(2) }, [['v2', 'early.mp4', -2, -1], ['v1', 'rb.mp4', -1, 1], ['a1', 'tone.wav', -1.5, 0.5]]);
    const seen = lights(out);
    assert.equal(seen.length, 30);
    assert.ok(seen.every((light) => near(light, BLUE)), String(seen.slice(0, 3)));
    assert.ok(loudness(out, 0.1, 0.3) > -40);
    assert.ok(loudness(out, 0.6, 0.3) < -60);
});

test('one picture left in the file is held, and a last clip shorter than a frame is kept', options, async () => {
    const held = lights(await film({ 'r60.mp4': solid('red', 60, 60) }, [['v1', 'r60.mp4', 0, 1, 0.98]], { fps: 24 }));
    assert.equal(held.length, 24);
    assert.ok(held.every((light) => near(light, RED)));
    const short = lights(await film({ 'r.mp4': solid('red', 10, 10), 'w.mp4': solid('white', 10, 1) }, [['v1', 'r.mp4', 0, 0.96], ['v1', 'w.mp4', 0.96, 1.01]], { fps: 10 }));
    assert.equal(short.length, 11);
    assert.ok(near(short[10], WHITE));
});

// At 23.976 and 29.97 a clip at twice its speed was a picture ahead, and a trim could lose its first picture (#101).
// The last two count their pictures in whole frames (time base 1/30) and in milliseconds.
for (const [rate, fps, ...clock] of [['24000/1001', 23.976], ['30000/1001', 29.97], ['30', 30], ['30', 30, '-video_track_timescale', '30'], ['24', 24, '-f', 'matroska']]) {
    test(`a trimmed clip at 1x and 2x shows the pictures the player shows (${[fps, ...clock].join(' ')})`, options, async () => {
        const [num, den = 1] = rate.split('/').map(Number);
        const first = clock.includes('30') ? 0 : 14;
        const t = (frames) => Number(((frames * den) / num).toFixed(6));
        const seen = pictures(await film({ 'steps.mp4': steps(rate, 70, ...clock) }, [
            ['v1', 'steps.mp4', t(0), t(25), t(first)], ['v1', 'steps.mp4', t(25), t(45), t(21), { speed: 2, sourceOut: t(61) }],
        ], { fps }));
        assert.deepEqual(seen, Array.from({ length: 45 }, (_, frame) => (frame < 25 ? first + frame : 21 + (frame - 25) * 2)));
    });
}

test('a cut inside a picture starts with that picture, at any speed; a speed ramp plays at its average', options, async () => {
    const folder = makeFolder();
    const ramp = { points: [{ source: 0, speed: 0.2 }, { source: 2, speed: 0.8 }], audio: 'mute' };
    for (const [sourceIn, speed, extra] of [[1 / 30, 1, {}], [1.02, 0.5, {}], [1.02, 0.5, { speedRamp: ramp }]]) {
        const project = makeProject(folder, { 'steps.mp4': steps(24, 60) }, [['v1', 'steps.mp4', 0, 1, sourceIn, { speed, ...extra }]]);
        const { outputPath } = await exportFilm(folder, project, SETTINGS);
        assert.deepEqual(pictures(outputPath), Array.from({ length: 30 }, (_, frame) => Math.floor((sourceIn + (frame / 30) * speed + 0.001) * 24)));
    }
    const { outputPath } = await exportFilm(folder, makeProject(folder, { 'steps.mp4': steps(30, 60, '-video_track_timescale', '30') }, [['v1', 'steps.mp4', 0, 0.1, 1, { speed: 0.1, sourceOut: 1.01 }]]), SETTINGS);
    assert.deepEqual(pictures(outputPath), [30, 30, 30], 'a piece shorter than a picture still shows it');
});

test('clips with everything that left the app are exported: the cut, as the preview shows it (#108)', options, async () => {
    const old = {
        effects: [{ id: 'e', effect: 'Invert', intensity: 100 }], filters: { brightness: 180, lut: 'custom', customLut: { size: 2, data: [] }, lutIntensity: 100 }, transitionOut: { type: 'Fade to Black', duration: 1 },
        chromaKey: { color: '#ff0000', tolerance: 90 }, blendMode: 'screen', kenBurns: { enabled: true, start: { scale: 3, x: 0, y: 0 }, end: { scale: 1, x: 50, y: 50 } },
        keyframes: [{ id: 'k', property: 'opacity', time: 0, value: 0, easing: 'linear' }], transform: { scale: 1, opacity: 1, position: { x: 50, y: 50 }, rotation: 45 }, textConfig: { content: 'Hello' },
    };
    const folder = makeFolder();
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 30) }, [['v1', 'r.mp4', 0, 1, 0, old]]);
    project.mediaItems.push({ id: 'text-overlay-1', type: 'image', name: 'Title', url: 'data:image/png;base64,' });
    project.timelineClips.push({ id: 'title', mediaId: 'text-overlay-1', trackId: 'v2', start: 0, end: 5, textConfig: { content: 'The end' } });
    const seen = lights((await exportFilm(folder, project, SETTINGS)).outputPath);
    assert.equal(seen.length, 30, 'a title does not make the film longer');
    assert.ok(seen.every((light) => near(light, RED)));
});

test('size, place and opacity of a clip', options, async () => {
    const out = await film({ 'w.png': (file) => run(['-f', 'lavfi', '-i', 'color=c=white:s=160x90', '-frames:v', '1', file]) }, [
        ['v1', 'w.png', 0, 0.5, 0, { transform: { scale: 0.5, opacity: 1, position: { x: 25, y: 25 } } }],
        ['v1', 'w.png', 0.5, 1, 0, { transform: { scale: 1, opacity: 0.5, position: { x: 50, y: 50 } } }],
        ['v1', 'w.png', 1, 1.5, 0, { transform: { scale: 1, opacity: 0, position: { x: 50, y: 50 } } }],
    ]);
    const seen = lights(out);
    assert.equal(seen.length, 45);
    assert.ok(Math.abs(seen[5] - (BLACK + (WHITE - BLACK) / 4)) < 5, `a quarter of the frame: ${seen[5]}`);
    assert.ok(Math.abs(seen[20] - (BLACK + WHITE) / 2) < 8, `half seen: ${seen[20]}`);
    assert.ok(near(seen[40], BLACK), `not seen: ${seen[40]}`);
    const corner = [...execFileSync(ffmpegStatic, ['-v', 'error', '-i', out, '-frames:v', '1', '-vf', 'crop=2:2:20:20', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])];
    assert.ok(corner[0] > 220, 'it is in the top left corner');
});

test('the sounds of three tracks are mixed at their volume and that of their track, and muted tracks are left out', options, async () => {
    const media = { 'r.mp4': solid('red', 30, 90, 3), 'tone.wav': tone(1) };
    const clips = [['v1', 'r.mp4', 0, 3, 0, { volume: 0 }], ['a1', 'tone.wav', 0.5, 1, 0], ['a2', 'tone.wav', 1.5, 2, 0, { volume: 0.2 }], ['a3', 'tone.wav', 2.5, 3, 0]];
    const out = await film(media, clips, {}, ['v1', 'a1', { id: 'a2', type: 'audio', volume: 0.5 }, { id: 'a3', type: 'audio', isMuted: true }]);
    assert.match(describe(out), /Audio: aac.*48000 Hz, stereo/);
    const [silence, full, quiet, muted] = [0.1, 0.6, 1.6, 2.6].map((from) => loudness(out, from, 0.3));
    assert.ok(silence < -60 && muted < -60, `silent: ${silence}, ${muted}`);
    assert.ok(Math.abs(full - quiet - 20) < 1, `a tenth is 20 dB less: ${full}, ${quiet}`);
});

test('a title with a see-through background stays so (VP9 alpha)', options, async () => {
    const out = await film({
        'base.mp4': solid('blue', 24, 24),
        'title.webm': (file) => run(['-f', 'lavfi', '-i', 'color=c=black@0.0:s=160x90:r=24:d=1,format=yuva420p,drawbox=x=0:y=0:w=40:h=40:color=white@1.0:t=fill:replace=1', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', file]),
    }, [['v1', 'base.mp4', 0, 1], ['v2', 'title.webm', 0, 1]], { fps: 24 });
    const light = (x, y) => execFileSync(ffmpegStatic, ['-v', 'error', '-i', out, '-frames:v', '1', '-vf', `format=yuv420p,crop=2:2:${x}:${y}`, '-f', 'rawvideo', '-'])[0];
    assert.ok(near(light(120, 60), BLUE));
    assert.ok(light(10, 10) > 200);
});

test('it says everything that is missing, and nothing is written', options, async () => {
    const folder = makeFolder();
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 30) }, [['v1', 'r.mp4', 0, 1], ['v1', 'gone', 1, 2], ['v2', 'gone', 1, 2, 0, { disabled: true }]]);
    project.mediaItems.push({ id: 'lost', name: 'Lost', type: 'video', url: '', path: 'media/lost.mp4' });
    project.timelineClips.push({ ...project.timelineClips[0], id: 'x', mediaId: 'lost', start: 3, end: 4 });
    await assert.rejects(exportFilm(folder, project, SETTINGS), (error) => /@ 1s: its media is missing/.test(error.message) && /Lost @ 3s: its file is missing or offline/.test(error.message) && error.message.split('\n').length === 3);
    await assert.rejects(exportFilm(folder, { ...project, timelineClips: [] }, SETTINGS), /nothing to export/);
    assert.equal(fs.existsSync(path.join(folder, 'exports')), false);
});

test('a film is never written over another, and its name never leaves the folder', options, async () => {
    const folder = makeFolder();
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 3) }, [['v1', 'r.mp4', 0, 0.1]]);
    const names = [];
    for (let time = 0; time < 2; time += 1) names.push(path.relative(folder, (await exportFilm(folder, project, { ...SETTINGS, filename: '../../Película: 1.mp4' })).outputPath));
    assert.deepEqual(names, [path.join('exports', '-..-Película- 1.mp4'), path.join('exports', '-..-Película- 1 (2).mp4')]);
    assert.deepEqual(fs.readdirSync(path.join(folder, 'exports')).length, 2, 'nothing half made is left');
    assert.equal(fileStem('..'), 'film');
    assert.equal(fileStem(undefined), 'film');
});

test('cancelling stops FFmpeg and leaves nothing; one film at a time', options, async () => {
    const folder = makeFolder();
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 30) }, [['v1', 'r.mp4', 0, 600]]);
    const handlers = {};
    registerFilmExportIpc({ handle: (name, handler) => { handlers[name] = handler; } });
    let started;
    const isRunning = new Promise((resolve) => { started = resolve; });
    const event = { sender: { isDestroyed: () => false, send: (_channel, progress) => { if (progress.percent > 0) started(); } } };
    const export1 = handlers['project:exportFilm'](event, { folderPath: folder, project, settings: { ...SETTINGS, width: 1920, height: 1080 }, jobId: 'one' });
    await isRunning;
    assert.match((await handlers['project:exportFilm'](event, { folderPath: folder, project, settings: SETTINGS, jobId: 'two' })).error, /already/);
    assert.deepEqual(handlers['project:cancelExport'](event, { jobId: 'other' }), { ok: false });
    assert.deepEqual(handlers['project:cancelExport'](event, { jobId: 'one' }), { ok: true });
    const result = await export1;
    assert.equal(result.ok, false);
    assert.equal(result.cancelled, true);
    assert.deepEqual(fs.readdirSync(path.join(folder, 'exports')), []);
});

test('a folder or a file the app may not use stops the export (#20)', options, async (t) => {
    const allowAll = { assertReadable: () => undefined, assertWritable: () => undefined, assertKnownComputer: () => undefined };
    t.after(() => setFileGuard(allowAll));
    const folder = makeFolder();
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 3) }, [['v1', 'r.mp4', 0, 0.1]]);
    setFileGuard({ ...allowAll, assertWritable: (file) => { throw new Error(`refused ${path.basename(file)}`); } });
    await assert.rejects(exportFilm(folder, project, SETTINGS), /refused film\.mp4/);
    setFileGuard({ ...allowAll, assertReadable: () => { throw new Error('no'); } });
    await assert.rejects(exportFilm(folder, project, SETTINGS), /missing or offline/);
});

test('a picture that is larger than the frame is cut before it is enlarged, and stays in its place', options, async () => {
    const folder = makeFolder();
    const png = (file) => run(['-f', 'lavfi', '-i', 'testsrc2=s=320x180', '-frames:v', '1', file]);
    const project = makeProject(folder, { 'p.png': png }, [['v1', 'p.png', 0, 0.2, 0, { transform: { scale: 3, opacity: 1, position: { x: 20, y: 70 } } }]]);
    const { outputPath } = await exportFilm(folder, project, { ...SETTINGS, width: 320, height: 180 });
    const grey = (...args) => execFileSync(ffmpegStatic, ['-v', 'error', ...args, '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { stdio: 'pipe' });
    const made = grey('-i', outputPath);
    // The whole picture enlarged, with its centre on 20 %, 70 %.
    const whole = (shift) => grey('-i', path.join(folder, 'media', 'p.png'), '-vf', `scale=960:540,pad=1600:900:${64 + shift - 480 + 640}:${126 - 270 + 360},crop=320:180:640:360`);
    const apart = (other) => made.reduce((sum, light, at) => sum + Math.abs(light - other[at]), 0) / made.length;
    assert.equal(made.length, 320 * 180);
    assert.ok(apart(whole(0)) < 3 && apart(whole(0)) < apart(whole(3)) / 2, `${apart(whole(0))} ${apart(whole(3))}`);
});

test('a picture held after a cut stays the one of its piece, although the file goes on with another', options, async () => {
    const light = lights(await film({ 'rb.mp4': redThenBlue }, [['v1', 'rb.mp4', 0, 0.5, 0.999, { sourceOut: 1 }]]));
    assert.equal(light.length, 15);
    assert.ok(light.every((value) => near(value, RED)), light.join(' '));
    // A piece that ends a moment after the change ends on the new one, as in the monitor.
    const next = lights(await film({ 'rb.mp4': redThenBlue }, [['v1', 'rb.mp4', 0, 0.5, 1, { sourceOut: 1.001 }]]));
    assert.ok(next.length === 15 && next.every((value) => near(value, BLUE)), next.join(' '));
});

test('a playlist or a list of files leads nowhere, whatever its name', options, async () => {
    const folder = makeFolder();
    const secret = path.join(makeFolder(), 'secret.mp4');
    solid('white', 30, 30)(secret);
    for (const [name, text] of [['a.m3u8', `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nfile://${secret}\n#EXT-X-ENDLIST\n`], ['b.mp4', `ffconcat version 1.0\nfile '${secret}'\n`]]) {
        const project = makeProject(folder, { [name]: (file) => fs.writeFileSync(file, text) }, [['v1', name, 0, 1]]);
        await assert.rejects(exportFilm(folder, project, SETTINGS), /FFmpeg stopped/, name);
    }
});

test('where a Library item came from is not exported in its place', options, async () => {
    const folder = makeFolder();
    const other = path.join(makeFolder(), 'private.mov');
    solid('white', 30, 30)(other);
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 30) }, [['v1', 'r.mp4', 0, 0.2]]);
    project.mediaItems[0].originUrl = `file://${other}`;
    assert.ok(lights((await exportFilm(folder, project, SETTINGS)).outputPath).every((light) => near(light, RED)));
});

test('a film without an end, or with too many clips, is refused before anything is written', options, async () => {
    const folder = makeFolder();
    const long = makeProject(folder, { 'r.mp4': solid('red', 30, 3) }, [['v1', 'r.mp4', 0, 1e9]]);
    await assert.rejects(exportFilm(folder, long, SETTINGS), /24 hours/);
    const many = { ...long, timelineClips: Array.from({ length: 1001 }, (_, index) => ({ ...long.timelineClips[0], id: `n${index}`, start: index, end: index + 1 })) };
    await assert.rejects(exportFilm(folder, many, SETTINGS), /more than 1000 clips/);
    assert.equal(fs.existsSync(path.join(folder, 'exports')), false);
});

test('29.97 is thirty thousand over a thousand and one', () => {
    assert.equal(exactRate(29.97).text, '30000/1001');
    assert.equal(exactRate(23.976).frame, '1001/24000');
    assert.equal(exactRate(25).text, '25');
    assert.equal(exactRate('x').text, '24');
});

test('what the export of a server that crashed left is stopped and deleted (#160)', { skip: process.platform === 'win32' }, async () => {
    const folder = makeFolder();
    const notes = path.join(folder, 'notes');
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-film-'));
    const partial = path.join(folder, '.film-1-2.partial.mp4');
    const mine = path.join(folder, 'mine.mp4');
    fs.mkdirSync(notes);
    for (const file of [partial, mine]) fs.writeFileSync(file, 'x');
    const start = (...names) => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', ...names], { stdio: 'ignore' });
    const encoder = start(partial);
    const other = start('something else');
    const gone = start('gone');
    const ended = new Promise((resolve) => { encoder.once('exit', resolve); });
    await new Promise((resolve) => { gone.once('exit', resolve); gone.kill('SIGKILL'); });
    fs.writeFileSync(path.join(notes, 'a.json'), JSON.stringify({ server: gone.pid, encoder: encoder.pid, partial, work }));
    // A number that is of another program by now, and a file that no export makes: both stay.
    fs.writeFileSync(path.join(notes, 'b.json'), JSON.stringify({ server: gone.pid, encoder: other.pid, partial: mine, work: folder }));
    // One that says nothing useful, and one whose empty name every command has.
    fs.writeFileSync(path.join(notes, 'c.json'), 'null');
    fs.writeFileSync(path.join(notes, 'd.json'), JSON.stringify({ server: 0, encoder: other.pid, partial: '' }));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    await cleanLeftExports(notes);
    await ended;
    assert.deepEqual([fs.existsSync(partial), fs.existsSync(work), fs.existsSync(mine), other.exitCode ?? other.signalCode, fs.readdirSync(notes)], [false, false, true, null, []]);
    other.kill('SIGKILL');
});

test('a clip in a format that nobody films in is refused, and says which (#265)', options, async () => {
    const folder = makeFolder();
    const project = makeProject(folder, { 'old.mov': (file) => execFileSync(ffmpegStatic, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=64x64:r=30:d=0.2', '-c:v', 'jpeg2000', file]) }, [['v1', 'old.mov', 0, 0.1]]);
    await assert.rejects(exportFilm(folder, project, SETTINGS), /jpeg2000|missing or offline/);
});

test('the film is written in a private folder, and never through a link in the project (#263)', { ...options, skip: options.skip || process.platform === 'win32' }, async () => {
    const folder = makeFolder();
    const [elsewhere, notes] = ['elsewhere', 'notes'].map((name) => { const made = path.join(makeFolder(), name); fs.mkdirSync(made); return made; });
    const project = makeProject(folder, { 'r.mp4': solid('red', 30, 3) }, [['v1', 'r.mp4', 0, 0.1]]);
    const out = path.join(folder, 'exports');
    fs.mkdirSync(out);
    fs.symlinkSync(path.join(elsewhere, 'victim.mp4'), path.join(out, 'film.mp4'));
    const seen = [];
    const { outputPath } = await exportFilm(folder, project, { ...SETTINGS, filename: 'film' }, { notes, onProgress: () => { seen.push(...fs.readdirSync(out)); } });
    assert.equal(path.basename(outputPath), 'film (2).mp4');
    assert.deepEqual([...new Set(seen)].filter((name) => name.includes('partial')), [], 'nothing half made is in the project');
    assert.deepEqual([fs.readdirSync(elsewhere), fs.readdirSync(notes)], [[], []]);
    // The folder is changed for a link while FFmpeg works.
    setFileGuard({ assertReadable: () => undefined, assertWritable: () => undefined, assertKnownComputer: () => undefined, allowInside: async (_folder, file) => { if (file === fs.realpathSync(elsewhere)) throw new Error('outside'); } });
    await assert.rejects(exportFilm(folder, project, { ...SETTINGS, filename: 'late' }, { notes, onProgress: (percent) => {
        if (percent !== 0 || fs.lstatSync(out).isSymbolicLink()) return;
        fs.renameSync(out, `${out}-old`);
        fs.symlinkSync(elsewhere, out);
    } }), /outside/).finally(() => setFileGuard({ assertReadable: () => undefined, assertWritable: () => undefined, assertKnownComputer: () => undefined }));
    assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test('what is not a file, such as a folder or a pipe with the name of a clip, is a missing file (#271)', options, async () => {
    const folder = makeFolder();
    const project = makeProject(folder, { 'p.mp4': (file) => fs.mkdirSync(file) }, [['v1', 'p.mp4', 0, 1]]);
    await assert.rejects(exportFilm(folder, project, SETTINGS), /missing or offline/);
});

test('a proxy is whole or not there, and one that is stopped leaves nothing (#271)', options, async () => {
    const folder = makeFolder();
    const cacheRoot = path.join(folder, 'cache');
    fs.mkdirSync(cacheRoot);
    const sourcePath = path.join(folder, 'media', 'r.mp4');
    solid('red', 30, 30)(sourcePath);
    const stop = new AbortController();
    const stopped = prepareVideoProxy({ sourcePath, cacheRoot, fileName: 'r.mp4', signal: stop.signal });
    stop.abort();
    await assert.rejects(stopped, /Stopped/);
    assert.deepEqual(fs.readdirSync(cacheRoot), []);
    const { proxyPath } = await prepareVideoProxy({ sourcePath, cacheRoot, fileName: 'r.mp4' });
    assert.deepEqual(fs.readdirSync(cacheRoot), [path.basename(proxyPath)]);
});

test('a file held for FFmpeg stays the one that was checked (#271)', { skip: process.platform !== 'linux' }, async () => {
    const folder = makeFolder();
    const [file, secret] = ['a.txt', 'secret.txt'].map((name) => path.join(folder, name));
    fs.writeFileSync(file, 'checked');
    fs.writeFileSync(secret, 'private');
    const held = createHeldFiles({ assertReadable: () => undefined });
    const name = await held.hold(file);
    fs.unlinkSync(file);
    fs.symlinkSync(secret, file);
    assert.equal(fs.readFileSync(name, 'utf8'), 'checked');
    await held.close();
});
