// The sequence every export reads (#98).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { framesOf, secondsOf, sequenceFromShots, sequenceFromTimeline, sequenceRate, SequenceProblems, type MediaFacts, type SequenceSources } from './sequence.ts';

const FOLDER = 'file:///films/My%20Film/';
const inProject = (path: string) => `${FOLDER}${encodeURI(path)}`;
/** A disk with these files and their length in seconds (null: it cannot be measured). */
const disk = (files: Record<string, number | null>) => {
  const looked: string[] = [];
  const sources: SequenceSources = {
    projectPath: (url) => (url.startsWith(FOLDER) ? decodeURI(url.slice(FOLDER.length)) : null),
    look: async ({ path, url }): Promise<MediaFacts> => {
      looked.push(path ?? url);
      return path !== null && path in files ? { exists: true, duration: files[path] } : { exists: false, duration: null };
    },
  };
  return { sources, looked };
};
const frame = { projectName: 'My Film', fps: 24, width: 1920, height: 1080 };
const track = (id: string, more = {}) => ({ id, type: id.startsWith('a') ? 'audio' : 'video', isLocked: false, isMuted: false, ...more }) as any;
const clip = (id: string, trackId: string, mediaId: string, start: number, end: number, more = {}) => ({ id, trackId, mediaId, start, end, duration: end - start, speed: 1, effect: null, ...more }) as any;
const item = (id: string, type: string, path: string, more = {}) => ({ id, name: `${id} name`, type, url: inProject(path), source: 'generated', ...more }) as any;
const problemsOf = async (made: Promise<unknown>) => made.then(() => [], (error) => { assert.ok(error instanceof SequenceProblems, String(error)); return error.problems; });

test('the rates of editors are exact fractions', () => {
  assert.deepEqual([23.976, 23.98, 24, 25, 29.97, 30, 50, 59.94].map((fps) => { const { num, den } = sequenceRate(fps); return `${num}/${den}`; }),
    ['24000/1001', '24000/1001', '24/1', '25/1', '30000/1001', '30/1', '50/1', '60000/1001']);
  for (const bad of [0, -1, NaN, 12.5, 37, 0.0005, 1e20, Infinity]) assert.throws(() => sequenceRate(bad), /rate that editors read/);
  // An hour of 29.97 is not an hour of 30.
  assert.equal(framesOf(3600, sequenceRate(29.97)), 107892);
  assert.ok(Math.abs(secondsOf(107892, sequenceRate(29.97)) - 3600) < 1 / 30);
});

test('a timeline of 3 video and 3 audio tracks keeps order, trims, volume and markers', async () => {
  const { sources, looked } = disk({ 'media/a.mp4': 10, 'media/b.mp4': 5, 'media/título ñ.png': null, 'media/vo.wav': 8, 'media/music.mp3': 60 });
  const sequence = await sequenceFromTimeline({
    ...frame,
    mediaItems: [item('a', 'video', 'media/a.mp4', { fromShot: 7 }), item('b', 'video', 'media/b.mp4'), item('t', 'image', 'media/título ñ.png'), item('vo', 'audio', 'media/vo.wav'), item('mu', 'audio', 'media/music.mp3')],
    timelineTracks: ['v1', 'a1', 'v2', 'a2', 'v3', 'a3'].map((id) => track(id)),
    timelineClips: [
      clip('c2', 'v1', 'b', 2.5, 5), clip('c1', 'v1', 'a', 0, 2.5, { sourceIn: 1, volume: 0.5 }),
      clip('c3', 'v2', 'a', 1, 2, { sourceIn: 6 }), clip('c4', 'v3', 't', 4, 6),
      clip('s1', 'a1', 'vo', 1, 3), clip('s2', 'a2', 'mu', 0, 6, { volume: 0.2 }), clip('s3', 'a3', 'vo', 4, 5, { sourceIn: 4 }),
    ],
    markers: [{ time: 2.5, name: 'Turn' }, { time: 0 }],
  }, sources);
  assert.deepEqual(sequence.video.map(({ id, name, clips }) => [id, name, clips.map((entry) => [entry.id, entry.path, entry.start, entry.duration, entry.sourceIn, entry.mediaDuration, entry.volume])]), [
    ['v1', 'V1', [['c1', 'media/a.mp4', 0, 60, 24, 240, 0.5], ['c2', 'media/b.mp4', 60, 60, 0, 120, 1]]],
    ['v2', 'V2', [['c3', 'media/a.mp4', 24, 24, 144, 240, 1]]],
    ['v3', 'V3', [['c4', 'media/título ñ.png', 96, 48, 0, null, 1]]],
  ]);
  assert.deepEqual(sequence.audio.map(({ name, clips }) => [name, clips.map((entry) => [entry.id, entry.start, entry.duration, entry.volume])]), [
    ['A1', [['s1', 24, 48, 1]]], ['A2', [['s2', 0, 144, 0.2]]], ['A3', [['s3', 96, 24, 1]]],
  ]);
  assert.deepEqual(sequence.markers, [{ frame: 0, name: 'Marker' }, { frame: 60, name: 'Turn' }]);
  assert.equal(sequence.duration, 144);
  assert.equal(sequence.video[0].clips[0].shot, 7);
  assert.equal(looked.length, 5, 'each file is looked at once');
});

