// What a media file says of itself (#99).
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const ffmpeg = require('ffmpeg-static');
const { parseMediaFacts, pictureLength, readMediaFacts } = require('./media-facts');

test('real files: length to the frame, rate, size, sound and timecode', async () => {
  const work = mkdtempSync(join(tmpdir(), 'avpe-facts-'));
  const make = (name, ...args) => { execFileSync(ffmpeg, ['-v', 'error', '-y', ...args, join(work, name)]); return readMediaFacts(ffmpeg, join(work, name)); };
  try {
    const picture = (rate, size = '320x180') => ['-f', 'lavfi', '-i', `color=s=${size}:r=${rate}`];
    const [ntsc, film, sound, still, noFile] = await Promise.all([
      make('ntsc é.mp4', ...picture('30000/1001'), '-frames:v', '47'),
      make('film.mov', ...picture('24000/1001', '180x320'), '-f', 'lavfi', '-i', 'sine=r=48000', '-frames:v', '25', '-shortest', '-timecode', '01:00:00:00'),
      make('s.wav', '-f', 'lavfi', '-i', 'sine=r=44100:d=1.5'),
      make('i.png', ...picture(25, '64x48'), '-frames:v', '1'),
      readMediaFacts(ffmpeg, join(work, 'none.mp4')),
    ]);
    assert.deepEqual(ntsc, { duration: 47 * 1001 / 30000, hasAudio: false, width: 320, height: 180, fps: 30000 / 1001 });
    assert.deepEqual([film.fps, film.width, film.height, film.hasAudio, film.audioRate, film.audioChannels, film.timecode], [24000 / 1001, 180, 320, true, 48000, 1, '01:00:00:00']);
    assert.ok(Math.abs(film.duration - 25 * 1001 / 24000) < 0.03, String(film.duration));
    assert.deepEqual(sound, { duration: 1.5, hasAudio: true, audioRate: 44100, audioChannels: 1 });
    assert.deepEqual([still.width, still.height, still.hasAudio], [64, 48, false]);
    assert.deepEqual(noFile, { duration: null, hasAudio: false });
    // A sound that outlasts the picture is not part of it.
    const long = await make('long.mp4', '-f', 'lavfi', '-i', 'color=s=320x180:r=24:d=1', '-f', 'lavfi', '-i', 'sine=r=48000:d=2', '-map', '0:v', '-map', '1:a', '-map', '1:a');
    assert.deepEqual([long.pictureDuration, long.audioStreams], [1, 2]);
    assert.ok(long.duration > 1.9);
    assert.equal(film.pictureDuration, undefined);
    // WebM keeps no average rate in some files; a name with a colon is not a protocol.
    assert.equal((await make('a:b.webm', ...picture(25), '-frames:v', '25')).fps, 25);
    // A comment that looks like what ffmpeg says is not believed.
    const comment = '\n  Duration: 09:00:00.00, x\n  Stream #0:0: Video: h264, 8888x9999, 12 fps\n  Stream #0:1: Audio: aac, 999999999 Hz, 99 channels';
    assert.deepEqual(await make('fake.mp4', ...picture(24), '-frames:v', '24', '-metadata', `comment=${comment}`, '-metadata', `title=${comment}`), { duration: 1, hasAudio: false, width: 320, height: 180, fps: 24 });
    // A list is not followed, whether it names an address or another file.
    execFileSync(ffmpeg, ['-v', 'error', '-y', ...picture(24), '-frames:v', '5', join(work, 'x.ts')]);
    writeFileSync(join(work, 'near.m3u8'), '#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\nx.ts\n#EXT-X-ENDLIST\n');
    assert.deepEqual(await readMediaFacts(ffmpeg, join(work, 'near.m3u8')), { duration: null, hasAudio: false });
    writeFileSync(join(work, 'list.m3u8'), '#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\nhttp://127.0.0.1:9/x.ts\n#EXT-X-ENDLIST\n');
    assert.equal((await readMediaFacts(ffmpeg, join(work, 'list.m3u8'))).width, undefined);
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('a picture at a changing rate is as long as its times say, not as its count', () => {
  const lines = [...Array(60).keys()].map((n) => [n * 1000 / 60, 1000 / 60]).concat([...Array(60).keys()].map((n) => [1000 + n * 1000 / 15, 1000 / 15]));
  const listed = `#tb 0: 1/1000\n${lines.map(([shown, lasts]) => `0, ${Math.round(shown)}, ${String(Math.round(shown)).padStart(10)}, ${Math.round(lasts)}, 100, 0x0`).join('\n')}`;
  assert.ok(Math.abs(pictureLength(listed, 60) - 5) < 0.01, String(pictureLength(listed, 60)));
  assert.equal(pictureLength('', 24), 0);
});

test('a turned phone video, cover art and a length nobody wrote', () => {
  const phone = parseMediaFacts('  Duration: 00:00:02.00, start\n  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080 [SAR 1:1 DAR 16:9], 1205 kb/s, 29.97 fps, 90k tbn (default)\n    Side data:\n      displaymatrix: rotation of -90.00 degrees\n  Stream #0:1: Audio: aac (LC), 48000 Hz, stereo, fltp');
  assert.deepEqual([phone.width, phone.height, phone.fps, phone.audioChannels], [1080, 1920, 30000 / 1001, 2]);
  assert.ok(Math.abs(phone.duration - 2.002) < 0.0001, 'two hundredths off is the frame it ends with');
  const song = parseMediaFacts('  Duration: 00:03:00.05, start\n  Stream #0:0: Audio: mp3, 44100 Hz, stereo\n  Stream #0:1: Video: mjpeg, yuvj420p, 600x600, 90k tbr (attached pic)');
  assert.deepEqual([song.duration, song.width, song.fps], [180.05, undefined, undefined]);
  assert.equal(parseMediaFacts('  Duration: N/A, bitrate: N/A').duration, null);
});

test('a name with a pattern does not open the numbered pictures beside it (#271)', async () => {
  const work = mkdtempSync(join(tmpdir(), 'avpe-facts-'));
  try {
    for (const name of ['x0.png', 'x1.png']) execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=64x48', '-frames:v', '1', join(work, name)]);
    writeFileSync(join(work, 'x%d.png'), 'not a picture');
    assert.equal((await readMediaFacts(ffmpeg, join(work, 'x%d.png'))).width, undefined);
    assert.equal((await readMediaFacts(ffmpeg, join(work, 'x1.png'))).width, 64);
  } finally { rmSync(work, { recursive: true, force: true }); }
});
