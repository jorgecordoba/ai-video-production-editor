// FCPXML 1.10 (#99). That it follows Apple's DTD is checked with the whole handoff (#101).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFcpxml, timecodeStart } from './fcpxmlExport.ts';
import { sequenceFromShots, sequenceFromTimeline, sequenceRate, type MediaFacts, type SequenceSources } from './sequence.ts';
import { clipFileUrl, desktopSequenceSources } from './sequenceSources.ts';
import { projectFileUrl } from './fileUrl.ts';

const FOLDER = '/films/Mañana #1';
const VIDEO: MediaFacts = { exists: true, duration: 10, width: 1280, height: 720, fps: 24, hasAudio: true };
const FACTS: Record<string, MediaFacts> = {
  'media/a.mp4': VIDEO, 'media/b & c.mp4': { ...VIDEO, hasAudio: false, fps: 30 },
  'media/ñ.png': { exists: true, duration: null, width: 800, height: 600 }, 'media/s.wav': { exists: true, duration: 60, hasAudio: true, audioChannels: 1, audioRate: 44100 },
};
const sources: SequenceSources = { ...desktopSequenceSources(FOLDER), look: async ({ path }) => FACTS[path!] ?? { exists: false, duration: null } };
const track = (id: string) => ({ id, type: id.startsWith('a') ? 'audio' : 'video', isLocked: false, isMuted: false }) as any;
const clip = (id: string, trackId: string, mediaId: string, start: number, end: number, more = {}) => ({ id, trackId, mediaId, start, end, duration: end - start, speed: 1, effect: null, ...more }) as any;
const item = (id: string, type: string, path: string) => ({ id, name: `${id} <1>`, type, url: projectFileUrl(FOLDER, path), source: 'generated' }) as any;
const timeline = (timelineClips: any[], more: any = {}) => ({
  projectName: 'Tom & Ana', fps: 24, width: 1920, height: 1080, timelineClips, timelineTracks: ['v1', 'a1', 'v2', 'v3', 'a2', 'a3'].map(track),
  mediaItems: [item('a', 'video', 'media/a.mp4'), item('b', 'video', 'media/b & c.mp4'), item('i', 'image', 'media/ñ.png'), item('s', 'audio', 'media/s.wav')], ...more,
});
const xmlOf = async (input: any, host?: string) => buildFcpxml(await sequenceFromTimeline(input, sources), clipFileUrl(FOLDER, host));
/** The line of a clip or a gap, by its name. */
const line = (xml: string, name: string, nth = 0) => xml.split('\n').filter((entry) => entry.includes(`name="${name}`) && !entry.includes('<asset ')).at(nth)!.trim();