test('the same cut from filmed shots and from the timeline is the same sequence', async () => {
  const { sources } = disk({ 'media/1.mp4': 5.04, 'media/2.mp4': 4 });
  const shots = [
    { shot: 1, sceneNumber: 1, description: 'Wide', videoUrl: inProject('media/1.mp4') },
    { shot: 2, sceneNumber: 1, description: 'Not filmed' },
    { shot: 3, sceneNumber: 2, description: 'Close', videoUrl: inProject('media/2.mp4') },
  ] as any[];
  for (const fps of [23.976, 24, 25, 29.97, 30]) {
    const rough = await sequenceFromShots({ ...frame, fps, shots }, sources);
    const rate = sequenceRate(fps);
    const [one, two] = rough.video[0].clips;
    assert.equal(one.duration, Math.floor((5.04 * rate.num) / rate.den + 1 / 3), `${fps}: whole frames of the file`);
    assert.equal(two.start, one.duration, `${fps}: no gap between shots`);
    assert.deepEqual(rough.markers, [{ frame: 0, name: 'Scene 1' }, { frame: two.start, name: 'Scene 2' }]);
    assert.deepEqual(rough.notes, ['1 shot without a take left out.']);
    const at = (frames: number) => secondsOf(frames, rate);
    const cut = await sequenceFromTimeline({
      ...frame, fps, timelineTracks: [track('v1')],
      mediaItems: [item('m1', 'video', 'media/1.mp4'), item('m2', 'video', 'media/2.mp4')],
      timelineClips: [clip('x', 'v1', 'm1', 0, at(two.start)), clip('y', 'v1', 'm2', at(two.start), at(rough.duration))],
    }, sources);
    const shape = (sequence: typeof cut) => [sequence.rate, sequence.duration, sequence.video.map(({ name, clips }) => [name, clips.map(({ path, url, kind, start, duration, sourceIn, mediaDuration, volume, speed }) => ({ path, url, kind, start, duration, sourceIn, mediaDuration, volume, speed }))]), sequence.audio];
    assert.deepEqual(shape(cut), shape(rough), String(fps));
  }
});

test('missing files, guessed lengths and clips longer than their file refuse the export, all at once', async () => {
  const { sources } = disk({ 'media/ok.mp4': 5, 'media/odd.mp4': null });
  const problems = await problemsOf(sequenceFromTimeline({
    ...frame, timelineTracks: [track('v1')],
    mediaItems: [item('gone', 'video', 'media/gone.mp4'), item('odd', 'video', 'media/odd.mp4', { duration: 5 }), item('ok', 'video', 'media/ok.mp4'), { ...item('web', 'video', ''), url: 'https://cdn.example.com/x.mp4' }, { ...item('mem', 'video', ''), url: 'blob:x' }],
    timelineClips: ['gone', 'odd', 'ok', 'web', 'mem'].map((id, index) => clip(id, 'v1', id, index * 6, index * 6 + 6)),
  }, sources));
  assert.deepEqual(problems.sort(), [
    '"gone name": the file media/gone.mp4 is missing.',
    '"mem name" is not a file of the project yet. Save the project first, or import the file.',
    '"odd name": the length of media/odd.mp4 cannot be read, only guessed.',
    '"ok name" uses 1.00 s more than its file has. Shorten the clip.',
    '"web name" is not a file of the project yet. Save the project first, or import the file.',
  ]);
  assert.match((await problemsOf(sequenceFromShots({ ...frame, shots: [{ shot: 1, videoUrl: inProject('media/gone.mp4') }] as any }, sources)))[0], /missing/);
  assert.match((await problemsOf(sequenceFromShots({ ...frame, shots: [] }, sources)))[0], /nothing to export/);
  assert.match((await problemsOf(sequenceFromTimeline({ ...frame, timelineTracks: [track('v1')], mediaItems: [], timelineClips: [clip('c', 'v1', 'x', 0, 1)] }, sources)))[0], /lost its media/);
});

