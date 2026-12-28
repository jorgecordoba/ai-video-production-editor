/**
 * The basic timeline (#108), as a person uses it: media to three tracks of pictures and three of sounds, cuts, trims,
 * volumes, a saved frame, one MP4 and the files for DaVinci Resolve. Needs a display and `npm run build`.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { makeSameFilm } from '../fixtures/same-film.mjs';
import { ROOT, clean, goToWorkspace, openProject, startApp, tempFolder } from './lib.mjs';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const folder = tempFolder('edit #1');
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
const readProject = () => JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'));
let studio;
try {
  const film = await makeSameFilm(folder, 24, ffmpeg);
  const track = (id) => ({ id, type: id.startsWith('v') ? 'video' : 'audio', isLocked: false, isMuted: false });
  writeFileSync(join(folder, 'project.json'), JSON.stringify({ version: 3, mediaItems: film.project.mediaItems, timelineTracks: [track('v1'), track('a1')], timelineClips: [] }));
  studio = await startApp({ localStorage: { autosave_settings_v1: JSON.stringify({ enabled: false }) } });
  const { page } = studio;
  const at = (id) => page.locator(`[data-automation-id="${id}"]`);
  const clips = page.locator('[data-automation-id^="edit.clip."][class*="nle-clip"]');
  const save = async () => {
    const before = readProject().savedAt;
    for (let tries = 0; readProject().savedAt === before; tries += 1) {
      assert.ok(tries < 100, 'the project was not saved');
      if (tries % 10 === 0) await page.keyboard.press('Control+s');
      await page.waitForTimeout(100);
    }
    return readProject();
  };
  /** Each track with its clips, in frames: media, start, end, first frame of the file. */
  const cut = ({ timelineTracks, timelineClips }) => timelineTracks.map(({ id }) => timelineClips.filter((clip) => clip.trackId === id).sort((a, b) => a.start - b.start)
    .map((clip) => [clip.mediaId, ...[clip.start, clip.end, clip.sourceIn ?? 0].map((time) => Math.round(time * 24))]));
  const seek = async (timecode) => {
    await at('edit.playhead.time').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(timecode);
    await page.keyboard.press('Enter');
  };

  await openProject(studio, folder);
  await goToWorkspace(page, 'edit');
  for (const type of ['video', 'audio']) {
    await at(`edit.addTrack.${type}`).click();
    await at(`edit.addTrack.${type}`).click();
    assert.ok(await at(`edit.addTrack.${type}`).isDisabled(), `three ${type} tracks at most`);
  }

  // Two shots one after another, a cut in the first, and what was cut out removed with its gap.
  await at('edit.media.a').dblclick();
  await at('edit.media.b').dblclick();
  await at('edit.media.voice').dblclick();
  assert.equal(await clips.count(), 3);
  await seek('00:00:02:00');
  await clips.first().click();
  await page.keyboard.press('c');
  assert.equal(await clips.count(), 4);
  await seek('00:00:03:00');
  await page.keyboard.press('Shift+Delete');
  let saved = await save();
  assert.deepEqual(cut(saved).slice(0, 2).map((line) => line.length), [saved.timelineTracks[0].type === 'video' ? 2 : 0, saved.timelineTracks[1].type === 'audio' ? 1 : 0]);
  const [first, second] = cut(saved)[0];
  assert.ok([first, second].some(([media]) => media === 'b') && second[1] === first[2], `the gap is closed: ${JSON.stringify([first, second])}`);

  // An undo brings it back and a redo takes it away.
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => document.querySelectorAll('.nle-clip').length === 4);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(() => document.querySelectorAll('.nle-clip').length === 3);

  // Its right edge dragged to the left: the clip is shorter, and nothing else moves.
  const box = await clips.nth(1).boundingBox();
  await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 5 });
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await at('edit.clip.volume').fill('40');
  await page.screenshot({ path: join(ROOT, 'test-results/edit-page.png') });
  // The picture at the playhead, as an image of the project.
  await seek('00:00:01:00');
  await at('edit.saveFrame').click();
  await page.getByTestId('edit-notice').getByText(/_frame_/).waitFor();
  const images = () => readdirSync(join(folder, 'media'), { recursive: true }).filter((name) => /_frame_.*\.png$/.test(name));
  assert.equal(images().length, 1);
  saved = await save();
  const trimmed = saved.timelineClips.find((clip) => clip.volume === 0.4);
  assert.ok(trimmed && trimmed.end - trimmed.start < 3.5, JSON.stringify(trimmed));
  assert.ok(Math.abs((trimmed.end - trimmed.start) * 24 % 1) < 0.01 || Math.abs((trimmed.end - trimmed.start) * 24 % 1) > 0.99, 'on a whole frame');

  // One file, as long as the timeline, and no other is written over.
  const frames = Math.round(Math.max(...saved.timelineClips.map((clip) => clip.end)) * 24);
  await at('edit.deliver').click();
  await at('export.size').selectOption({ index: 2 });
  await at('export.filename').fill('Ma película');
  const exported = async (name) => {
    await at('export.start').click();
    await at('export.status').getByText(name).waitFor().catch(async (error) => { throw new Error(`${await at('export.page').innerText()}\n${error.message}`); });
    const { stdout } = await promisify(execFile)(ffmpeg, ['-v', 'error', '-i', join(folder, 'exports', name), '-map', '0:v', '-f', 'framemd5', '-'], { maxBuffer: 1e7 });
    return stdout.split('\n').filter((line) => /^\d/.test(line)).length;
  };
  assert.equal(await exported('Ma película.mp4'), frames);
  const names = readdirSync(join(folder, 'exports'));
  assert.deepEqual(names, ['Ma película.mp4'], 'no other file is left');
  await at('export.start').click();
  for (let tries = 0; readdirSync(join(folder, 'exports')).filter((name) => name.endsWith('.mp4') && !name.startsWith('.')).length < 2; tries += 1) {
    assert.ok(tries < 300, 'a second export keeps the first');
    await page.waitForTimeout(100);
  }
  for (const format of ['fcpxml', 'otio']) {
    await at(`export.${format}`).click();
    await at('export.handoff.status').getByText(`Ma película.${format}`).waitFor();
    assert.match(readFileSync(join(folder, 'deliver', `Ma película.${format}`), 'utf8'), /media/);
  }
  assert.ok(JSON.parse(readFileSync(join(folder, 'deliver/Ma película.fcpxml.paths.json'), 'utf8')).files.every(({ path }) => existsSync(path)));
  await page.screenshot({ path: join(ROOT, 'test-results/export-page.png') });

  // A file imported now plays from memory: once the project is saved, it is exported from there.
  const other = join(folder, 'other.mp4');
  await promisify(execFile)(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=160x90:r=24', '-frames:v', '24', '-pix_fmt', 'yuv420p', other]);
  await goToWorkspace(page, 'edit');
  const count = await clips.count();
  await page.locator('.nle-media input[type="file"]').setInputFiles(other);
  await page.locator('.nle-media__item', { hasText: 'other.mp4' }).dblclick();
  await page.waitForFunction((least) => document.querySelectorAll('.nle-clip').length > least, count);
  saved = await save();
  const last = Math.round(Math.max(...saved.timelineClips.map((clip) => clip.end)) * 24);
  await at('edit.deliver').click();
  await at('export.filename').fill('With import');
  assert.equal(await exported('With import.mp4'), last);
  await at('export.fcpxml').click();
  await at('export.handoff.status').getByText('With import.fcpxml').waitFor();

  // Undo brings a clip back with its track.
  await goToWorkspace(page, 'edit');
  const { trackId } = saved.timelineClips.find((clip) => !['a', 'b', 'voice'].includes(clip.mediaId));
  const onTrack = saved.timelineClips.filter((clip) => clip.trackId === trackId).length;
  for (let left = onTrack; left; left -= 1) {
    await page.locator(`[data-track-id="${trackId}"] .nle-clip`).first().click();
    await page.keyboard.press('Delete');
  }
  await page.locator(`:has(> [data-track-id="${trackId}"]) .nle-track__remove`).click();
  await page.waitForFunction((id) => !document.querySelector(`[data-track-id="${id}"]`), trackId);
  for (let left = onTrack + 1; left; left -= 1) await page.keyboard.press('Control+z');
  await page.waitForFunction(([id, clipsThere]) => document.querySelectorAll(`[data-track-id="${id}"] .nle-clip`).length === clipsThere, [trackId, onTrack]);
  assert.deepEqual(studio.errors, []);
  console.log('ok - cuts, trims, volume, a saved frame, one MP4 and the files for Resolve');
} finally {
  await studio?.close();
  clean(folder);
}
