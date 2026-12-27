// Black frames at cuts and at the end of an export: two clips that touch on one track must cover
// every output frame. Real ffmpeg renders of synthetic red and blue clips, measured frame by frame.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpegStatic = require('ffmpeg-static');

const hasFfmpeg = Boolean(ffmpegStatic) && fs.existsSync(ffmpegStatic);
const { renderTimeline } = require('./ffmpeg-handler');

const run = (args) => execFileSync(ffmpegStatic, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

/** Mean luma (0–255) of every frame: red ≈ 81, blue ≈ 41, black = 16. */
const frameLumas = (file) => {
    const out = execFileSync(ffmpegStatic, [
        '-hide_banner', '-loglevel', 'error', '-i', file,
        '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-',
    ], { stdio: ['pipe', 'pipe', 'pipe'] }).toString();
    return out.split('\n').filter((line) => line.includes('YAVG')).map((line) => Number(line.split('=')[1]));
};

const fixtures = [];
test.after(() => {
    if (!process.env.KEEP_FIXTURES) for (const dir of fixtures) fs.rmSync(dir, { recursive: true, force: true });
});

/** A clip of `frames` frames at `rate` fps, with `audioSeconds` of audio when given. */
const makeClip = (dir, name, color, rate, frames, audioSeconds) => {
    const args = ['-f', 'lavfi', '-i', `color=c=${color}:s=160x90:r=${rate}`];
    if (audioSeconds) args.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:d=${audioSeconds}`, '-c:a', 'aac');
    run([...args, '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(dir, 'media', name)]);
};

const CASES = [
    // The cut at 80/30 s was written as 2.66667 s, after its frame.
    { name: 'rounding up', rate: 30, frames: [80, 80], fps: 30, cut: 80 / 30, end: 160 / 30 },
    // A 24 fps cut that is not on the 30 fps grid.
    { name: 'off the grid', rate: 24, frames: [121, 121], fps: 30, cut: 121 / 24, end: 242 / 24 },
    // The user's project: 121 + 241 frames at 24 fps, clip 2 stated as 10.08 s.
    { name: 'same fps (user project times)', rate: 24, frames: [121, 241], fps: 24, cut: 5.041667, end: 15.121667 },
    // American television: 29.97 is 30000/1001 (#99).
    { name: '29.97', rate: '30000/1001', frames: [100, 100], fps: 29.97, cut: 100 * 1001 / 30000, end: 200 * 1001 / 30000 },
    // 147 frames (4.9 s) in a 5.0 s clip.
    { name: 'picture shorter than the clip', rate: 30, frames: [147, 147], fps: 30, cut: 5.0, end: 10.0 },
    // 2 s of picture, 2.12 s of audio: the file states 2.12 s.
    { name: 'audio longer than the picture', rate: 30, frames: [60, 60], fps: 30, cut: 2.12, end: 4.24, audio: 2.12 },
];

for (const mode of ['classic', 'delivery']) {
    for (const spec of CASES) {
        test(`export ${mode}: no black frame at the cut or the end (${spec.name})`, { skip: !hasFfmpeg, timeout: 120000 }, async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
            fixtures.push(dir);
            fs.mkdirSync(path.join(dir, 'media'));
            makeClip(dir, 'a.mp4', 'red', spec.rate, spec.frames[0], spec.audio);
            makeClip(dir, 'b.mp4', 'blue', spec.rate, spec.frames[1], spec.audio);
            const project = {
                mediaItems: [
                    { id: 'a', name: 'A', type: 'video', url: '', path: 'media/a.mp4' },
                    { id: 'b', name: 'B', type: 'video', url: '', path: 'media/b.mp4' },
                ],
                timelineTracks: [{ id: 'tv', type: 'video', name: 'V1' }],
                timelineClips: [
                    { id: 'c1', mediaId: 'a', trackId: 'tv', start: 0, end: spec.cut, duration: spec.cut, speed: 1, sourceIn: 0, sourceOut: spec.cut, effect: null },
                    { id: 'c2', mediaId: 'b', trackId: 'tv', start: spec.cut, end: spec.end, duration: spec.end - spec.cut, speed: 1, sourceIn: 0, sourceOut: spec.end - spec.cut, effect: null },
                ],
            };
            const settings = {
                width: 160, height: 90, fps: spec.fps, bitrateKbps: 800, gpuAcceleration: 'off',
                videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: `${mode}.mp4`,
                ...(mode === 'delivery' ? { delivery: { outputKind: 'video', audio: { enabled: false } } } : {}),
            };
            const out = await renderTimeline(dir, project, settings, () => {});
            const lumas = frameLumas(out);
            const cutFrame = Math.round(spec.cut * spec.fps);
            const lastEndFrame = Math.round(spec.end * spec.fps);
            const black = lumas.map((luma, index) => [index, luma]).filter(([, luma]) => luma < 25).map(([index]) => index);
            assert.deepEqual(black, [], `black frames at ${black.join(', ')}`);
            assert.equal(lumas.length, lastEndFrame);
            // The cut frame is the second clip's first frame (blue), the one before is red.
            assert.ok(Math.abs(lumas[cutFrame] - 41) < 8, `frame ${cutFrame} luma ${lumas[cutFrame]}`);
            assert.ok(Math.abs(lumas[cutFrame - 1] - 81) < 8, `frame ${cutFrame - 1} luma ${lumas[cutFrame - 1]}`);
        });
    }
}

/** Render `clips` (track id, media id, start, end, sourceIn) over the given media and return the frame lumas. */
const renderLumas = async (media, tracks, clips, settingsExtra) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
    fixtures.push(dir);
    fs.mkdirSync(path.join(dir, 'media'));
    for (const [name, build] of Object.entries(media)) build(dir, name);
    const project = {
        mediaItems: Object.keys(media).map((name) => ({ id: name, name, type: 'video', url: '', path: `media/${name}` })),
        timelineTracks: tracks.map((id) => ({ id, type: 'video', name: id })),
        timelineClips: clips.map(([trackId, mediaId, start, end, sourceIn = 0], index) => ({
            id: `c${index}`, mediaId, trackId, start, end, duration: end - start, speed: 1, sourceIn, sourceOut: sourceIn + end - start, effect: null,
        })),
    };
    if (settingsExtra && settingsExtra.keepOutput) {
        delete settingsExtra.keepOutput;
        const out = await renderTimeline(dir, project, { width: 160, height: 90, fps: 30, bitrateKbps: 800, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'out.mp4', ...settingsExtra }, () => {});
        return { lumas: frameLumas(out), out };
    }
    const out = await renderTimeline(dir, project, {
        width: 160, height: 90, fps: 30, bitrateKbps: 800, gpuAcceleration: 'off',
        videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'out.mp4', ...settingsExtra,
    }, () => {});
    return frameLumas(out);
};
const solid = (color, rate, frames) => (dir, name) => makeClip(dir, name, color, rate, frames);
const near = (luma, target) => Math.abs(luma - target) < 8;
const RED = 81;
const BLUE = 41;
const WHITE = 235;
const BLACK = 16;

for (const mode of ['classic', 'delivery']) {
    const extra = mode === 'delivery' ? { delivery: { outputKind: 'video', audio: { enabled: false } } } : {};

    test(`export ${mode}: an intended gap stays black and an upper track covers its frames`, { skip: !hasFfmpeg, timeout: 120000 }, async () => {
        const lumas = await renderLumas(
            { 'r.mp4': solid('red', 30, 30), 'b.mp4': solid('blue', 30, 30), 'w.mp4': solid('white', 30, 15) },
            ['v1', 'v2'],
            [['v1', 'r.mp4', 0, 1], ['v1', 'b.mp4', 1.5, 2.5], ['v2', 'w.mp4', 0.5, 1]],
            extra,
        );
        assert.equal(lumas.length, 75);
        assert.ok(lumas.slice(0, 15).every((luma) => near(luma, RED)), 'red before the upper clip');
        assert.ok(lumas.slice(15, 30).every((luma) => near(luma, WHITE)), 'white upper clip');
        assert.ok(lumas.slice(30, 45).every((luma) => near(luma, BLACK)), 'the gap stays black');
        assert.ok(lumas.slice(45).every((luma) => near(luma, BLUE)), 'blue after the gap');
    });

    test(`export ${mode}: 29.97 fps and a clip that starts inside its source`, { skip: !hasFfmpeg, timeout: 120000 }, async () => {
        const redThenBlue = (dir, name) => run([
            '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=1',
            '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(dir, 'media', name),
        ]);
        const lumas = await renderLumas(
            { 'rb.mp4': redThenBlue, 'r.mp4': solid('red', 30, 60) },
            ['v1'],
            // The first clip plays the blue second of its source (sourceIn 1 s).
            [['v1', 'rb.mp4', 0, 1, 1], ['v1', 'r.mp4', 1, 3]],
            { ...extra, fps: 29.97 },
        );
        assert.equal(lumas.length, Math.round(3 * 29.97));
        assert.deepEqual(lumas.map((luma, index) => [index, luma]).filter(([, luma]) => luma < 25), []);
        assert.ok(near(lumas[0], BLUE), `frame 0 luma ${lumas[0]}`);
        assert.ok(near(lumas[Math.round(29.97)], RED), 'the second clip starts on its frame');
    });
}

test('export delivery: a range that starts and ends inside clips', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const lumas = await renderLumas(
        { 'r.mp4': solid('red', 30, 60), 'b.mp4': solid('blue', 30, 60) },
        ['v1'],
        [['v1', 'r.mp4', 0, 2], ['v1', 'b.mp4', 2, 4]],
        { delivery: { outputKind: 'video', audio: { enabled: false }, range: { start: 0.5, end: 3.5 } } },
    );
    assert.equal(lumas.length, 90);
    assert.ok(lumas.slice(0, 45).every((luma) => near(luma, RED)), 'red up to the cut');
    assert.ok(lumas.slice(45).every((luma) => near(luma, BLUE)), 'blue from the cut to the range end');
});

test('export classic: a clip wholly before 0 s is not drawn on frame 0 (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const lumas = await renderLumas(
        { 'r.mp4': solid('red', 30, 30), 'w.mp4': solid('white', 30, 30) },
        ['v1', 'v2'],
        [['v1', 'r.mp4', 0, 1], ['v2', 'w.mp4', -2, -1]],
        {},
    );
    assert.equal(lumas.length, 30);
    assert.ok(near(lumas[0], RED), `frame 0 luma ${lumas[0]}`);
});

const redThenBlueSecond = (dir, name) => run([
    '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=1',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(dir, 'media', name),
]);
const withAudio = (color, seconds) => (dir, name) => run([
    '-f', 'lavfi', '-i', `color=c=${color}:s=160x90:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:d=${seconds}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(dir, 'media', name),
]);

