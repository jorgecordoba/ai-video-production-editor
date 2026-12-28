/**
 * What DaVinci Resolve and other editors would find in our exports, checked without Resolve (#101). One film at five
 * rates goes out as FCPXML, OTIO and MP4. The first two are read by Apple's DTD and the official OTIO library, the third
 * is taken apart picture by picture; all have to show the same. With `--server`, the local server makes them, over HTTP (#117).
 * Needs ffprobe and `npm run test:handoff:tools`, once.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { BARS, BEEPS, PICTURES, RATES } from '../fixtures/same-film.mjs';
import { networkAttempts, testNetworkEnv } from '../support/test-network.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const tools = join(root, '.venv-handoff');
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const big = { maxBuffer: 256 * 1024 * 1024 };

if (!existsSync(join(tools, 'FCPXMLv1_10.dtd'))) {
  console.error('First: npm run test:handoff:tools');
  process.exit(1);
}

/** The number drawn in every picture of a video: 0 is black. */
const numbersIn = async (file) => {
  const { stdout } = await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-vf', `scale=${BARS}:1:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { ...big, encoding: 'buffer' });
  return Array.from({ length: stdout.length / BARS }, (_, picture) => stdout.subarray(picture * BARS, (picture + 1) * BARS).reduce((sum, light, bar) => sum + (light > 125 ? 2 ** bar : 0), 0));
};
/** When a tone starts, in seconds. */
const startsOf = async (file, tone) => {
  const { stdout } = await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:a:0', '-af', `bandpass=f=${tone}:width_type=h:w=300,bandpass=f=${tone}:width_type=h:w=300`, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { ...big, encoding: 'buffer' });
  const wave = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
  const starts = [];
  let last = -Infinity;
  wave.forEach((value, index) => { if (Math.abs(value) > 0.05) { if (index - last > 4800) starts.push(index / 48000); last = index; } });
  return starts;
};
const probe = async (file) => JSON.parse((await run('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file], big)).stdout);

/** "30000/1001" as a number. */
const fraction = (text) => { const [num, den = 1] = text.split('/').map(Number); return num / den; };
const checks = [];
const check = (name, what) => { checks.push(name); return what; };

/** The film as an export tells it: the number of the picture on top at each frame. */
const picturesOf = (cut, idOf) => Array.from({ length: cut.frames }, (_, frame) => {
  const [top] = cut.clips.filter((clip) => clip.kind !== 'sound' && clip.at <= frame && frame < clip.at + clip.frames).sort((a, b) => b.lane - a.lane);
  if (!top) return 0;
  const picture = top.kind === 'still' ? 0 : Math.floor((top.source + ((frame - top.at) * top.speed) / cut.rate) * cut.rate + 1e-3);
  return PICTURES[idOf(top.file)] * 256 + picture;
});

const checkRate = async (film, read) => {
  const { rate, folder, files, sequences } = film;
  const exact = fraction(RATES[rate]);
  const idByPath = Object.fromEntries(Object.entries(files).map(([id, name]) => [`media/${name}`, id]));
  const real = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([id, name]) => [id, await probe(join(folder, 'media', name))])));
  /** The second a file starts at by its own timecode, which counts whole frames. */
  const timecodes = Object.fromEntries(Object.entries(real).map(([id, { streams, format }]) => {
    const written = [format, ...streams].map(({ tags }) => tags?.timecode).find(Boolean);
    const [hours, minutes, seconds, frames] = (written ?? '0:0:0:0').split(/[:;]/).map(Number);
    return [id, ((hours * 3600 + minutes * 60 + seconds) * Math.round(exact) + frames) / exact];
  }));
  assert.ok(timecodes.c > 35_000, `${rate}: the fixture lost its timecode`);
  const told = {};
  for (const { cut, host, kind, file } of film.exports) {
    const label = `${rate} ${cut} ${kind} ${host}`;
    const made = read[file];
    const sequence = sequences[cut];
    const base = film.hosts[host] ? new URL(`file://${film.hosts[host].replace(/^\\\\/, '').replace(/\\/g, '/').replace(/^(?=[A-Z]:)/, '/')}`).href.replace(/%20/g, ' ') : `file://${folder}`;
    const idOf = (address) => {
      const start = `${decodeURI(base.replace(/%(?![0-9A-F]{2})/gi, '%25')).replace(/%23/g, '#')}/`;
      assert.ok(address.startsWith(start), `${label}: ${address} is not in ${start}`);
      const path = address.slice(start.length);
      assert.ok(existsSync(join(folder, path)), `${label}: ${path} does not exist`);
      return idByPath[path];
    };
    assert.ok(Math.abs(made.rate - exact) < 1e-9, `${label}: ${made.rate} frames per second`);
    assert.equal(made.frames, sequence.duration, `${label}: length`);
    assert.deepEqual(made.markers, sequence.markers.map(({ frame, name }) => [frame, name]), `${label}: markers`);
    const all = [...sequence.video, ...sequence.audio].flatMap((track) => track.clips);
    const clips = made.clips.filter((clip) => !clip.copy);
    assert.equal(clips.length, all.length, `${label}: clips`);
    for (const clip of made.clips) {
      const id = idOf(clip.file);
      const { url } = clip;
      assert.ok(new URL(url).href === url && !/[#?]|%(?![0-9A-F]{2})/i.test(url), `${label}: ${url} is not a whole address`);
      if (clip.kind === 'still') continue;
      assert.ok(Math.abs(clip.begins - timecodes[id]) < 1e-3, `${label}: ${clip.name} starts at ${clip.begins} s, its file at ${timecodes[id]} s`);
      const seconds = Number(real[id].streams.find(({ codec_type: type }) => type === (id in PICTURES ? 'video' : 'audio')).duration);
      assert.ok(Math.abs(clip.media - seconds) <= 1.01 / exact, `${label}: ${clip.name} says ${clip.media} s, ffprobe ${seconds} s`);
    }
    const key = ({ at, frames, file: address, source, speed, kind: type }) => JSON.stringify([at, frames, idOf(address), Math.round(source * exact * 100) / 100, Math.round(speed * 1000) / 1000, type]);
    told[label] = { pictures: picturesOf(made, idOf), clips: clips.map(key).sort() };
    if (kind === 'otio') {
      // Editors take the sound of a video from its own track: every one that has sound is there, at the same place.
      const place = ({ at, frames, file: address, source, speed }) => JSON.stringify([idOf(address), at, frames, Math.round(source * 1e4), speed]);
      const heard = made.clips.filter((clip) => clip.kind === 'picture' && real[idOf(clip.file)].streams.some(({ codec_type: type }) => type === 'audio'));
      assert.ok(heard.length, `${label}: the fixture has no video with sound`);
      assert.deepEqual(made.clips.filter((clip) => clip.copy).map(place).sort(), heard.map(place).sort(), `${label}: the sound of its videos`);
    }
    check(label);
  }
  assert.deepEqual(sequences.rough.video[0].clips.map(({ path }) => idByPath[path]), ['c', 'a', 'b'], `${rate}: the order of the shots`);
  const reference = told[`${rate} timeline fcpxml here`];
  for (const [name, { pictures, clips }] of Object.entries(told)) {
    if (name.includes(' rough ')) {
      assert.deepEqual({ pictures, clips }, told[`${rate} rough fcpxml here`], `${name}: differs from the FCPXML`);
      const [first] = sequences.rough.video[0].clips;
      assert.deepEqual([pictures[0], pictures[first.duration]].map((number) => number >> 8), [PICTURES.c, PICTURES.a], `${name}: the order of the shots`);
      continue;
    }
    assert.deepEqual(clips, reference.clips, `${name}: its clips differ from the FCPXML`);
    assert.deepEqual(pictures, reference.pictures, `${name}: its pictures differ from the FCPXML`);
  }

  const { streams, format } = await probe(film.mp4);
  const video = streams.find(({ codec_type: type }) => type === 'video');
  assert.deepEqual([video.r_frame_rate, Number(video.nb_read_frames)], [RATES[rate].includes('/') ? RATES[rate] : `${rate}/1`, film.frames], `${rate} mp4: rate and frames`);
  assert.ok(Math.abs(Number(format.duration) - film.frames / exact) < 0.05, `${rate} mp4: ${format.duration} s`);
  const shown = await numbersIn(film.mp4);
  const wrong = shown.flatMap((number, frame) => (number === reference.pictures[frame] ? [] : [`${frame}: ${number >> 8}/${number & 255}, not ${reference.pictures[frame] >> 8}/${reference.pictures[frame] & 255}`]));
  assert.deepEqual(wrong, [], `${rate} mp4: pictures that are not those of the FCPXML`);
  assert.deepEqual(shown, film.pictures, `${rate}: pictures that are not those of the project`);
  check(`${rate} mp4 pictures`);

  const late = Number(streams.find(({ codec_type: type }) => type === 'audio').start_time) - Number(video.start_time);
  assert.ok(Math.abs(late) < 0.5 / exact, `${rate} mp4: its sound starts ${late} s after its picture`);
  for (const [id, { tone, at }] of Object.entries(BEEPS)) {
    const wanted = [...sequences.timeline.video, ...sequences.timeline.audio].flatMap(({ clips }) => clips).filter((clip) => idByPath[clip.path] === id)
      .map((clip) => (clip.start - clip.sourceIn) / exact + at).sort((a, b) => a - b);
    const heard = await startsOf(film.mp4, tone);
    assert.equal(heard.length, wanted.length, `${rate} mp4: ${id} is heard ${heard.length} times`);
    heard.forEach((second, index) => assert.ok(Math.abs(second - wanted[index]) < 0.5 / exact, `${rate} mp4: ${id} at ${second.toFixed(3)} s, not ${wanted[index].toFixed(3)} s`));
  }
  check(`${rate} mp4 sound`);
};

const by = process.argv.includes('--server') ? ['server'] : [];
const work = mkdtempSync(join(tmpdir(), 'studio-handoff-'));
const env = testNetworkEnv();
let failed = false;
try {
  const rates = Object.keys(RATES);
  // The app's own part is stopped from using the network, as the tests are. Python and ffprobe only read what it made.
  for (let at = 0; at < rates.length; at += 2) await Promise.all(rates.slice(at, at + 2).map((rate) => run(process.execPath, ['--no-warnings', join(here, 'make.mjs'), work, rate, ...by], { ...big, cwd: root, env })));
  const films = rates.map((rate) => JSON.parse(readFileSync(join(work, `film-${rate}.json`), 'utf8')));
  const { stdout } = await run(join(tools, 'bin', 'python'), ['-I', join(here, 'read.py'), join(tools, 'FCPXMLv1_10.dtd'), ...films.flatMap((film) => film.exports.map(({ file }) => file))], big);
  const read = JSON.parse(stdout);
  for (const film of films) {
    try { await checkRate(film, read); console.log(`ok - ${film.rate} frames per second`); } catch (error) { failed = true; console.error(`not ok - ${film.rate} frames per second\n${error.message}`); }
  }
  console.log(`${checks.length} exports and renders checked`);
} catch (error) {
  failed = true;
  console.error(error.stderr || error);
} finally {
  const attempts = networkAttempts(env);
  if (attempts.length) { failed = true; console.error(`Tried to use the network:\n${attempts.join('\n')}`); }
  if (process.env.KEEP_FIXTURES) console.log(work); else rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