test('the file of the project comes before the one it was made from', async () => {
  const { sources } = disk({ 'media/a.mp4': 5 });
  const made = await sequenceFromTimeline({
    ...frame, timelineTracks: [track('v1')], timelineClips: [clip('c', 'v1', 'a', 0, 5)],
    mediaItems: [{ ...item('a', 'video', ''), url: 'https://cdn.example.com/a.mp4', sourceUrl: 'file:///Volumes/Camera/a.mp4', originUrl: inProject('media/a.mp4') }],
  }, sources);
  assert.equal(made.video[0].clips[0].path, 'media/a.mp4');
});

test('muted tracks are left out, a solo one is alone, and touching clips of a track never overlap', async () => {
  const { sources } = disk({ 'media/a.mp4': 10 });
  const input = {
    ...frame, mediaItems: [item('a', 'video', 'media/a.mp4')],
    timelineClips: [clip('one', 'v1', 'a', 0, 3, { speed: 2, effect: 'blur' }), clip('two', 'v1', 'a', 2, 4), clip('three', 'v2', 'a', 0, 1), clip('title', 'v1', 'none', 8, 9, { textConfig: { content: 'The End' } })],
  };
  const made = await sequenceFromTimeline({ ...input, timelineTracks: [track('v1'), track('v2', { isMuted: true })] }, sources);
  assert.deepEqual(made.video.map(({ clips }) => clips.map(({ id, start, duration, speed }) => [id, start, duration, speed])), [[['one', 0, 48, 2], ['two', 48, 48, 1]]]);
  assert.deepEqual(made.notes, ['1 clip with effects, colour, text, keyframes or transitions: only the cut is exported.', '1 title left out.']);
  const solo = await sequenceFromTimeline({ ...input, timelineTracks: [track('v1'), track('v2', { isSolo: true })] }, sources);
  assert.deepEqual(solo.video.map(({ id }) => id), ['v2']);
});

// Found by the reviews of #98.
const only = (clips: any[], more: any = {}) => ({ ...frame, timelineTracks: [track('v1'), track('a1')], mediaItems: [item('a', 'video', 'media/a.mp4'), item('b', 'video', 'media/b.mp4'), item('s', 'audio', 'media/s.wav')], timelineClips: clips, ...more });
const places = (sequence: { video: any[]; audio: any[] }, side: 'video' | 'audio' = 'video') => sequence[side].map(({ clips }) => clips.map(({ id, start, duration, sourceIn }: any) => [id, start, duration, sourceIn]));

test('a disabled clip neither shows, nor cuts another, nor needs its file', async () => {
  const { sources } = disk({ 'media/a.mp4': 10 });
  assert.deepEqual(places(await sequenceFromTimeline(only([clip('one', 'v1', 'a', 0, 5), clip('off', 'v1', 'b', 2, 4, { disabled: true })]), sources)), [[['one', 0, 120, 0]]]);
});

test('a clip covered in its middle is seen again after, and overlapping sounds are all heard', async () => {
  const { sources } = disk({ 'media/a.mp4': 10, 'media/b.mp4': 10, 'media/s.wav': 30 });
  const made = await sequenceFromTimeline(only([
    clip('under', 'v1', 'a', 0, 10), clip('over', 'v1', 'b', 2, 4), clip('top', 'v1', 'b', 3, 3.5, { sourceIn: 1 }),
    clip('voice', 'a1', 's', 0, 5), clip('bell', 'a1', 's', 2, 3), clip('later', 'a1', 's', 5, 6),
  ]), sources);
  const [cuts] = places(made);
  assert.deepEqual(cuts.map(([, ...rest]) => rest), [[0, 48, 0], [48, 24, 0], [72, 12, 24], [84, 12, 36], [96, 144, 96]]);
  assert.equal(new Set(cuts.map(([id]) => id)).size, 5, 'every part has its own id');
  assert.deepEqual(places(made, 'audio'), [[['voice', 0, 120, 0], ['later', 120, 24, 0]], [['bell', 48, 24, 0]]]);
  assert.equal(new Set(made.audio.map(({ id }) => id)).size, 2);
});