test('export delivery: a clip before 0 s keeps the audio inputs in step (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const { lumas, out } = await renderLumas(
        { 'early.mp4': withAudio('white', 1), 'main.mp4': withAudio('red', 2) },
        ['v1'],
        [['v1', 'early.mp4', -1, 0], ['v1', 'main.mp4', 0, 2]],
        { delivery: { outputKind: 'video', audio: { enabled: true } }, keepOutput: true },
    );
    assert.equal(lumas.length, 60);
    assert.ok(lumas.every((luma) => near(luma, RED)), 'only the main clip is drawn');
    let info = '';
    try { execFileSync(ffmpegStatic, ['-hide_banner', '-i', out], { stdio: 'pipe' }); } catch (error) { info = String(error.stderr || ''); }
    assert.match(info, /Audio:/);
});

test('export classic: a clip that crosses 0 s shows the part after 0 s (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const lumas = await renderLumas({ 'rb.mp4': redThenBlueSecond }, ['v1'], [['v1', 'rb.mp4', -1, 1]], {});
    assert.equal(lumas.length, 30);
    assert.ok(lumas.every((luma) => near(luma, BLUE)), `lumas ${lumas.slice(0, 3)}`);
});

test('export classic: a clip with one source frame left holds it instead of black (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const lumas = await renderLumas({ 'r60.mp4': solid('red', 60, 60) }, ['v1'], [['v1', 'r60.mp4', 0, 1, 0.98]], { fps: 24 });
    assert.equal(lumas.length, 24);
    assert.ok(lumas.every((luma) => near(luma, RED)), `lumas ${lumas}`);
});

