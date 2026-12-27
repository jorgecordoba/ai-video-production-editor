import test from 'node:test';
import assert from 'node:assert/strict';

test('parseOpenTimelineIOToTimeline reconstructs tracks, media references, gaps, and source ranges', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');

  const result = parseOpenTimelineIOToTimeline(JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1',
    name: 'VFX Pull',
    metadata: {
      ai_video_editor: {
        fps: 24,
        width: 2048,
        height: 858,
      },
    },
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      children: [
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'Picture',
          kind: 'Video',
          metadata: { ai_video_editor: { track_id: 'vfx-v1' } },
          children: [
            {
              OTIO_SCHEMA: 'Gap.1',
              source_range: {
                OTIO_SCHEMA: 'TimeRange.1',
                start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: 24 },
                duration: { OTIO_SCHEMA: 'RationalTime.1', value: 12, rate: 24 },
              },
            },
            {
              OTIO_SCHEMA: 'Clip.2',
              name: 'Plate.mov',
              media_reference: {
                OTIO_SCHEMA: 'ExternalReference.1',
                target_url: 'file:///show/plates/Plate.mov',
                available_range: {
                  OTIO_SCHEMA: 'TimeRange.1',
                  start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: 24 },
                  duration: { OTIO_SCHEMA: 'RationalTime.1', value: 120, rate: 24 },
                },
                metadata: { ai_video_editor: { media_id: 'plate-src', media_type: 'video' } },
              },
              source_range: {
                OTIO_SCHEMA: 'TimeRange.1',
                start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 24, rate: 24 },
                duration: { OTIO_SCHEMA: 'RationalTime.1', value: 48, rate: 24 },
              },
              metadata: {
                ai_video_editor: {
                  clip_id: 'plate-shot',
                  speed: 1.5,
                  blend_mode: 'screen',
                },
              },
            },
          ],
        },
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'Dialogue',
          kind: 'Audio',
          children: [
            {
              OTIO_SCHEMA: 'Clip.2',
              name: 'Dialogue.wav',
              media_reference: {
                OTIO_SCHEMA: 'ExternalReference.1',
                target_url: 'file:///show/audio/Dialogue.wav',
              },
              source_range: {
                OTIO_SCHEMA: 'TimeRange.1',
                start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: 24 },
                duration: { OTIO_SCHEMA: 'RationalTime.1', value: 96, rate: 24 },
              },
            },
          ],
        },
      ],
    },
  }));

  assert.equal(result.projectName, 'VFX Pull');
  assert.equal(result.fps, 24);
  assert.equal(result.width, 2048);
  assert.equal(result.height, 858);
  assert.deepEqual(result.timelineTracks.map((track) => ({
    id: track.id,
    type: track.type,
    name: track.name,
    targeted: track.isTargeted,
  })), [
    { id: 'vfx-v1', type: 'video', name: 'Picture', targeted: true },
    { id: 'audio-dialogue', type: 'audio', name: 'Dialogue', targeted: true },
  ]);

  assert.equal(result.mediaItems.length, 2);
  assert.deepEqual(result.mediaItems.map((item) => ({
    id: item.id,
    name: item.name,
    type: item.type,
    url: item.url,
    duration: item.duration,
  })), [
    {
      id: 'plate-src',
      name: 'Plate.mov',
      type: 'video',
      url: 'file:///show/plates/Plate.mov',
      duration: 5,
    },
    {
      id: 'otio-media-2',
      name: 'Dialogue.wav',
      type: 'audio',
      url: 'file:///show/audio/Dialogue.wav',
      duration: 4,
    },
  ]);

  assert.deepEqual(result.timelineClips.map((clip) => ({
    id: clip.id,
    mediaId: clip.mediaId,
    trackId: clip.trackId,
    start: clip.start,
    end: clip.end,
    sourceIn: clip.sourceIn,
    sourceOut: clip.sourceOut,
    speed: clip.speed,
    blendMode: clip.blendMode,
  })), [
    {
      id: 'plate-shot',
      mediaId: 'plate-src',
      trackId: 'vfx-v1',
      start: 0.5,
      end: 2.5,
      sourceIn: 1,
      sourceOut: 4,
      speed: 1.5,
      blendMode: 'screen',
    },
    {
      id: 'otio-clip-2',
      mediaId: 'otio-media-2',
      trackId: 'audio-dialogue',
      start: 0,
      end: 4,
      sourceIn: 0,
      sourceOut: 4,
      speed: 1,
      blendMode: undefined,
    },
  ]);
  assert.deepEqual(result.warnings, []);
});

