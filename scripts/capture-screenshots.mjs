#!/usr/bin/env node
/**
 * Takes the screenshots of the README from the built app, in mock mode: no keys, no money, nothing leaves this computer.
 *
 *   npm run build
 *   node scripts/capture-screenshots.mjs [--light]
 *
 * It opens a small film made here (its pictures too) in Chrome, or in STUDIO_BROWSER. Output: docs/assets/screenshots/.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { clean, goToPhase, goToWorkspace, openProject, startApp, tempFolder } from '../tests/e2e/lib.mjs';
import { makeProject } from '../tests/fixtures/make-projects.mjs';

const OUT = resolve(import.meta.dirname, '../docs/assets/screenshots');
const THEME = process.argv.includes('--light') ? 'light' : 'dark';
const SCRIPT = `INT. LIGHTHOUSE KITCHEN - DAWN

Salt-stained windows. A kettle ticks on a cold stove. MARA (40s, weathered, precise) unrolls a tide chart across the table and pins it with a chipped mug.

MARA
(to herself)
Three hours before the water turns.

The radio crackles. A voice, half static.

RADIO VOICE (V.O.)
Harbour to Point Ness. Do you copy?

EXT. CLIFF PATH - CONTINUOUS

Wind flattens the grass. Mara climbs toward the lamp room. Far below, a small boat fights the swell.

MARA
Hold on. I see you.

INT. LAMP ROOM - MOMENTS LATER

She throws the breaker. The great lens begins to turn, throwing a blade of light across the black water.
`;
const SCENES = [
  { place: 'Lighthouse kitchen', slugline: 'INT. LIGHTHOUSE KITCHEN - DAWN', shots: ['The kettle and the tide chart in the first light', 'Mara pins the chart with a chipped mug'] },
  { place: 'Cliff path', slugline: 'EXT. CLIFF PATH - CONTINUOUS', shots: ['Mara climbs, the lighthouse above her', 'A small boat fights the swell'] },
  { place: 'Lamp room', slugline: 'INT. LAMP ROOM - MOMENTS LATER', shots: ['The great lens begins to turn', 'A blade of light across the black water'] },
];
const SKIES = [['#f0a36b', '#5b4a7a'], ['#f6c28b', '#7d6a8f'], ['#a9b8c9', '#4a5a70'], ['#7f94a8', '#2c3a4d'], ['#33415e', '#0d1424'], ['#1f2b45', '#070b16']];
/** A lighthouse over the sea, at another hour in each shot. */
const drawing = (index) => {
  const [low, high] = SKIES[index % SKIES.length];
  const [x, size, beam] = [260 + ((index * 330) % 760), 0.8 + (index % 3) * 0.3, index >= 3];
  const wave = (y, color) => `<path d="M0 ${y} ${Array.from({ length: 9 }, (_, step) => `Q${step * 160 + 80} ${y + (step % 2 ? 22 : -22)} ${(step + 1) * 160} ${y}`).join(' ')} V720 H0Z" fill="${color}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${high}"/><stop offset="1" stop-color="${low}"/></linearGradient><linearGradient id="b"><stop stop-color="#fff3c4" stop-opacity=".85"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></linearGradient></defs>
<rect width="1280" height="720" fill="url(#s)"/><circle cx="${1100 - index * 120}" cy="${170 + index * 22}" r="46" fill="#fff" opacity=".55"/>${wave(500, '#27405a')}
<path d="M${x - 330} 720 L${x - 210} 520 L${x - 70} 455 L${x + 90} 450 L${x + 240} 560 L${x + 330} 720Z" fill="#161d28"/>
<g transform="translate(${x} 455) scale(${size})">${beam ? '<path d="M0 -236 L900 -350 V-90Z" fill="url(#b)"/>' : ''}<path d="M-34 0 L-22 -210 H22 L34 0Z" fill="#e9e4da"/><path d="M-30 -60 L-27 -110 H27 L30 -60Z M-25 -160 L-22 -205 H22 L25 -160Z" fill="#b5463c"/><rect x="-28" y="-218" width="56" height="9" fill="#10151d"/><rect x="-16" y="-250" width="32" height="32" fill="#ffe9a8"/><path d="M-24 -250 L0 -282 L24 -250Z" fill="#10151d"/></g>
${wave(610, '#1b2d42')}${wave(670, '#121f30')}</svg>`;
};