test('export delivery: a short range keeps a clip that is on its frame (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const lumas = await renderLumas(
        { 'r.mp4': solid('red', 10, 20), 'w.mp4': solid('white', 10, 2) },
        ['v1', 'v2'],
        // At 10 fps the 0.96–1.01 s clip is frame 10, which the 1.03–1.13 s range asks for.
        [['v1', 'r.mp4', 0, 2], ['v2', 'w.mp4', 0.96, 1.01]],
        { fps: 10, delivery: { outputKind: 'video', audio: { enabled: false }, range: { start: 1.03, end: 1.13 } } },
    );
    assert.equal(lumas.length, 1);
    assert.ok(near(lumas[0], WHITE), `luma ${lumas[0]}`);
});

test('export delivery: the full range keeps a last clip shorter than a frame, like the classic export (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const media = { 'r.mp4': solid('red', 10, 10), 'w.mp4': solid('white', 10, 1) };
    const clips = [['v1', 'r.mp4', 0, 0.96], ['v1', 'w.mp4', 0.96, 1.01]];
    const classic = await renderLumas(media, ['v1'], clips, { fps: 10 });
    const full = await renderLumas(media, ['v1'], clips, { fps: 10, delivery: { outputKind: 'video', audio: { enabled: false } } });
    assert.equal(classic.length, 11);
    assert.equal(full.length, 11);
    assert.ok(near(full[10], WHITE), `luma ${full[10]}`);
});