test('assets name their file in media-rep, with what the file is', async () => {
  const xml = await xmlOf(timeline([clip('1', 'v1', 'a', 0, 2), clip('2', 'v1', 'a', 2, 3), clip('3', 'v1', 'b', 3, 4), clip('4', 'v1', 'i', 4, 5), clip('5', 'a1', 's', 0, 5)]));
  assert.equal(xml.match(/<asset /g)!.length, 4, 'a file used twice is one asset');
  assert.doesNotMatch(xml, /<asset [^>]*\bsrc=/);
  assert.match(xml, /<media-rep kind="original-media" src="file:\/\/\/films\/Ma%C3%B1ana%20%231\/media\/b%20&amp;%20c\.mp4"\/>/);
  assert.match(xml, /<asset id="r3" name="a &lt;1&gt;" start="0s" duration="10s" hasVideo="1" format="r2" videoSources="1" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">/);
  assert.match(xml, /<format id="r2" frameDuration="1\/24s" width="1280" height="720"\/>/);
  assert.match(xml, /<asset id="r5" name="b &lt;1&gt;" start="0s" duration="10s" hasVideo="1" format="r4" videoSources="1">/, 'a silent file has no sound');
  assert.match(xml, /name="FFVideoFormatRateUndefined" width="800" height="600"/);
  assert.match(xml, /<asset [^>]*name="s &lt;1&gt;" start="0s" duration="60s" hasAudio="1" audioSources="1" audioChannels="1" audioRate="44100">/);
  assert.match(xml, /<project name="Tom &amp; Ana">/);
  // A clip at another rate keeps its speed.
  assert.match(xml, /<conform-rate scaleEnabled="0" srcFrameRate="30"\/>/);
});

test('times are exact fractions at every rate', async () => {
  const at = async (fps: number, end: number) => line(await xmlOf(timeline([clip('1', 'v1', 'a', 0, end)], { fps })), 'a');
  assert.match(await at(23.976, 1001 / 24000 * 100), /duration="1001\/240s"/);
  assert.match(await at(29.97, 1001 / 30000 * 7), /duration="7007\/30000s"/);
  assert.match(await at(25, 1.24), /duration="31\/25s"/);
  assert.match(await xmlOf(timeline([clip('1', 'v1', 'a', 0, 1)], { fps: 29.97 })), /frameDuration="1001\/30000s" width="1920"/);
  assert.match(await xmlOf(timeline([clip('1', 'v1', 'a', 0, 1)], { fps: 23.976 })), /frameDuration="1001\/24000s" width="1920"/);
});

test('only the lowest track is the storyline; the others hang from it on lanes of their own', async () => {
  const xml = await xmlOf(timeline([
    clip('main', 'v1', 'a', 1, 3, { sourceIn: 2 }), clip('over', 'v2', 'i', 1.5, 2), clip('top', 'v3', 'b', 3.5, 4),
    clip('voice', 'a1', 's', 0, 4), clip('bell', 'a2', 's', 2, 3, { sourceIn: 5, volume: 0.5 }), clip('air', 'a3', 's', 0.5, 1),
  ], { markers: undefined }));
  const spine = xml.slice(xml.indexOf('<spine>'), xml.indexOf('</spine>'));
  const inSpine = spine.split('\n').filter((entry) => /^ {12}<[a-z]/.test(entry)).map((entry) => entry.trim());
  assert.deepEqual(inSpine.map((entry) => [entry.match(/^<([\w-]+)/)![1], entry.match(/offset="([^"]+)"/)![1], entry.match(/duration="([^"]+)"/)![1]]), [['gap', '0s', '1s'], ['asset-clip', '1s', '2s'], ['gap', '3s', '1s']]);
  assert.match(line(xml, 'a &lt;'), /start="2s"/);
  // Inside the clip that starts at 2 s of its file, half a second later is 2.5 s.
  assert.match(line(xml, 'i &lt;'), /<video ref="r\d+" lane="1" offset="5\/2s" name="i &lt;1&gt;" start="0s" duration="1\/2s"/);
  assert.match(line(xml, 'b &lt;'), /lane="2" offset="1\/2s"/);
  assert.deepEqual([0, 1, 2].map((nth) => line(xml, 's &lt;', nth).match(/lane="(-\d)" offset="([^"]+)"/)!.slice(1)), [['-1', '0s'], ['-3', '1/2s'], ['-2', '3s']]);
  assert.match(xml, /<adjust-volume amount="-6\.02dB"\/>/);
});

test('a film of only sounds hangs from an empty storyline', async () => {
  const xml = await xmlOf(timeline([clip('voice', 'a1', 's', 1, 4)]));
  assert.match(xml, /<gap name="Gap" offset="0s" start="0s" duration="4s">\s+<asset-clip ref="r2" lane="-1" offset="1s"/);
});

test('speed is a time map, and markers sit where the clip under them says', async () => {
  const xml = await xmlOf(timeline([clip('1', 'v1', 'a', 1, 3, { speed: 2, sourceIn: 4 })], { markers: [{ time: 0.5, name: 'In' }, { time: 2, name: 'Mid "x"', duration: 0.5, comment: 'look\nhere' }] }));
  assert.match(xml, /<timept time="0s" value="0s" interp="linear"\/>\s+<timept time="5s" value="10s" interp="linear"\/>/);
  assert.match(line(xml, 'a &lt;'), /start="2s" duration="2s"/);
  assert.match(xml, /<marker start="1\/2s" duration="1\/24s" value="In"\/>/);
  assert.match(xml, /<marker start="3s" duration="1\/2s" value="Mid &quot;x&quot;" note="look here"\/>/);
});

test('a retimed clip keeps its first picture and its exact speed', async () => {
  // 1.5x from an odd frame, 4x of a few frames, and a file with timecode: the line through both points says it all.
  const seconds = (text: string) => { const [n, d = '1'] = text.replace('s', '').split('/'); return Number(n) / Number(d); };
  for (const [speed, sourceIn, duration, timecode] of [[1.5, 5 / 24, 1.25, undefined], [4, 1 / 24, 0.25, undefined], [2, 2, 2, '01:00:00:00'], [0.3, 7 / 24, 1, undefined]] as const) {
    const facts = { ...sources, look: async () => ({ ...VIDEO, timecode }) };
    const xml = buildFcpxml(await sequenceFromTimeline(timeline([clip('1', 'v1', 'a', 1, 1 + duration, { speed, sourceIn })]), facts), clipFileUrl(FOLDER));
    const [from, to] = [...xml.matchAll(/<timept time="([^"]+)" value="([^"]+)"/g)].map((point) => [seconds(point[1]), seconds(point[2])]);
    const start = seconds(line(xml, 'a &lt;').match(/start="([^"]+)"/)![1]);
    const pace = (to[1] - from[1]) / (to[0] - from[0]);
    assert.equal(from[0], 0);
    assert.ok(Math.abs(pace - speed) < 0.001, `${pace} for ${speed}`);
    assert.ok(Math.abs(from[1] + start * pace - (timecode ? 3600 : 0) - sourceIn) < 0.001, 'the picture at its start');
    assert.ok(Math.abs(start * 24 - Math.round(start * 24)) < 1e-6 && to[0] >= start + duration - 1e-6);
  }
});

test('the map of a retimed clip does not go past its file', async () => {
  const facts = { ...sources, look: async () => ({ ...VIDEO, duration: 25 / 24 }) };
  const xml = buildFcpxml(await sequenceFromTimeline(timeline([clip('1', 'v1', 'a', 0, 13 / 24, { speed: 2 })]), facts), clipFileUrl(FOLDER));
  assert.deepEqual([...xml.matchAll(/<timept time="([^"]+)" value="([^"]+)"/g)].map(([, at, value]) => [at, value]), [['0s', '0s'], ['1/2s', '1s'], ['13/24s', '25/24s']]);
  // At another rate its end is not a frame of the sequence.
  const other = buildFcpxml(await sequenceFromTimeline(timeline([clip('1', 'v1', 'a', 0, 13 / 24, { speed: 2 })]), { ...sources, look: async () => ({ ...VIDEO, fps: 25, duration: 27 / 25 }) }), clipFileUrl(FOLDER));
  assert.match(other, /<asset [^>]*duration="27\/25s"/);
  assert.match(other, /<timept time="13\/24s" value="27\/25s"/);
});

test('a file is as long as it says, in its own frames; a clip that reads its last part is not cut', async () => {
  const facts = { ...sources, look: async () => ({ ...VIDEO, fps: 30000 / 1001, duration: 150 * 1001 / 30000, audioStreams: 2, timecode: '01:00:00;00' }) };
  const xmlFor = async (end: number) => buildFcpxml(await sequenceFromTimeline(timeline([clip('1', 'v1', 'a', 0, end)]), facts), clipFileUrl(FOLDER));
  const xml = await xmlFor(4);
  assert.match(xml, /<asset [^>]*duration="1001\/200s"[^>]* audioSources="2"/);
  assert.match(line(xml, 'a &lt;'), /tcFormat="DF"/);
  assert.doesNotMatch(line(xml, 'a &lt;'), / format=/, 'its times are frames of the sequence');
  assert.match(await xmlFor(121 / 24), /<asset [^>]*duration="121\/24s"/);
});

test('the timecode of a camera file is where its frames start', () => {
  const seconds = ({ n, d }: { n: number; d: number }) => n / d;
  assert.equal(seconds(timecodeStart('01:00:00:12', sequenceRate(24))), 3600.5);
  assert.deepEqual(timecodeStart(undefined, sequenceRate(24)), { n: 0, d: 1 });
  // An hour of drop-frame timecode is an hour of clock: 107892 frames.
  assert.equal(seconds(timecodeStart('01:00:00;00', sequenceRate(29.97))), 107892 * 1001 / 30000);
  assert.equal(seconds(timecodeStart('01:00:00;00', sequenceRate(23.976))), 86400 * 1001 / 24000, 'there is no drop frame at 23.976');
  assert.equal(seconds(timecodeStart('00:01:00;02', sequenceRate(29.97))), 1800 * 1001 / 30000);
  assert.equal(seconds(timecodeStart('01:00:00;00', sequenceRate(59.94))), 215784 * 1001 / 60000);
});

test('files of the project are written as the computer with the editor sees them', async () => {
  const input = timeline([clip('1', 'v1', 'a', 0, 1)]);
  assert.match(await xmlOf(input, 'D:\\Films\\Mañana #1'), /src="file:\/\/\/D:\/Films\/Ma%C3%B1ana%20%231\/media\/a\.mp4"/);
  assert.match(await xmlOf(input, '\\\\nas\\films'), /src="file:\/\/nas\/films\/media\/a\.mp4"/);
  assert.match(await xmlOf(input, '  '), /src="file:\/\/\/films\//);
  assert.throws(() => clipFileUrl(FOLDER, 'Films/My Film'), /must be a full path/);
  for (const bad of ['D:\\Films\\..\\x', '/films/\u202egnp', `/${'x'.repeat(1001)}`]) assert.throws(() => clipFileUrl(FOLDER, bad), /must be a full path/);
  assert.match(await xmlOf(input, 7 as any), /src="file:\/\/\/films\//, 'a stored setting can be anything');
  assert.equal(clipFileUrl(FOLDER, 'D:\\Films')({ path: null, url: 'file:///other/x.mp4' }), 'file:///other/x.mp4', 'outside the project there is nothing to map');
});

test('a rough cut takes the rate and the size that most takes have', async () => {
  const shot = (number: number, path: string) => ({ shot: number, videoUrl: projectFileUrl(FOLDER, path) }) as any;
  const cut = await sequenceFromShots({ projectName: 'Cut', shots: [shot(1, 'media/b & c.mp4'), shot(2, 'media/a.mp4'), shot(3, 'media/a.mp4')] }, sources);
  assert.deepEqual([cut.rate, cut.width, cut.height], [{ num: 24, den: 1 }, 1280, 720]);
  const xml = buildFcpxml(cut, clipFileUrl(FOLDER));
  assert.equal(xml.match(/<asset-clip /g)!.length, 3);
});

test('a shot is as long as its picture, and one being filmed again is left out', async () => {
  const shot = (number: number, more = {}) => ({ shot: number, videoUrl: projectFileUrl(FOLDER, 'media/a.mp4'), ...more }) as any;
  const cut = await sequenceFromShots({ projectName: 'Cut', shots: [shot(1), shot(2, { isFilming: true })] }, { ...sources, look: async () => ({ ...VIDEO, duration: 7, pictureDuration: 5 }) });
  assert.deepEqual([cut.duration, cut.video[0].clips.length, cut.video[0].clips[0].mediaDuration], [120, 1, 168]);
});

test('of two equally common sizes the first shot decides, whichever file answers first', async () => {
  const shots = ['media/a.mp4', 'media/b & c.mp4'].map((path, index) => ({ shot: index + 1, videoUrl: projectFileUrl(FOLDER, path) })) as any;
  for (const slow of ['media/a.mp4', 'media/b & c.mp4']) {
    const cut = await sequenceFromShots({ projectName: 'Cut', shots }, { ...sources, look: async (media) => { if (media.path === slow) await new Promise((done) => { setTimeout(done, 5); }); return sources.look(media); } });
    assert.equal(cut.rate.num, 24, slow);
  }
});

test('names of a project cannot break the file', async () => {
  const { buildFcpxml: build } = await import('./fcpxmlExport.ts');
  const sequence = await sequenceFromTimeline(timeline([clip('1', 'v1', 'a', 0, 1)]), sources);
  sequence.video[0].clips[0].name = '"/><evil a="\u0001\ud800\n]]>';
  const xml = build(sequence, clipFileUrl(FOLDER));
  assert.doesNotMatch(xml, /<evil|\u0001|\ud800/);
  assert.match(xml, /name="&quot;\/&gt;&lt;evil a=&quot;&#10;\]\]&gt;"/);
});