mkdirSync(OUT, { recursive: true });
const work = tempFolder('screenshots');
const studio = await startApp({ env: { PROVIDER_MODE: 'mock' }, localStorage: { ui_theme_v1: THEME, studio_sidebar_collapsed_v1: 'false' } });
const { page, context } = studio;
const rest = async () => {
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => [...document.images].every((image) => { const { top, bottom } = image.getBoundingClientRect(); return bottom < 0 || top > window.innerHeight || image.naturalWidth > 0; }));
};
const shoot = async (name) => { await rest(); await page.screenshot({ path: join(OUT, `${name}${THEME === 'light' ? '-light' : ''}.png`) }); console.log('saved', name); };
try {
  const canvas = await context.newPage();
  await canvas.setViewportSize({ width: 1280, height: 720 });
  const pictures = [];
  for (let index = 0; index < 6; index += 1) {
    await canvas.setContent(`<style>body{margin:0}</style>${drawing(index)}`);
    pictures.push(await canvas.screenshot());
  }
  await canvas.close();

  const folder = makeProject('legacy', join(work, 'point-ness'));
  const file = join(folder, 'project.json');
  const project = JSON.parse(readFileSync(file, 'utf8'));
  project.name = 'Point Ness';
  Object.assign(project.storyBible, { title: 'Point Ness', logline: 'A lighthouse keeper has three hours to bring the last boat home.', plotBeats: 'The tide chart. The climb. The light.', script: SCRIPT, characters: [{ name: 'Mara', description: 'Keeper of the light, 40s, weathered, precise.' }] });
  const all = SCENES.flatMap(({ place, slugline, shots }, scene) => shots.map((description, index) => ({ place, slugline, scene: scene + 1, index: index + 1, description })));
  project.projectHub.shotPrompts = project.projectHub.shotPrompts.map((shot, index) => {
    const { place, slugline, scene, index: number, description } = all[index];
    writeFileSync(join(folder, shot.imagePath), pictures[index]);
    return { ...shot, sceneNumber: scene, sceneShotNumber: number, shotLabel: `${scene}.${number}`, sceneSlugline: slugline, description, prompt: `${description}. 35 mm, soft side light, muted colours.`, characters: ['Mara'], environment: place };
  });
  project.references = project.references.filter(({ type }, index) => type === 'environment' || index === 0).slice(0, 4).map((ref, index) => {
    writeFileSync(join(folder, ref.imagePath), pictures[index]);
    return index ? { ...ref, name: SCENES[index - 1].place, description: SCENES[index - 1].slugline } : { ...ref, name: 'Mara', description: 'Keeper of the light.' };
  });
  project.mediaItems = pictures.map((picture, index) => {
    const path = `media/images/point-ness-${index + 1}.png`;
    writeFileSync(join(folder, path), picture);
    return { id: `m-${index + 1}`, name: `${all[index].place} ${all[index].index}.png`, type: 'image', source: 'generated', path };
  });
  project.timelineClips = [];
  delete project.reviewData;
  delete project.collaboration;
  writeFileSync(join(folder, 'scripts/script.txt'), SCRIPT);
  writeFileSync(file, JSON.stringify(project));

  await openProject(studio, folder);
  await goToPhase(page, 'script');
  await shoot('studio-script');
  await goToPhase(page, 'storyboard');
  await shoot('studio-storyboard');
  await goToPhase(page, 'filming');
  await shoot('studio-filming');
  await goToWorkspace(page, 'moodboard');
  await page.locator('input[type="file"][multiple]').first().setInputFiles(pictures.map((buffer, index) => ({ name: `board ${index + 1}.png`, mimeType: 'image/png', buffer })));
  await rest();
  await page.getByRole('button', { name: 'Tidy' }).first().click();
  await page.keyboard.press('Control+0');
  await shoot('studio-moodboard');
  await goToWorkspace(page, 'image_gen');
  await shoot('studio-image-gen');
  await goToWorkspace(page, 'video_gen');
  await shoot('studio-video-gen');
  await goToWorkspace(page, 'asset_library');
  await shoot('studio-library');
} finally {
  await studio.close().catch((error) => console.warn(error.message));
  clean(work);
}