test('export delivery: audio of a clip at the range edge is kept without a picture frame there (review)', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
    fixtures.push(dir);
    fs.mkdirSync(path.join(dir, 'media'));
    withAudio('red', 2)(dir, 'talk.mp4');
    makeClip(dir, 'quiet.mp4', 'blue', 30, 60);
    const project = {
        mediaItems: [
            { id: 'talk', name: 'Talk', type: 'video', url: '', path: 'media/talk.mp4' },
            { id: 'quiet', name: 'Quiet', type: 'video', url: '', path: 'media/quiet.mp4' },
        ],
        timelineTracks: [{ id: 'v1', type: 'video', name: 'V1' }],
        timelineClips: [
            { id: 'a', mediaId: 'talk', trackId: 'v1', start: 0, end: 1.015, duration: 1.015, speed: 1, sourceIn: 0, sourceOut: 1.015, effect: null },
            { id: 'b', mediaId: 'quiet', trackId: 'v1', start: 1.015, end: 2, duration: 0.985, speed: 1, sourceIn: 0, sourceOut: 0.985, effect: null },
        ],
    };
    // 14 ms of the first clip's audio are in the range; its picture ends on frame 30, before it.
    const out = await renderTimeline(dir, project, {
        width: 160, height: 90, fps: 30, bitrateKbps: 800, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'edge.mp4',
        delivery: { outputKind: 'audio', audio: { enabled: true }, range: { start: 1.001, end: 2 } },
    }, () => {});
    assert.ok(fs.existsSync(out));
});

// Found by the handoff suite (#101): at 23.976 and 29.97 a clip at twice its speed was a picture ahead, and a trim
// written with five decimals could lose its first picture. Every picture here has its own light.
// The last two count their pictures in whole frames (time base 1/30) and in milliseconds.
for (const [rate, fps, ...clock] of [['24000/1001', 23.976], ['30000/1001', 29.97], ['30', 30], ['30', 30, '-video_track_timescale', '30'], ['24', 24, '-f', 'matroska']]) {
    test(`export: a trimmed clip at 1x and 2x shows the pictures the player shows (${[fps, ...clock].join(' ')})`, { skip: !hasFfmpeg, timeout: 120000 }, async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
        fixtures.push(dir);
        fs.mkdirSync(path.join(dir, 'media'));
        run(['-f', 'lavfi', '-i', `color=s=160x90:r=${rate},format=yuv420p,geq=lum='20+3*N':cb=128:cr=128`, '-frames:v', '70', '-c:v', 'libx264', '-crf', '8', ...clock, path.join(dir, 'media', 'steps.mp4')]);
        const [num, den = 1] = rate.split('/').map(Number);
        const first = clock.includes('30') ? 0 : 14;
        const t = (frames) => Number(((frames * den) / num).toFixed(6));
        const clip = (id, start, end, first, speed) => ({ id, mediaId: 'm', trackId: 'v', start: t(start), end: t(end), duration: t(end - start), speed, sourceIn: t(first), sourceOut: t(first + (end - start) * speed), effect: null });
        const out = await renderTimeline(dir, {
            mediaItems: [{ id: 'm', name: 'm', type: 'video', url: '', path: 'media/steps.mp4' }], timelineTracks: [{ id: 'v', type: 'video', name: 'V1' }],
            timelineClips: [clip('one', 0, 25, first, 1), clip('two', 25, 45, 21, 2)],
        }, { width: 160, height: 90, fps, bitrateKbps: 4000, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'steps-out.mp4' }, () => {});
        const pictures = frameLumas(out).map((luma) => Math.round((luma - 20) / 3));
        assert.deepEqual(pictures, Array.from({ length: 45 }, (_, frame) => (frame < 25 ? first + frame : 21 + (frame - 25) * 2)));
    });
}