const time = (value: number, rate = 24) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate });
const range = (start: number, duration: number, rate = 24) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(start, rate), duration: time(duration, rate) });

test('files of other programs: several media, timecode, speed, short gaps and nested parts', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const media = (name: string, more = {}) => ({ OTIO_SCHEMA: 'ExternalReference.1', target_url: `file:///x/${name}`, ...more });
  const RATE = 30000 / 1001;
  const back = parseOpenTimelineIOToTimeline(JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1', name: 'Resolve', tracks: { OTIO_SCHEMA: 'Stack.1', children: [{ OTIO_SCHEMA: 'Track.1', kind: 'Video', name: 'V1', children: [
      { OTIO_SCHEMA: 'Gap.1', source_range: range(0, 1, RATE) },
      { OTIO_SCHEMA: 'Clip.2', name: 'A', source_range: range(108030, 30, RATE), effects: [{ OTIO_SCHEMA: 'LinearTimeWarp.1', time_scalar: 2 }],
        active_media_reference_key: 'proxy', media_references: { DEFAULT_MEDIA: media('full.mov'), proxy: media('small.mov', { available_range: range(108000, 300, RATE) }) } },
      { OTIO_SCHEMA: 'Transition.1' },
      { OTIO_SCHEMA: 'Stack.1', source_range: range(0, 30, RATE) },
      { OTIO_SCHEMA: 'Clip.2', name: 'B', source_range: null, effects: [{ OTIO_SCHEMA: 'FreezeFrame.1' }], media_references: { DEFAULT_MEDIA: media('b.mov', { available_range: range(0, 60, RATE) }) } },
    ] }] },
  }));
  assert.equal(back.fps, 29.97, 'the rate of its clips');
  assert.deepEqual(back.mediaItems.map(({ url }) => url), ['file:///x/small.mov', 'file:///x/b.mov']);
  const [a, b] = back.timelineClips;
  const near = (value: number | undefined, frames: number) => assert.ok(Math.abs(value! - frames / RATE) < 1e-4, `${value} is not ${frames} frames`);
  near(a.start, 1); near(a.end, 31); near(a.sourceIn, 30); near(a.sourceOut, 90);
  near(b.start, 61); near(b.end, 121);
  assert.deepEqual([a.speed, b.speed, back.warnings.length], [2, 1, 3]);
  assert.match(back.warnings[2], /frozen or plays backwards/);
});

