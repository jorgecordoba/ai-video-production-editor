// OpenTimelineIO (#100). That the official library reads it is checked with the whole handoff (#101).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectFileUrl } from './fileUrl.ts';
import { buildOpenTimelineIO } from './openTimelineIOExport.ts';
import { parseOpenTimelineIOToTimeline } from './openTimelineIOImport.ts';
import { sequenceFromShots, sequenceFromTimeline, type MediaFacts, type SequenceSources } from './sequence.ts';
import { clipFileUrl, desktopSequenceSources } from './sequenceSources.ts';

const FOLDER = '/films/Mañana #1';
const VIDEO: MediaFacts = { exists: true, duration: 10, width: 1280, height: 720, fps: 24, hasAudio: true };
const FACTS: Record<string, MediaFacts> = {
  'media/a.mp4': VIDEO, 'media/tc.mov': { ...VIDEO, hasAudio: false, fps: 25, timecode: '01:00:00:00' },
  'media/i.png': { exists: true, duration: null }, 'media/s.wav': { exists: true, duration: 60, hasAudio: true },
};
const sources: SequenceSources = { ...desktopSequenceSources(FOLDER), look: async ({ path }) => FACTS[path!] ?? { exists: false, duration: null } };
const clip = (id: string, trackId: string, mediaId: string, start: number, end: number, more = {}) => ({ id, trackId, mediaId, start, end, duration: end - start, speed: 1, effect: null, ...more }) as any;
const item = (id: string, type: string, path: string) => ({ id, name: `${id}.x`, type, url: projectFileUrl(FOLDER, path), source: 'generated' }) as any;
const input = (timelineClips: any[], more: any = {}) => ({
  projectName: 'Tom & Ana', fps: 24, width: 1920, height: 1080, timelineClips,
  timelineTracks: ['v1', 'v2', 'a1'].map((id) => ({ id, name: id.toUpperCase(), type: id.startsWith('a') ? 'audio' : 'video', isLocked: false, isMuted: false })) as any,
  mediaItems: [item('a', 'video', 'media/a.mp4'), item('t', 'video', 'media/tc.mov'), item('i', 'image', 'media/i.png'), item('s', 'audio', 'media/s.wav')], ...more,
});
const CLIPS = [
  clip('one', 'v1', 'a', 1, 3, { sourceIn: 2, volume: 0.5 }), clip('fast', 'v1', 'a', 3, 4, { sourceIn: 1, speed: 1.5 }),
  clip('cam', 'v2', 't', 0.5, 2, { sourceIn: 1 }), clip('still', 'v2', 'i', 2, 5), clip('song', 'a1', 's', 0, 5, { sourceIn: 10 }),
];
const textOf = async (more: any = {}, host?: string) => buildOpenTimelineIO(await sequenceFromTimeline(input(CLIPS, more), sources), clipFileUrl(FOLDER, host));

test('clips name their media as the official library does since 0.15', async () => {
  const otio = JSON.parse(await textOf());
  assert.deepEqual([otio.OTIO_SCHEMA, otio.name, otio.tracks.OTIO_SCHEMA], ['Timeline.1', 'Tom & Ana', 'Stack.1']);
  assert.deepEqual(otio.tracks.children.map((track: any) => [track.name, track.kind]), [['V1', 'Video'], ['V2', 'Video'], ['A1', 'Audio'], ['V1 sound', 'Audio']]);
  const [gap, one, fast] = otio.tracks.children[0].children;
  assert.deepEqual([gap.OTIO_SCHEMA, gap.source_range.duration.value], ['Gap.1', 24]);
  assert.equal(one.OTIO_SCHEMA, 'Clip.2');
  assert.equal(one.media_reference, undefined, 'the old field is what the official reader refused');
  assert.equal(one.active_media_reference_key, 'DEFAULT_MEDIA');
  assert.equal(one.media_references.DEFAULT_MEDIA.target_url, 'file:///films/Ma%C3%B1ana%20%231/media/a.mp4');
  assert.deepEqual([one.source_range.start_time.value, one.source_range.duration.value, one.source_range.duration.rate], [48, 48, 24]);
  assert.deepEqual([fast.effects[0].OTIO_SCHEMA, fast.effects[0].time_scalar], ['LinearTimeWarp.1', 1.5]);
  // A camera file is found by its timecode.
  const cam = otio.tracks.children[1].children[1];
  const there = cam.media_references.DEFAULT_MEDIA.available_range;
  assert.deepEqual([there.start_time.value, there.start_time.rate, there.duration.value, cam.source_range.start_time.value, cam.source_range.start_time.rate, cam.source_range.duration.rate], [90000, 25, 250, 90025, 25, 24]);
});

test('the rate is exact, and markers and the folder on another computer are kept', async () => {
  const otio = JSON.parse(await textOf({ fps: 29.97, markers: [{ time: 1, name: 'Act', color: 'red', comment: 'x' }, { time: 2, name: 'Odd', color: '__proto__' }] }, 'D:\\Films'));
  assert.equal(otio.tracks.children[0].children[1].source_range.duration.rate, 30000 / 1001);
  assert.deepEqual(otio.tracks.markers.map((marker: any) => [marker.OTIO_SCHEMA, marker.name, marker.color, marker.comment, marker.marked_range.start_time.value]), [['Marker.2', 'Act', 'RED', 'x', 30], ['Marker.2', 'Odd', 'GREEN', '', 60]]);
  assert.equal(otio.tracks.children[0].children[1].media_references.DEFAULT_MEDIA.target_url, 'file:///D:/Films/media/a.mp4');
});

test('a rough cut of shots', async () => {
  const shots = [1, 2].map((shot) => ({ shot, videoUrl: projectFileUrl(FOLDER, 'media/a.mp4') })) as any;
  const otio = JSON.parse(buildOpenTimelineIO(await sequenceFromShots({ projectName: 'Cut', shots }, sources), clipFileUrl(FOLDER)));
  assert.deepEqual(otio.tracks.children[0].children.map((entry: any) => [entry.source_range.duration.value, entry.metadata.ai_video_editor.shot]), [[240, 1], [240, 2]]);
});

for (const fps of [23.976, 24, 29.97]) {
  test(`what the app writes at ${fps} it reads back`, async () => {
    const back = parseOpenTimelineIOToTimeline(await textOf({ fps, markers: [{ time: 2, name: 'Act', color: 'violet', duration: 1 }] }));
    assert.deepEqual(back.markers!.map(({ name, color, time, duration }) => [name, color, Math.round(time * fps), Math.round(duration * fps)]), [['Act', 'violet', Math.round(2 * fps), Math.round(fps)]]);
    assert.deepEqual([back.fps, back.warnings], [fps, []]);
    assert.deepEqual(back.timelineTracks.map(({ id, type }) => [id, type]), [['v1', 'video'], ['v2', 'video'], ['a1', 'audio']], 'the sound of a video comes with it');
    for (const wanted of CLIPS) {
      const made = back.timelineClips.find(({ id }) => id === wanted.id)!;
      for (const key of ['start', 'end', 'sourceIn'] as const) assert.ok(Math.abs((made[key] ?? 0) - (wanted[key] ?? 0)) <= 0.5 / fps + 0.001, `${wanted.id} ${key}: ${made[key]}`);
      assert.deepEqual([made.speed, made.volume ?? 1], [wanted.speed, wanted.volume ?? 1]);
      assert.ok(Math.abs(made.sourceOut! - made.sourceIn! - made.duration * made.speed) < 1e-5);
    }
  });
}