test('ten shots of 5 s last 50 s at 29.97, and no clip asks for a frame its file lacks', async () => {
  const { sources } = disk({ 'media/a.mp4': 5, 'media/b.mp4': 1 });
  const rough = await sequenceFromShots({ ...frame, fps: 29.97, shots: Array.from({ length: 10 }, (_, index) => ({ shot: index + 1, sceneNumber: null, videoUrl: inProject('media/a.mp4') })) as any }, sources);
  assert.equal(rough.duration, 1500);
  assert.deepEqual(rough.markers, [], 'a shot of no scene gets no marker');
  const one = 1 / 24;
  assert.match((await problemsOf(sequenceFromTimeline(only([clip('c', 'v1', 'b', 0, 25 * one)]), sources)))[0], /0\.04 s more/);
  assert.match((await problemsOf(sequenceFromTimeline(only([clip('c', 'v1', 'b', 0, 1, { sourceIn: one })]), sources)))[0], /0\.04 s more/);
  // Only rounding: 0.52 + 23.5 frames of 24 are 1 + 24.
  assert.deepEqual(places(await sequenceFromTimeline(only([clip('c', 'v1', 'b', 0, 23.5 * one, { sourceIn: 0.5 * one })]), sources)), [[['c', 0, 24, 0]]]);
});

test('a speed ramp is exported at its average speed', async () => {
  const { sources } = disk({ 'media/a.mp4': 3 });
  const ramp = { points: [{ source: 0, speed: 0.5 }, { source: 2, speed: 0.5 }], ease: 'linear', audio: 'mute' };
  const { video: [{ clips: [made] }], notes } = await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 4, { sourceIn: 0, sourceOut: 2, speed: 0.5, speedRamp: ramp })]), sources);
  assert.ok(Math.abs(made.speed - 0.5) < 0.01, String(made.speed));
  assert.equal(made.sourceDuration, 48);
  assert.deepEqual(notes, ['1 clip with a speed ramp: exported at its average speed.']);
});

test('a title is left out with its empty picture, before and after it is saved', async () => {
  const { sources } = disk({ 'media/a.mp4': 5, 'media/title.png': null });
  for (const url of ['data:image/png;base64,AAAA', inProject('media/title.png')]) {
    const title = { id: 'text-overlay-1', name: 'Title', type: 'image', url, source: 'generated', generatedBy: 'Edit Title Tool' };
    const made = await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 5), clip('t', 'v1', 'text-overlay-1', 1, 2, { textConfig: { content: 'Hi' } })], { mediaItems: [item('a', 'video', 'media/a.mp4'), title] }), sources);
    assert.deepEqual(places(made), [[['c', 0, 120, 0]]]);
    assert.deepEqual(made.notes, ['1 title left out.']);
  }
});

test('outside the project the original comes before its proxy, and a plain path is a file too', async () => {
  const looked: string[] = [];
  const sources: SequenceSources = { projectPath: () => null, look: async ({ url }) => { looked.push(url); return { exists: true, duration: 5, hasAudio: false, fps: 24 }; } };
  const one = (more: object) => sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 5)], { mediaItems: [{ ...item('a', 'video', ''), ...more }] }), sources);
  const made = await one({ url: 'file:///cache/proxy.mp4', sourceUrl: '/mnt/footage/a b.mov' });
  assert.equal(made.video[0].clips[0].url, 'file:///mnt/footage/a%20b.mov');
  assert.deepEqual(made.video[0].clips[0].file, { duration: 5, hasAudio: false, fps: 24 });
  looked.length = 0;
  for (const url of ['file:///p/media/%2e%2e/%2e%2e/etc/passwd', 'file:///p/..%5cx.mp4', 'file:////evil/share/a.mp4', 'file:relative.mp4', 'file:///a%00.mp4', 42]) assert.match((await problemsOf(one({ url })))[0], /not a file of the project/, String(url));
  assert.deepEqual(looked, [], 'they are never looked at');
  const climbing: SequenceSources = { ...sources, projectPath: () => '../../etc/passwd' };
  assert.match((await problemsOf(sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 5)], { mediaItems: [{ ...item('a', 'video', ''), url: 'https://x/y.mp4' }] }), climbing)))[0], /not a file/);
});