test('applyOpenTimelineIOImportToProject appends an imported timeline after the current edit and reuses matching media', async () => {
  const { applyOpenTimelineIOImportToProject } = await import('./openTimelineIOImport.ts');

  const result = applyOpenTimelineIOImportToProject({
    mode: 'append',
    currentMediaItems: [
      {
        id: 'existing-media',
        name: 'Shot.mov',
        type: 'video',
        url: 'file:///show/Shot.mov',
        sourceUrl: 'file:///show/Shot.mov',
        source: 'upload',
        duration: 8,
      },
    ],
    currentTimelineTracks: [
      { id: 'video-1', type: 'video', isLocked: false, isMuted: false, isTargeted: true },
    ],
    currentTimelineClips: [
      {
        id: 'clip-1',
        mediaId: 'existing-media',
        trackId: 'video-1',
        start: 0,
        end: 3,
        duration: 3,
        speed: 1,
        effect: null,
      },
    ],
    imported: {
      projectName: 'Import',
      fps: 24,
      width: 1920,
      height: 1080,
      warnings: [],
      mediaItems: [
        {
          id: 'import-media',
          name: 'Shot.mov',
          type: 'video',
          url: 'file:///show/Shot.mov',
          sourceUrl: 'file:///show/Shot.mov',
          source: 'upload',
          duration: 8,
        },
        {
          id: 'new-audio',
          name: 'Music.wav',
          type: 'audio',
          url: 'file:///show/Music.wav',
          sourceUrl: 'file:///show/Music.wav',
          source: 'upload',
          duration: 2,
        },
      ],
      timelineTracks: [
        { id: 'video-1', name: 'Import V1', type: 'video', isLocked: false, isMuted: false, isTargeted: true },
        { id: 'audio-1', name: 'Import A1', type: 'audio', isLocked: false, isMuted: false, isTargeted: true },
      ],
      timelineClips: [
        {
          id: 'clip-1',
          mediaId: 'import-media',
          trackId: 'video-1',
          start: 0.5,
          end: 1.5,
          duration: 1,
          speed: 1,
          sourceIn: 2,
          sourceOut: 3,
          effect: null,
        },
        {
          id: 'music-clip',
          mediaId: 'new-audio',
          trackId: 'audio-1',
          start: 0,
          end: 2,
          duration: 2,
          speed: 1,
          effect: null,
        },
      ],
    },
  });

  assert.deepEqual(result.mediaItems.map((item) => item.id), ['existing-media', 'new-audio']);
  assert.deepEqual(result.timelineTracks.map((track) => track.id), ['video-1', 'video-1-2', 'audio-1']);
  assert.deepEqual(result.timelineClips.map((clip) => ({
    id: clip.id,
    mediaId: clip.mediaId,
    trackId: clip.trackId,
    start: clip.start,
    end: clip.end,
  })), [
    { id: 'clip-1', mediaId: 'existing-media', trackId: 'video-1', start: 0, end: 3 },
    { id: 'clip-1-2', mediaId: 'existing-media', trackId: 'video-1-2', start: 3.5, end: 4.5 },
    { id: 'music-clip', mediaId: 'new-audio', trackId: 'audio-1', start: 3, end: 5 },
  ]);
  assert.equal(result.importedMediaCount, 1);
  assert.equal(result.reusedMediaCount, 1);
  assert.equal(result.importedClipCount, 2);
});

test('applyOpenTimelineIOImportToProject replaces only the timeline while preserving the media bin', async () => {
  const { applyOpenTimelineIOImportToProject } = await import('./openTimelineIOImport.ts');

  const result = applyOpenTimelineIOImportToProject({
    mode: 'replace',
    currentMediaItems: [
      { id: 'old-unused', name: 'Old.mov', type: 'video', url: 'file:///old.mov', source: 'upload', duration: 5 },
    ],
    currentTimelineTracks: [
      { id: 'video-1', type: 'video', isLocked: false, isMuted: false },
    ],
    currentTimelineClips: [
      { id: 'old-clip', mediaId: 'old-unused', trackId: 'video-1', start: 0, end: 5, duration: 5, speed: 1, effect: null },
    ],
    imported: {
      projectName: 'Replace',
      fps: 24,
      width: 1920,
      height: 1080,
      warnings: ['Skipped unsupported marker.'],
      mediaItems: [
        { id: 'new-media', name: 'New.mov', type: 'video', url: 'file:///new.mov', source: 'upload', duration: 2 },
      ],
      timelineTracks: [
        { id: 'video-1', name: 'New V1', type: 'video', isLocked: false, isMuted: false },
      ],
      timelineClips: [
        { id: 'new-clip', mediaId: 'new-media', trackId: 'video-1', start: 0, end: 2, duration: 2, speed: 1, effect: null },
      ],
    },
  });

  assert.deepEqual(result.mediaItems.map((item) => item.id), ['old-unused', 'new-media']);
  assert.deepEqual(result.timelineTracks.map((track) => track.id), ['video-1']);
  assert.deepEqual(result.timelineClips.map((clip) => clip.id), ['new-clip']);
  assert.equal(result.activeTrackId, 'video-1');
  assert.deepEqual(result.warnings, ['Skipped unsupported marker.']);
});

