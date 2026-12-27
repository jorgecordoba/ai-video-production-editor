/** Makes the film at one rate and exports it in every way, without network. Prints where everything is, as JSON. */
import { createRequire } from 'node:module';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFcpxml } from '../../src/utils/fcpxmlExport.ts';
import { buildOpenTimelineIO } from '../../src/utils/openTimelineIOExport.ts';
import { sequenceFromShots, sequenceFromTimeline } from '../../src/utils/sequence.ts';
import { clipFileUrl, desktopSequenceSources } from '../../src/utils/sequenceSources.ts';
import { enabledClips } from '../../src/workspaces/edit-pro/clipEnable.ts';
import { HEIGHT, WIDTH, expectedPictures, makeSameFilm } from '../fixtures/same-film.mjs';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');
const { readMediaFacts } = require('../../electron/media-facts.js');
const { renderTimeline } = require('../../electron/ffmpeg-handler.js');

/** The same project folder as Resolve sees it: here, on Windows, on a network share and outside a container. */
const HOSTS = { here: '', windows: 'D:\\Films\\Same Film ñ', share: '\\\\nas\\films\\Same Film', container: '/srv/films/Same Film' };

const [work, rate] = process.argv.slice(2);
const folder = join(work, `Película #1 & más ${rate}`);
mkdirSync(folder, { recursive: true });
const film = await makeSameFilm(folder, Number(rate), ffmpeg);
const { project } = film;
const looked = new Map();
const sources = {
  ...desktopSequenceSources(folder),
  look: ({ path }) => {
    if (!looked.has(path)) looked.set(path, readMediaFacts(ffmpeg, join(folder, path)).then((facts) => ({ exists: statSync(join(folder, path)).isFile(), ...facts })));
    return looked.get(path);
  },
};
const clips = enabledClips(project.timelineClips);
const timeline = await sequenceFromTimeline({ projectName: 'Same <film> & "co"', fps: film.fps, width: WIDTH, height: HEIGHT, mediaItems: project.mediaItems, timelineClips: clips, timelineTracks: project.timelineTracks, markers: project.markers }, sources);
const shots = ['c', 'a', 'b'].map((id, index) => ({ shot: index + 1, sceneNumber: index < 2 ? 1 : 2, description: id, videoUrl: project.mediaItems.find((item) => item.id === id).url }));
const rough = await sequenceFromShots({ projectName: 'Rough cut', shots }, sources);

const exports = [];
for (const [cut, sequence] of Object.entries({ timeline, rough })) {
  for (const [host, hostFolder] of Object.entries(HOSTS)) {
    if (cut === 'rough' && host !== 'here') continue;
    const url = clipFileUrl(folder, hostFolder);
    for (const [kind, text] of Object.entries({ fcpxml: buildFcpxml(sequence, url), otio: buildOpenTimelineIO(sequence, url) })) {
      const file = join(work, `${cut}-${host}-${rate}.${kind}`);
      writeFileSync(file, text);
      exports.push({ cut, host, kind, file });
    }
  }
}
const mp4 = await renderTimeline(folder, { ...project, timelineClips: clips }, {
  width: WIDTH, height: HEIGHT, fps: film.fps, bitrateKbps: 8000, gpuAcceleration: 'off', videoCodec: 'h264', container: 'mp4', bitDepth: 8, colorProfile: 'rec709', filename: 'film.mp4',
  delivery: { outputKind: 'video', audio: { enabled: true, codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 320 } },
}, () => {});
writeFileSync(join(work, `film-${rate}.json`), JSON.stringify({ folder, rate: Number(rate), frames: film.frames, pictures: expectedPictures(film), files: film.files, hosts: HOSTS, sequences: { timeline, rough }, exports, mp4 }));