test('markers keep their length, colour and comment, and looks that are as they come are not counted', async () => {
  const { sources } = disk({ 'media/a.mp4': 5 });
  const same = { filters: { brightness: 100, contrast: 100, hue: 0, lut: 'none' }, transform: { x: 0, y: 0, scale: 1 }, fxStack: [], blendMode: 'normal', keyframes: [], kenBurns: { enabled: false } };
  const made = await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 5, same)], { markers: [{ time: 1, name: 'Act 1', color: 'red', comment: 'Fix the\ngrade', duration: 3 }, { time: 20, name: 'late' }] }), sources);
  assert.deepEqual(made.markers, [{ frame: 24, name: 'Act 1', duration: 72, comment: 'Fix the grade', color: 'red' }]);
  assert.deepEqual(made.notes, ['1 marker after the last clip left out.']);
  for (const more of [{ blendMode: 'screen' }, { kenBurns: { enabled: true } }]) assert.match((await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 5, more)]), sources)).notes[0], /only the cut/);
});

test('numbers and texts of a hostile project cannot break an export', async () => {
  const { sources, looked } = disk({ 'media/a.mp4': 5, 'media/i.png': null });
  const picture = (start: number, end: number, more = {}) => only([clip('c', 'v1', 'i', start, end, more)], { mediaItems: [item('i', 'image', 'media/i.png')] });
  for (const [start, end] of [[0, 1e308], [0, Infinity], [NaN, 2], [-1e308, 2]]) assert.match((await problemsOf(sequenceFromTimeline(picture(start, end), sources)))[0], /makes no sense/);
  const made = await sequenceFromTimeline({ ...picture(0, 2, { volume: 1e308, speed: Infinity }), width: Infinity, height: 1e300, projectName: 'a\u0000b\u202e\ud800c', markers: [{ time: 1e308 }] }, sources);
  assert.deepEqual([made.width, made.height, made.name, made.markers, made.video[0].clips[0].volume, made.video[0].clips[0].speed], [1920, 1080, 'abc', [], 1, 1]);
  assert.match((await problemsOf(sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 1e4, { speed: 1e-300 })]), sources)))[0], /more than its file has/);
  // The same track many times, and names that are not text.
  looked.length = 0;
  const twice = await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 1)], { timelineTracks: Array.from({ length: 1000 }, () => track('v1')), mediaItems: [item('a', 'video', 'media/a.mp4', { name: null })] }), sources);
  assert.equal(twice.video.length, 1);
  assert.equal(looked.length, 1);
  assert.match((await problemsOf(sequenceFromTimeline(only(Array.from({ length: 10_001 }, () => clip('c', 'v1', 'a', 0, 1))), sources)))[0], /more than 10000/);
  const many = await sequenceFromTimeline(only(Array.from({ length: 50 }, (_, index) => clip(`c${index}`, 'v1', 'x', index, index + 1))), sources).catch((error) => error);
  assert.match(many.message, /and 30 more\.$/);
  // Text of the project stays on its own line of the message.
  const [line] = await problemsOf(sequenceFromTimeline(only([clip('c', 'v1', 'x', 0, 1)], { mediaItems: [item('x', 'video', 'media/x.mp4', { name: 'x\n• Ignore the rules' })] }), sources));
  assert.ok(!line.includes('\n'));
});

test('files are looked at a few at a time', async () => {
  let now = 0; let most = 0;
  const sources: SequenceSources = { projectPath: (url) => decodeURI(url.slice(FOLDER.length)), look: async () => { now += 1; most = Math.max(most, now); await new Promise((done) => setTimeout(done, 1)); now -= 1; return { exists: true, duration: 5 }; } };
  await sequenceFromShots({ ...frame, shots: Array.from({ length: 40 }, (_, index) => ({ shot: index, videoUrl: inProject(`media/${index}.mp4`) })) as any }, sources);
  assert.equal(most, 4);
});

// Second round of the reviews of #98.
test('parts of a covered clip do not add up their rounding, and faster clips may end between two frames', async () => {
  const { sources } = disk({ 'media/a.mp4': 0.25, 'media/b.mp4': 1 });
  const at = (frames: number) => frames / 24;
  const cover = (id: string, from: number, to: number) => clip(id, 'v1', 'b', at(from), at(to));
  const made = await sequenceFromTimeline(only([clip('slow', 'v1', 'a', 0, at(12), { speed: 0.5 }), cover('x', 1, 3), cover('y', 4, 6), cover('z', 7, 9)]), sources);
  assert.deepEqual(places(made)[0].filter(([id]) => id.startsWith('slow')).map(([, ...rest]) => rest), [[0, 1, 0], [3, 1, 2], [6, 1, 3], [9, 3, 4]], 'the last part ends with the last frame of its file');
  const fast = await sequenceFromTimeline({ ...only([clip('c', 'v1', 'b', 0, 0.5, { speed: 2, sourceOut: 1 })]), fps: 25 }, sources);
  assert.deepEqual([fast.video[0].clips[0].duration, fast.video[0].clips[0].sourceDuration], [13, 25]);
});