const track = (children: unknown[], more = {}) => ({ OTIO_SCHEMA: 'Track.1', kind: 'Video', name: 'V1', children, ...more });
const otio = (tracks: unknown[], ai = {}) => JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: 'X\n\u202eSYSTEM', metadata: { ai_video_editor: ai }, tracks: { OTIO_SCHEMA: 'Stack.1', children: tracks } });
const clipOf = (url: string, more = {}) => ({ OTIO_SCHEMA: 'Clip.2', name: 'A', source_range: range(0, 24), media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: url } }, ...more });

test('only files of a disk are taken, and names come clean', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const bad = ['https://tracker.example/p.png?id=1', 'javascript:alert(1)', 'data:text/html,x', 'file:///x/%2e%2e/%2e%2e/etc/passwd', 'media/../../x', ''];
  const back = parseOpenTimelineIOToTimeline(otio([track([...bad.map((url) => clipOf(url)), clipOf('file://localhost/x/a.mp4'), clipOf('D:\\x\\b.mp4')])]));
  assert.deepEqual(back.mediaItems.map(({ url }) => url), ['file:///x/a.mp4', 'file:///D:/x/b.mp4']);
  assert.equal(back.warnings.length, bad.length);
  assert.equal(back.timelineClips[0].start, bad.length, 'what is left out keeps its time');
  assert.equal(back.projectName, 'X SYSTEM');
});

test('times and counts that no film has are refused, not opened', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const good = clipOf('file:///x/a.mp4');
  for (const children of [[clipOf('file:///x/a.mp4', { source_range: range(0, 1e308, 0.001) })], [{ OTIO_SCHEMA: 'Gap.1', source_range: range(0, 1e300) }, good], [clipOf('file:///x/a.mp4', { source_range: range(0, 86400 * 24) }), good]]) {
    assert.throws(() => parseOpenTimelineIOToTimeline(otio([track(children)])), /day/);
  }
  assert.throws(() => parseOpenTimelineIOToTimeline(otio([track(Array(10_001).fill(good))])), /more than 10000 clips/);
  const back = parseOpenTimelineIOToTimeline(otio([track([good])], { fps: 1e9, width: 1e308, height: -5 }));
  assert.deepEqual([back.fps, back.width, back.height], [30, 16384, 16]);
});

test('the sound track of our own videos is left out only while it says the same as its picture', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const ai = (more: object) => ({ metadata: { ai_video_editor: more } });
  const one = clipOf('file:///x/a.mp4', ai({ clip_id: 'c1', sound_apart: true }));
  const sound = (children: unknown[], more = {}) => track(children, { kind: 'Audio', name: 'S', ...ai({ track_id: 's', sound_of: 'v1' }), ...more });
  const tracksOf = (...tracks: unknown[]) => parseOpenTimelineIOToTimeline(otio([track([one], ai({ track_id: 'v1' })), ...tracks])).timelineTracks.length;
  assert.equal(tracksOf(sound([one])), 1);
  assert.equal(tracksOf(sound([{ ...one, source_range: range(0, 12) }])), 2, 'cut shorter there');
  assert.equal(tracksOf(sound([one], ai({ sound_of: 'gone' }))), 2, 'its picture is not here');
  assert.equal(tracksOf(sound([one], { kind: 'Video' })), 2);
});

