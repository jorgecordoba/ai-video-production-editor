/**
 * One film to compare what every way out makes of it (#101, #125): three tracks of pictures and three of sounds, with
 * trims, gaps, clips that touch, a still, a retimed clip and one that covers another. Every picture has its number drawn
 * in bars of black and white, and every sound is a short beep of its own tone, so that a render tells where each came from.
 */
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { projectFileUrl } from '../../src/utils/fileUrl.ts';

const run = promisify(execFile);
export const BARS = 12;
export const WIDTH = BARS * 16;
export const HEIGHT = 108;
const FRAMES = 120;
/** The number drawn in a picture: 256 for each file, plus its frame. A black one is 0. */
export const PICTURES = { a: 1, b: 2, c: 3, d: 4, e: 5, still: 6 };
/** The tone of each sound and the second of its file where it is heard. */
export const BEEPS = { voice: { tone: 1000, at: 1 }, bell: { tone: 2500, at: 0.5 }, air: { tone: 4000, at: 0.7 }, b: { tone: 6000, at: 0.6 } };
export const BEEP_SECONDS = 0.05;
export const RATES = { 23.976: '24000/1001', 24: '24', 25: '25', 29.97: '30000/1001', 30: '30' };

const bars = (picture) => `geq=lum='if(bitand(${picture * 256}+N\\,pow(2\\,floor(X/16)))\\,235\\,16)':cb=128:cr=128`;
const beep = ({ tone, at }, seconds) => `aevalsrc='0.8*sin(2*PI*${tone}*t)*between(t\\,${at}\\,${at + BEEP_SECONDS})':s=48000:d=${seconds}`;

/** Makes the film at one rate in an empty folder: its project, and its files with awkward names. */
export const makeSameFilm = async (folder, fps, ffmpeg) => {
  const rate = RATES[fps];
  const exact = Number(rate.split('/')[0]) / Number(rate.split('/')[1] ?? 1);
  mkdirSync(join(folder, 'media'), { recursive: true });
  const make = (name, ...args) => run(ffmpeg, ['-v', 'error', '-y', ...args, join(folder, 'media', name)]);
  const picture = (id) => ['-f', 'lavfi', '-i', `color=s=${WIDTH}x${HEIGHT}:r=${rate}:d=${(FRAMES + 1) / exact},format=yuv420p,${bars(PICTURES[id])}`, '-frames:v', String(FRAMES), '-c:v', 'libx264', '-crf', '12', '-g', '12'];
  const files = { a: 'á #1 & más.mp4', b: 'b.mp4', c: 'c.mov', d: 'd 100%.mp4', e: 'e.mp4', still: 'still.png', voice: 'voice.wav', bell: 'bell ñ.wav', air: 'air.wav' };
  await Promise.all([
    make(files.a, ...picture('a')), make(files.c, ...picture('c'), '-timecode', '10:00:00:00'), make(files.d, ...picture('d')), make(files.e, ...picture('e')),
    make(files.b, '-f', 'lavfi', '-i', beep(BEEPS.b, FRAMES / exact), ...picture('b'), '-c:a', 'aac'),
    make(files.still, '-f', 'lavfi', '-i', `color=s=${WIDTH}x${HEIGHT},format=yuv420p,${bars(PICTURES.still)}`, '-frames:v', '1'),
    ...['voice', 'bell', 'air'].map((id) => make(files[id], '-f', 'lavfi', '-i', beep(BEEPS[id], 10))),
  ]);
  const t = (frames) => frames / exact;
  const clip = (id, trackId, mediaId, start, end, first = 0, more = {}) => {
    const speed = more.speed ?? 1;
    return { id, trackId, mediaId, start: t(start), end: t(end), duration: t(end - start), sourceIn: t(first), sourceOut: t(first + (end - start) * speed), speed, effect: null, ...more };
  };
  const project = {
    version: 3,
    mediaItems: Object.entries(files).map(([id, name]) => ({
      id, name, type: id === 'still' ? 'image' : id in PICTURES ? 'video' : 'audio', source: 'upload', path: `media/${name}`, url: projectFileUrl(folder, `media/${name}`), duration: id in PICTURES ? t(FRAMES) : 10,
    })),
    timelineTracks: ['v1', 'v2', 'v3', 'a1', 'a2', 'a3'].map((id) => ({ id, name: id.toUpperCase(), type: id.startsWith('v') ? 'video' : 'audio', isLocked: false, isMuted: false })),
    timelineClips: [
      clip('open', 'v1', 'a', 0, 48, 10), clip('after-gap', 'v1', 'b', 60, 110, 5), clip('touching', 'v1', 'c', 110, 150, 70),
      clip('over', 'v2', 'd', 30, 70), clip('still', 'v2', 'still', 120, 130), clip('off', 'v2', 'd', 0, 20, 0, { disabled: true }),
      clip('top', 'v3', 'e', 64, 76, 33), clip('fast', 'v3', 'a', 135, 145, 21, { speed: 2 }),
      clip('voice', 'a1', 'voice', 0, 150), clip('bell', 'a2', 'bell', 20, 60, 5, { volume: 0.5 }), clip('air', 'a3', 'air', 100, 140, 3),
    ],
    markers: [{ id: 'm1', time: t(30), name: 'Act <1> & "two"', color: 'red' }, { id: 'm2', time: t(112), name: 'End', duration: t(10) }],
  };
  return { folder, fps, exact, frames: 150, files, project };
};

/** The picture on top at every frame, worked out from the clips by the rule of the player: the number drawn in it, 0 for black. */
export const expectedPictures = ({ project, exact, frames }) => Array.from({ length: frames }, (_, frame) => {
  const time = (frame + 0.5) / exact;
  const [top] = project.timelineClips
    .filter((clip) => !clip.disabled && clip.trackId.startsWith('v') && clip.start <= time && time < clip.end)
    .sort((a, b) => (a.trackId === b.trackId ? b.start - a.start : a.trackId < b.trackId ? 1 : -1));
  if (!top) return 0;
  const first = Math.round(top.start * exact);
  return PICTURES[top.mediaId] * 256 + (top.mediaId === 'still' ? 0 : Math.round(top.sourceIn * exact) + Math.floor((frame - first) * top.speed + 1e-6));
});
