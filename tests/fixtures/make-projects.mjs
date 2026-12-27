/**
 * Project folders for the tests: made up, always the same, with no real names, keys or media.
 *
 * - `large`: 60 scenes and 300 shots with a storyboard image each, for the performance numbers.
 * - `legacy`: a project of the desktop editor: timeline with many tracks and effects, 3D, grading, photo…
 *   and fields this app does not know. Nothing of it may be lost by a save.
 * - `moved`: saved in another folder (its Library remembers the old one) and opened from here.
 * - `pending`: closed while paid provider tasks were waiting (`pending-tasks.json`).
 *
 * node tests/fixtures/make-projects.mjs <kind> <folder>
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SAVED_AT = '2026-01-05T10:00:00.000Z';

// ---------------------------------------------------------------- media
const crc32 = (bytes) => {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
};
/** A flat PNG whose colour depends on `seed`, so every file has its own hash. */
export const png = (seed, width = 64, height = 36) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x += 1) row.set([(seed * 53) % 256, (seed * 97) % 256, (seed * 151 + (seed >> 8)) % 256], 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};
/** A silent WAV. */
export const wav = (seconds = 1, rate = 8000) => {
  const data = Buffer.alloc(seconds * rate * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
};

// ---------------------------------------------------------------- pieces
const pad = (value) => String(value).padStart(2, '0');
const PLACES = ['HARBOUR', 'LIGHTHOUSE', 'MARKET', 'WORKSHOP', 'OLD LIBRARY', 'TRAIN PLATFORM'];
const CAST = ['Mara', 'Teo', 'Iris', 'Bruno'];
const heading = (scene) => `${scene % 2 ? 'INT' : 'EXT'}. ${PLACES[scene % PLACES.length]} ${scene} - ${scene % 3 ? 'DAY' : 'NIGHT'}`;
const sceneText = (scene) => {
  const [one, two] = [CAST[scene % 4], CAST[(scene + 1) % 4]];
  return `${heading(scene)}\n\n${one} crosses the room and stops by the window. Rain runs down the glass.\n\n${one.toUpperCase()}\nWe said number ${scene}. We never said when.\n\n${two} puts the lamp down without a word.\n\n${two.toUpperCase()}\nThen we wait here until it is over.\n`;
};
const shotOf = (shot, scene, sceneShotNumber) => ({
  shot,
  sceneNumber: scene,
  sceneShotNumber,
  shotLabel: `${scene}.${sceneShotNumber}`,
  sceneSlugline: heading(scene),
  prompt: `Shot ${shot}: ${CAST[scene % 4]} by the window, soft side light, rain on the glass, 35 mm, muted colours.`,
  description: `${CAST[scene % 4]} waits. Beat ${sceneShotNumber} of scene ${scene}.`,
  characters: [CAST[scene % 4]],
  environment: PLACES[scene % PLACES.length],
  cameraPresetId: 'static',
  motionPrompt: `Slow push in, ${sceneShotNumber} seconds.`,
  imagePath: `media/images/storyboards/shot_${pad(shot)}.png`,
  imageVersionPaths: [`media/images/storyboards/shot_${pad(shot)}.png`],
  selectedVersionIndex: 0,
});
const reference = (name, index, type = 'character') => ({
  id: `ref-${index}`, type, name, description: `${name}, made up for the tests.`, prompt: `Portrait of ${name}, neutral light.`,
  isGenerating: false, imagePath: `media/images/references/ref_${index}.png`, imageVersionPaths: [`media/images/references/ref_${index}.png`], selectedVersionIndex: 0,
});

const projectOf = (name, scenes, shotsPerScene) => {
  const files = {};
  const shotPrompts = [];
  for (let scene = 1; scene <= scenes; scene += 1) {
    for (let index = 1; index <= shotsPerScene; index += 1) {
      const shot = shotPrompts.length + 1;
      shotPrompts.push(shotOf(shot, scene, index));
      files[`media/images/storyboards/shot_${pad(shot)}.png`] = png(shot);
    }
  }
  const references = [...CAST.map((cast, index) => reference(cast, index + 1)), ...PLACES.map((place, index) => reference(place, index + 5, 'environment'))];
  references.forEach((ref, index) => { files[ref.imagePath] = png(1000 + index, 48, 64); });
  const script = Array.from({ length: scenes }, (_, index) => sceneText(index + 1)).join('\n');
  files['scripts/script.txt'] = script;
  return {
    files,
    project: {
      version: 2,
      name,
      savedAt: SAVED_AT,
      storyBible: {
        title: name, logline: 'Two people wait for a storm to pass.', plotBeats: 'Arrival. Wait. Departure.', script,
        characters: CAST.map((cast) => ({ name: cast, description: `${cast}, made up for the tests.` })), productionGuidelines: '',
      },
      references,
      avatars: [],
      mediaItems: [],
      timelineClips: [],
      timelineTracks: [
        { id: 'v1', name: 'V1', type: 'video', isLocked: false, isMuted: false },
        { id: 'a1', name: 'A1', type: 'audio', isLocked: false, isMuted: false },
      ],
      waveformCache: {},
      projectHub: { shotPrompts, lastShotNumber: shotPrompts.length },
    },
  };
};

// ---------------------------------------------------------------- kinds
const large = () => projectOf('Large fixture', 60, 5);

const legacy = () => {
  const { files, project } = projectOf('Legacy fixture', 3, 2);
  files['media/images/still.png'] = png(2001);
  files['media/audio/room-tone.wav'] = wav(2);
  project.mediaItems = [
    { id: 'm-still', name: 'still.png', type: 'image', source: 'upload', path: 'media/images/still.png' },
    { id: 'm-tone', name: 'room-tone.wav', type: 'audio', source: 'upload', duration: 2, path: 'media/audio/room-tone.wav', futureMediaField: { kept: true } },
  ];
  project.timelineTracks = [
    ...[1, 2, 3, 4, 5].map((n) => ({ id: `v${n}`, name: `V${n}`, type: 'video', isLocked: n === 5, isMuted: false })),
    ...[1, 2, 3, 4].map((n) => ({ id: `a${n}`, name: `A${n}`, type: 'audio', isLocked: false, isMuted: n === 4 })),
  ];
  project.timelineClips = [
    { id: 'c1', mediaId: 'm-still', trackId: 'v1', start: 0, end: 2, duration: 2, speed: 1, effect: null },
    {
      id: 'c2', mediaId: 'm-still', trackId: 'v5', start: 2, end: 5, duration: 3, speed: 1.5, effect: 'blur',
      effects: [{ id: 'fx1', effect: 'blur', enabled: true, intensity: 0.5 }],
      speedRamp: { points: [{ source: 0, speed: 1 }, { source: 2, speed: 2 }], ease: 'smooth', audio: 'mute', fit: 'keep' },
      filters: { brightness: 1.1, contrast: 1, saturate: 0.8, hueRotate: 0, grain: 0.2, halation: 0, bloom: 0, vignette: 0.1, lut: 'kodak-2383' },
      fxStack: { nodes: [{ id: 'n1', effectId: 'film-grain', params: { amount: 0.4 } }] },
      keyframes: [
        { id: 'k1', time: 0, value: 0, property: 'opacity', easing: 'linear' },
        { id: 'k2', time: 1, value: 1, property: 'opacity', easing: 'ease-in' },
      ],
      futureClipField: 'kept',
    },
    { id: 'c3', mediaId: 'm-tone', trackId: 'a4', start: 0, end: 2, duration: 2, speed: 1, volume: 0.6, effect: null },
  ];
  project.sequenceMarkers = [{ id: 'mk1', time: 1, name: 'Cut here', color: 'red', comment: '', duration: 0 }];
  project.projectHub.shotPrompts[0].futureShotField = { kept: ['yes'] };
  project.projectHub.futureHubField = 'kept';
  project.projectHub.lastShotNumber = undefined; // as older projects: the number has to be worked out
  project.references[0].futureReferenceField = 7;
  // A 3D world and a blockout of the pages removed in #106.
  Object.assign(project.references[0], { worldProvider: 'worldlabs', worldModelId: 'marble-1.1', worldId: 'w1', worldMeshUrl: 'media/models/lamp.glb', worldGeneratedAt: SAVED_AT, blockoutMeshUrl: 'media/models/blockout.glb', blockoutEngine: 'Rodin 2.5', blockoutGeneratedAt: SAVED_AT });
  project.storyBible.futureBibleField = 'kept';
  project.storyBible.sceneMap = { items: [{ id: 's1', type: 'camera', x: 1, y: 2, storyboardShot: 9 }] };
  project.reviewData = {
    shotAnnotations: [],
    changeRequests: [{ id: 'cr1', targetType: 'shot', targetId: '1', targetName: 'Shot 1', note: 'Warmer light.', status: 'open', createdAt: SAVED_AT }],
    futureReviewField: { kept: true },
  };
  // Areas the plan retires (docs/plans/web-studio-migration-plan.md).
  Object.assign(project, {
    collaboration: { collaborators: [{ id: 'u1', name: 'Reviewer', role: 'editor' }], chatThreads: [], meetingLinks: [], storageLinks: [] },
    avatars: [{ id: 'av1', name: 'Host', imagePath: 'media/images/avatars/host.png', voiceId: 'voice-1' }],
    nodeGraph: { nodes: [{ id: 'n1', type: 'prompt', position: { x: 0, y: 0 }, data: { text: 'A lamp' } }], edges: [] },
    designCanvas: { width: 1080, height: 1920, elements: [{ id: 'e1', type: 'text', text: 'Poster', x: 10, y: 20 }] },
    setDesign: { assets: [{ id: 'sd1', name: 'Lamp', url: 'media/models/lamp.glb', position: [0, 0, 0] }], cameras: [{ id: 'cam1', shotNumber: 41 }] },
    sceneMap: { items: [{ id: 'sm1', type: 'character', label: 'Mara', x: 4, y: 5 }], storyboardShot: 12 },
    previs: { scenes: [{ id: 'pv1', name: 'Blockout', cameras: [] }] },
    sceneWall: { scenes: [], reels: [] },
    worldGen: { worlds: [{ id: 'w1', name: 'Harbour', prompt: 'A harbour' }] },
    moduleExtras: { compositing: { comps: [{ id: 'comp1' }] }, sound: { buses: [{ id: 'b1', gain: 0.5 }] }, unknownModule: { kept: true } },
    futureTopLevel: { kept: { deep: [1, 2, 3] } },
  });
  files['media/images/avatars/host.png'] = png(2002);
  files['media/models/lamp.glb'] = Buffer.from('glTF made up');
  files['media/models/blockout.glb'] = Buffer.from('glTF made up too');
  return { files, project };
};

const moved = () => {
  const { files, project } = projectOf('Moved fixture', 2, 2);
  files['media/images/still.png'] = png(3001);
  // Addresses of the folder it was in before: they lead nowhere now, and are never copied from.
  const before = 'file:///old/place/Moved%20fixture';
  project.mediaItems = [{ id: 'm1', name: 'still.png', type: 'image', source: 'upload', path: 'media/images/still.png', sourceUrl: `${before}/media/images/still.png`, originProjectPath: '/old/place/Moved fixture' }];
  project.timelineClips = [{ id: 'c1', mediaId: 'm1', trackId: 'v1', start: 0, end: 2, duration: 2, speed: 1, effect: null }];
  return { files, project };
};

const pending = () => {
  const { files, project } = projectOf('Pending fixture', 1, 2);
  // Task ids are made up; with no key and no network nothing is asked.
  const task = (id, extra) => ({ taskId: id, provider: 'runway', model: 'gen4.5', kind: 'video', duration: 5, label: 'Made-up task', startedAt: SAVED_AT, ...extra });
  files['pending-tasks.json'] = `${JSON.stringify({ version: 1, shots: [{ shot: 2, tasks: [task('00000000-0000-4000-8000-000000000001')] }], video: [task('00000000-0000-4000-8000-000000000002')] }, null, 2)}\n`;
  return { files, project };
};

/** Saved by a version of the app that does not exist yet. */
const future = () => {
  const { files, project } = projectOf('Future fixture', 1, 2);
  return { files, project: { ...project, version: 4, projectHub: { ...project.projectHub, takesInAnotherPlace: [1, 2] } } };
};

export const FIXTURES = { large, legacy, moved, pending, future };

/** Writes the project in `folder` and returns its path. Only in a new or empty one: it could be somebody's project. */
export const makeProject = (kind, folder) => {
  if (!FIXTURES[kind]) throw new Error(`Unknown project "${kind}". Use one of: ${Object.keys(FIXTURES).join(', ')}.`);
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`${folder} is not empty.`);
  const { files, project } = FIXTURES[kind]();
  for (const [name, content] of Object.entries({ ...files, 'project.json': `${JSON.stringify(project, null, 2)}\n` })) {
    const target = join(folder, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return folder;
};

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [kind, folder] = process.argv.slice(2);
  if (!folder) { console.error('Usage: node tests/fixtures/make-projects.mjs <large|legacy|moved|pending|future> <folder>'); process.exit(1); }
  console.log(makeProject(kind, resolve(folder)));
}