test('export: a speed ramp that stays at 1x repeats and loses no picture', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
    fixtures.push(dir);
    fs.mkdirSync(path.join(dir, 'media'));
    run(['-f', 'lavfi', '-i', "color=s=160x90:r=24,format=yuv420p,geq=lum='20+3*N':cb=128:cr=128", '-frames:v', '60', '-c:v', 'libx264', '-crf', '8', path.join(dir, 'media', 'steps.mp4')]);
    const out = await renderTimeline(dir, {
        mediaItems: [{ id: 'm', name: 'm', type: 'video', url: '', path: 'media/steps.mp4' }], timelineTracks: [{ id: 'v', type: 'video', name: 'V1' }],
        timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v', start: 0, end: 2, duration: 2, speed: 1, sourceIn: 0, sourceOut: 2, effect: null, speedRamp: { points: [{ source: 0, speed: 1 }, { source: 2, speed: 1 }], audio: 'mute', fit: 'keep' } }],
    }, { width: 160, height: 90, fps: 24, bitrateKbps: 4000, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'ramp-out.mp4' }, () => {});
    assert.deepEqual(frameLumas(out).map((luma) => Math.round((luma - 20) / 3)), Array.from({ length: 48 }, (_, frame) => frame));
});

test('export: a cut inside a picture starts with that picture, at any rate', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
    fixtures.push(dir);
    fs.mkdirSync(path.join(dir, 'media'));
    run(['-f', 'lavfi', '-i', "color=s=160x90:r=24,format=yuv420p,geq=lum='20+3*N':cb=128:cr=128", '-frames:v', '60', '-c:v', 'libx264', '-crf', '8', path.join(dir, 'media', 'steps.mp4')]);
    for (const [name, sourceIn, speed, speedRamp] of [['plain', 1 / 30, 1], ['slow', 1.02, 0.5], ['ramp', 1.02, 1, { points: [{ source: 0, speed: 1 }, { source: 1, speed: 1 }], audio: 'mute', fit: 'keep' }]]) {
        const out = await renderTimeline(dir, {
            mediaItems: [{ id: 'm', name: 'm', type: 'video', url: '', path: 'media/steps.mp4' }], timelineTracks: [{ id: 'v', type: 'video', name: 'V1' }],
            timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v', start: 0, end: 1, duration: 1, speed, sourceIn, sourceOut: sourceIn + speed, effect: null, ...(speedRamp ? { speedRamp } : {}) }],
        }, { width: 160, height: 90, fps: 30, bitrateKbps: 4000, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: `${name}.mp4` }, () => {});
        const wanted = Array.from({ length: 30 }, (_, frame) => Math.floor((sourceIn + (frame / 30) * speed + 0.001) * 24));
        assert.deepEqual(frameLumas(out).map((luma) => Math.round((luma - 20) / 3)), wanted, name);
    }
});

test('export: a cut shorter than a picture still shows it, in a file that counts whole pictures', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avpe-cuts-'));
    fixtures.push(dir);
    fs.mkdirSync(path.join(dir, 'media'));
    run(['-f', 'lavfi', '-i', "color=s=160x90:r=30,format=yuv420p,geq=lum='20+3*N':cb=128:cr=128", '-frames:v', '60', '-c:v', 'libx264', '-crf', '8', '-video_track_timescale', '30', path.join(dir, 'media', 'steps.mp4')]);
    const out = await renderTimeline(dir, {
        mediaItems: [{ id: 'm', name: 'm', type: 'video', url: '', path: 'media/steps.mp4' }], timelineTracks: [{ id: 'v', type: 'video', name: 'V1' }],
        timelineClips: [{ id: 'c', mediaId: 'm', trackId: 'v', start: 0, end: 0.1, duration: 0.1, speed: 0.1, sourceIn: 1, sourceOut: 1.01, effect: null }],
    }, { width: 160, height: 90, fps: 30, bitrateKbps: 4000, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'short.mp4' }, () => {});
    assert.deepEqual(frameLumas(out).map((luma) => Math.round((luma - 20) / 3)), [30, 30, 30]);
});