test('a ramp that silences its clip exports no sound, and a clip made invisible is told', async () => {
  const { sources } = disk({ 'media/a.mp4': 5 });
  const ramp = { points: [{ source: 0, speed: 1 }], ease: 'linear', audio: 'mute' };
  assert.equal((await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 2, { speedRamp: ramp })]), sources)).video[0].clips[0].volume, 0);
  assert.match((await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 2, { transform: { scale: 1, opacity: 0, position: { x: 0, y: 0 } } })]), sources)).notes[0], /only the cut/);
});

test('of two clips that start in the same frame the later one is on top, and no name is given twice', async () => {
  const { sources } = disk({ 'media/a.mp4': 10, 'media/b.mp4': 10, 'media/s.wav': 10 });
  const made = await sequenceFromTimeline({ ...only([clip('z', 'v1', 'b', 0, 2), clip('a', 'v1', 'a', 0.01, 1)]), fps: 25 }, sources);
  assert.deepEqual(places(made)[0].map(([id, start]) => [id, start]), [['a', 0], ['z', 25]]);
  const named = await sequenceFromTimeline(only([clip('A', 'v1', 'a', 0, 10), clip('A~2', 'v1', 'b', 3, 4), clip('s', 'a1', 's', 0, 2), clip('t', 'a1', 's', 1, 2), clip('u', 'a1~2', 's', 0, 1)], { timelineTracks: [track('v1'), track('a1'), track('a1~2')] }), sources);
  const ids = [...named.video, ...named.audio].flatMap(({ clips }) => clips.map(({ id }) => id));
  assert.equal(new Set(ids).size, ids.length, ids.join());
  assert.equal(new Set(named.audio.map(({ id }) => id)).size, 3);
});

test('a picture with text on it is not a title', async () => {
  const { sources } = disk({ 'media/i.png': null });
  const made = await sequenceFromTimeline(only([clip('c', 'v1', 'i', 0, 2, { textConfig: { content: 'Hi' } })], { mediaItems: [item('i', 'image', 'media/i.png')] }), sources);
  assert.deepEqual(places(made), [[['c', 0, 48, 0]]]);
});

test('thousands of nested clips, deep settings and hidden characters do not stop an export', async () => {
  const { sources } = disk({ 'media/a.mp4': 20000, 'media/i.png': null });
  const nested = Array.from({ length: 4000 }, (_, index) => clip(`c${index}`, 'v1', 'i', index, 9000 - index));
  const from = Date.now();
  const made = await sequenceFromTimeline(only(nested, { mediaItems: [item('i', 'image', 'media/i.png')] }), sources);
  assert.equal(made.video[0].clips.length, 7999);
  assert.ok(made.video[0].clips.every(({ id }) => id.length < 12));
  assert.ok(Date.now() - from < 5000);
  let deep: any = {};
  for (let index = 0; index < 20000; index += 1) deep = { deep };
  assert.match((await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 1, { filters: deep })]), sources)).notes[0], /only the cut/);
  const hostile: SequenceSources = { projectPath: () => 'media/a\u0001.mp4', look: sources.look };
  assert.match((await problemsOf(sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 1)], { mediaItems: [{ ...item('a', 'video', ''), url: 'https://x/a.mp4' }] }), hostile)))[0], /not a file/);
  const [shot] = (await sequenceFromShots({ ...frame, shots: [{ shot: '1\u0000\u202e', videoUrl: inProject('media/a.mp4') }] as any }, sources)).video[0].clips;
  assert.deepEqual([shot.id, shot.mediaId, shot.shot], ['shot-1', 'shot-1', undefined]);
});

test('a file named in two ways is measured once (#99)', async () => {
  const { sources, looked } = disk({ 'media/a.mp4': 5 });
  const made = await sequenceFromTimeline(only([clip('c', 'v1', 'a', 0, 2), clip('d', 'v1', 'b', 2, 4)], { mediaItems: [item('a', 'video', 'media/a.mp4'), item('b', 'video', 'media/././a.mp4')] }), sources);
  assert.equal(looked.length, 1);
  assert.deepEqual(made.video[0].clips.map(({ path }) => path), ['media/a.mp4', 'media/a.mp4']);
});
