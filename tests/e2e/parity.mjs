/**
 * What the player of the app shows, against what the exports say (#125): the film of tests/fixtures/same-film.mjs is
 * opened in Edit and walked through frame by frame with the arrow key. `npm run test:handoff` holds FCPXML, OTIO and MP4
 * to the same numbers. Needs a display and `npm run build`.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BARS, expectedPictures, makeSameFilm } from '../fixtures/same-film.mjs';
import { clean, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const folder = tempFolder('same film #1');
const say = (number) => (number ? `file ${number >> 8}, picture ${number & 255}` : 'black');
let studio;
try {
  const film = await makeSameFilm(folder, 24, createRequire(import.meta.url)('ffmpeg-static'));
  writeFileSync(join(folder, 'project.json'), JSON.stringify({ projectName: 'Same film', ...film.project }));
  studio = await startApp();
  const { page } = studio;
  await openProject(studio, folder);
  await goToWorkspace(page, 'edit');
  await page.locator('canvas').first().waitFor();

  /** The number on the canvas, once it is the wanted one or two seconds have gone by. */
  const shown = (wanted) => page.evaluate(async ({ bars, wanted: number }) => {
    const canvas = document.querySelector('canvas');
    const read = () => {
      // The picture keeps its shape, so its bars are somewhere inside the canvas: 16:9 in 16:9 here.
      const { data } = canvas.getContext('2d').getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1);
      return Array.from({ length: bars }, (_, bar) => (data[Math.floor(((bar + 0.5) * canvas.width) / bars) * 4] > 125 ? 2 ** bar : 0)).reduce((sum, bit) => sum + bit, 0);
    };
    const end = performance.now() + 2000;
    let steady = 0;
    while (performance.now() < end && steady < 2) {
      await new Promise((done) => requestAnimationFrame(done));
      steady = read() === number ? steady + 1 : 0;
    }
    return read();
  }, { bars: BARS, wanted });

  await page.keyboard.press('Home');
  const wrong = [];
  for (const [frame, wanted] of expectedPictures(film).entries()) {
    if (frame) await page.keyboard.press('ArrowRight');
    const number = await shown(wanted);
    if (number !== wanted) wrong.push(`${frame}: ${say(number)}, not ${say(wanted)}`);
    if (wrong.length > 15) break;
  }
  assert.deepEqual(wrong, [], 'pictures the player shows and the exports do not');
  console.log(`ok - the player shows the same ${film.frames} pictures as the exports`);
} finally {
  await studio?.close();
  clean(folder);
}
