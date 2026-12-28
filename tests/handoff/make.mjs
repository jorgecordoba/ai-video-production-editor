/** Makes the film at one rate and exports it in every way, without network. With `server`, the local server makes them over HTTP (#117). Prints where everything is, as JSON. */
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFcpxml } from '../../src/utils/fcpxmlExport.ts';
import { buildOpenTimelineIO } from '../../src/utils/openTimelineIOExport.ts';
import { sequenceFromShots, sequenceFromTimeline } from '../../src/utils/sequence.ts';
import { clipFileUrl, desktopSequenceSources } from '../../src/utils/sequenceSources.ts';
import { HEIGHT, WIDTH, expectedPictures, makeSameFilm } from '../fixtures/same-film.mjs';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');
const { readMediaFacts } = require('../../server/services/media-facts.js');
const { exportFilm } = require('../../server/services/film-export.js');

/** The same project folder as Resolve sees it: here, on Windows, on a network share and outside a container. */
const HOSTS = { here: '', windows: 'D:\\Films\\Same Film ñ', share: '\\\\nas\\films\\Same Film', container: '/srv/films/Same Film' };

const [work, rate, by] = process.argv.slice(2);
const folder = join(work, `Película #1 & más ${rate}`);
mkdirSync(folder, { recursive: true });
const film = await makeSameFilm(folder, Number(rate), ffmpeg);
const { project } = film;
const startServer = async () => {
  const [{ startStudioServer }, { connectHttpBackend }] = await Promise.all([import('../../server/studioServer.ts'), import('../../src/backend/httpAdapter.ts')]);
  const dist = join(work, `dist-${rate}`);
  mkdirSync(dist);
  const server = await startStudioServer({ dataFolder: join(work, `data-${rate}`), dist, roots: [folder], port: 0, env: {} });
  const opened = await fetch(server.startAddress(), { redirect: 'manual' });
  const headers = { cookie: opened.headers.get('set-cookie').split(';')[0], origin: server.origin, 'sec-fetch-site': 'same-origin' };
  const { client, close } = await connectHttpBackend(`${server.origin}/api/v1`, opened.headers.get('location').split('=')[1], (address, init) => fetch(address, { ...init, headers: { ...init?.headers, ...headers } }));
  await client.project.loadProject({ folderPath: folder, ask: true });
  return { client, stop: async () => { close(); await new Promise((resolve) => { setTimeout(resolve, 50); }); await server.close(); } };
};
const looked = new Map();
const sources = {
  ...desktopSequenceSources(folder),
  look: ({ path }) => {
    if (!looked.has(path)) looked.set(path, readMediaFacts(ffmpeg, join(folder, path)).then((facts) => ({ exists: statSync(join(folder, path)).isFile(), ...facts })));
    return looked.get(path);
  },
};
const timeline = await sequenceFromTimeline({ projectName: 'Same <film> & "co"', fps: film.fps, width: WIDTH, height: HEIGHT, mediaItems: project.mediaItems, timelineClips: project.timelineClips, timelineTracks: project.timelineTracks, markers: project.markers }, sources);
const shots = ['c', 'a', 'b'].map((id, index) => ({ shot: index + 1, sceneNumber: index < 2 ? 1 : 2, description: id, videoUrl: project.mediaItems.find((item) => item.id === id).url }));
const rough = await sequenceFromShots({ projectName: 'Rough cut', shots }, sources);

if (by === 'server') writeFileSync(join(folder, 'project.json'), JSON.stringify({ version: 3, name: 'Same film', ...project }));
const http = by === 'server' ? await startServer() : null;
const size = { width: WIDTH, height: HEIGHT, fps: film.fps };
const exports = [];
for (const [cut, sequence] of Object.entries({ timeline, rough })) {
  for (const [host, hostFolder] of Object.entries(HOSTS)) {
    if (cut === 'rough' && host !== 'here') continue;
    if (http && cut === 'timeline') {
      const before = readdirSync(join(folder, 'media'), { recursive: true }).length;
      const { files } = await http.client.handoff.write({ folderPath: folder, project, formats: ['fcpxml', 'otio'], settings: { filename: `${cut}-${host}-${rate}`, ...size }, hostFolder });
      if (readdirSync(join(folder, 'media'), { recursive: true }).length !== before) throw new Error('The media were copied.');
      const paths = JSON.parse(readFileSync(join(folder, files[2]), 'utf8'));
      const used = new Set([...sequence.video, ...sequence.audio].flatMap(({ clips }) => clips.map(({ path }) => path)));
      if (paths.files.length !== used.size || !paths.files.every(({ inProject, path }) => used.has(inProject) && existsSync(join(folder, inProject)) && path.startsWith(hostFolder || folder))) throw new Error(`The list of files is not that of the film: ${JSON.stringify(paths)}`);
      for (const kind of ['fcpxml', 'otio']) {
        const file = join(work, `${cut}-${host}-${rate}.${kind}`);
        copyFileSync(join(folder, `deliver/${cut}-${host}-${rate}.${kind}`), file);
        exports.push({ cut, host, kind, file });
      }
      continue;
    }
    const url = clipFileUrl(folder, hostFolder);
    for (const [kind, text] of Object.entries({ fcpxml: buildFcpxml(sequence, url), otio: buildOpenTimelineIO(sequence, url) })) {
      const file = join(work, `${cut}-${host}-${rate}.${kind}`);
      writeFileSync(file, text);
      exports.push({ cut, host, kind, file });
    }
  }
}
const settings = { ...size, filename: 'film', quality: 'high' };
let mp4;
if (http) {
  const seen = [];
  http.client.project.onExportProgress(({ percent }) => seen.push(percent));
  const made = await http.client.project.exportFilm({ folderPath: folder, project, settings, jobId: 'film' });
  if (!made.ok || !seen.length) throw new Error(made.error ?? 'The export did not tell its progress.');
  mp4 = made.outputPath;
} else mp4 = (await exportFilm(folder, project, settings)).outputPath;
await http?.stop();
writeFileSync(join(work, `film-${rate}.json`), JSON.stringify({ folder, rate: Number(rate), frames: film.frames, pictures: expectedPictures(film), files: film.files, hosts: HOSTS, sequences: { timeline, rough }, exports, mp4 }));