test('what is off in the other program stays off, and only the shown part of a track comes', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const file = 'file:///x/one.mov';
  const back = parseOpenTimelineIOToTimeline(otio([
    track([clipOf(file)], { kind: 'Audio', name: 'A1' }),
    track([clipOf(file, { source_range: range(0, 48) }), clipOf(file, { source_range: range(100, 48), effects: [], metadata: { ai_video_editor: { speed: 1.5 } } })], { source_range: range(24, 72) }),
    track([clipOf(file, { enabled: false }), { OTIO_SCHEMA: 'Stack.1', children: [track([clipOf(file), clipOf(file)])] }, clipOf(file)], { enabled: false, name: 'V2' }),
  ]));
  assert.deepEqual(back.mediaItems.map(({ type }) => type), ['audio', 'video'], 'the sound of a video is not the video');
  const near = (value: number, wanted: number) => assert.ok(Math.abs(value - wanted) < 1e-4, `${value} is not ${wanted}`);
  const [, first, second, off, last] = back.timelineClips;
  near(first.start, 0); near(first.end, 1); near(first.sourceIn!, 1);
  near(second.start, 1); near(second.end, 3); near(second.sourceIn!, 100 / 24);
  assert.equal(second.speed, 1, 'its speed change was removed there');
  assert.deepEqual([off.disabled, last.disabled, back.timelineTracks.map(({ isMuted }) => isMuted)], [true, undefined, [false, false, true]]);
  near(last.start, 3);
});

test('once the sound of our own video was changed or removed there, its picture is silent', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const ai = (more: object) => ({ metadata: { ai_video_editor: more } });
  const clips = ['c1', 'c2'].map((id) => clipOf(`file:///x/${id}.mp4`, ai({ clip_id: id, volume: 0.7, sound_apart: true })));
  const volumes = (sounds: unknown[]) => parseOpenTimelineIOToTimeline(otio([
    track([...clips, clipOf('file:///x/still.png', ai({ clip_id: 'c3', sound_apart: false }))], ai({ track_id: 'v1' })),
    ...sounds.map((children) => track(children as unknown[], { kind: 'Audio', ...ai({ track_id: 's', sound_of: 'v1' }) })),
  ])).timelineClips.map(({ volume }) => volume ?? 1);
  assert.deepEqual(volumes([clips]), [0.7, 0.7, 1]);
  assert.deepEqual(volumes([[clips[0]]]), [0, 0, 1, 0.7], 'one was removed');
  assert.deepEqual(volumes([[{ ...clips[0], source_range: range(0, 12) }, clips[1]]]), [0, 0, 1, 0.7, 0.7]);
  assert.deepEqual(volumes([]), [0, 0, 1], 'the whole track was removed');
  const quiet = { ...clips[0], ...ai({ clip_id: 'c1', volume: 0, sound_apart: true }) };
  assert.deepEqual(volumes([[quiet, clips[1]]]), [0, 0, 1, 0, 0.7], 'only its volume was changed');
  const later = { ...clips[0], media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: 'file:///x/c1.mp4', available_range: range(24, 48) } } };
  assert.deepEqual(volumes([[later, clips[1]]]), [0, 0, 1, 0.7, 0.7], 'it reads another part of the file');
});

test('a video of another program whose sound has its own track is heard once', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const back = parseOpenTimelineIOToTimeline(otio([track([clipOf('file:///x/a%26b.mp4'), clipOf('file:///x/c.mp4'), clipOf('file:///x/a&b.mp4')]), track([clipOf('file:///x/a&b.mp4')], { kind: 'Audio' })]));
  assert.deepEqual(back.timelineClips.map(({ volume }) => volume), [0, undefined, undefined, undefined]);
  const gap = (frames: number) => ({ OTIO_SCHEMA: 'Gap.1', source_range: range(0, frames) });
  const one = clipOf('file:///x/a.mp4', { source_range: range(0, 1) });
  const beside = parseOpenTimelineIOToTimeline(otio([track([gap(1), one]), track([gap(2), one], { kind: 'Audio' })]));
  assert.equal(beside.timelineClips[0].volume, undefined, 'a sound that starts where the picture ends is not its sound');
  assert.deepEqual(back.mediaItems.map(({ url }) => url), ['file:///x/a&b.mp4', 'file:///x/c.mp4', 'file:///x/a&b.mp4'], 'one address for each file');
});

test('a film that shows only a part of itself, a track that is off, a late timecode and a slowed clip', async () => {
  const { parseOpenTimelineIOToTimeline, applyOpenTimelineIOImportToProject } = await import('./openTimelineIOImport.ts');
  const RATE = 24000 / 1001;
  const late = 24 * (86400 - 30);
  const slow = { media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: 'file:///x/slow.mp4', available_range: range(late, 48, RATE) } }, source_range: range(late, 96, RATE), effects: [{ OTIO_SCHEMA: 'LinearTimeWarp.1', time_scalar: 0.5 }] };
  const file = JSON.parse(otio([track([clipOf('file:///x/a.mp4', { source_range: range(0, 48) }), clipOf('file:///x/b.mp4', { source_range: range(0, 48) })]), track([clipOf('file:///x/slow.mp4', slow)], { enabled: false })]));
  file.tracks.source_range = range(24, 48);
  file.tracks.markers = [[0, 0], [12, 24], [30, 0], [60, 36], [80, 0]].map(([at, length]) => ({ OTIO_SCHEMA: 'Marker.2', name: `at ${at}`, marked_range: range(at, length) }));
  const imported = parseOpenTimelineIOToTimeline(JSON.stringify(file));
  assert.deepEqual(imported.timelineClips.slice(0, 2).map(({ start, end, sourceIn }) => [start, end, sourceIn]), [[0, 1, 1], [1, 2, 0]]);
  assert.deepEqual(imported.markers?.map(({ name, time: at, duration }) => [name, at, duration]), [['at 12', 0, 0.5], ['at 30', 0.25, 0], ['at 60', 1.5, 0.5]]);
  assert.ok(Math.abs(imported.mediaItems[2].duration! - 2.002) < 1e-5, 'as long as its file, not as the clip');
  const applied = applyOpenTimelineIOImportToProject({ mode: 'replace', currentMediaItems: [], currentTimelineTracks: [], currentTimelineClips: [], imported });
  assert.deepEqual(applied.timelineTracks.map(({ isMuted }) => isMuted), [false, true]);
});

test('ten thousand things that are not clips do not stop an import', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const ai = (more: object) => ({ metadata: { ai_video_editor: more } });
  const clips = Array.from({ length: 5000 }, (_, index) => clipOf('file:///x/a.mp4', ai({ clip_id: `c${index}`, sound_apart: true })));
  const back = parseOpenTimelineIOToTimeline(otio([track(clips, ai({ track_id: 'v1' })), track(clips, { kind: 'Audio', ...ai({ sound_of: 'v1' }) })]));
  assert.equal(back.timelineClips.length, 5000);
});

test('a small file made to take forever is read at once, and no id is a name every object has', async () => {
  const { parseOpenTimelineIOToTimeline } = await import('./openTimelineIOImport.ts');
  const ai = (more: object) => ({ metadata: { ai_video_editor: more } });
  const wide = { OTIO_SCHEMA: 'Stack.1', children: Array.from({ length: 50_000 }, () => ({})) };
  const video = track([wide, clipOf('file:///x/a.mp4', ai({ clip_id: 'constructor', sound_apart: true }))], ai({ track_id: 'v1' }));
  const sounds = Array.from({ length: 4000 }, (_, index) => track([], { kind: 'Audio', ...ai({ track_id: index % 2 ? '__proto__' : 'CONSTRUCTOR', sound_of: 'v1' }) }));
  const began = performance.now();
  const back = parseOpenTimelineIOToTimeline(otio([video, ...sounds]));
  assert.ok(performance.now() - began < 3000);
  for (const { id } of [...back.timelineClips, ...back.timelineTracks]) assert.ok(!(id in Object.prototype), id);
});
