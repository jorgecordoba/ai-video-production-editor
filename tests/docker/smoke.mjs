/**
 * The browser version in its container (#122): `node tests/docker/smoke.mjs ADDRESS PROJECTS [INSIDE]`, with the start address
 * from its log, the folder of the projects here, and the same one in the container (/projects). A film goes out as FCPXML,
 * OTIO, MP4 and PDF; the first two must name files of this computer. No network, no keys. Needs a Chrome, or STUDIO_BROWSER.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { connectHttpBackend } from '../../src/backend/httpAdapter.ts';
import { filePathToUrl } from '../../src/utils/fileUrl.ts';
import { makeSameFilm } from '../fixtures/same-film.mjs';

const [address, projects, inside = '/projects'] = process.argv.slice(2);
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const NAME = 'Película #1 & más';
const folder = join(projects, NAME);
mkdirSync(folder);
// Whatever waits for ever is a failure.
setTimeout(() => { console.error('not ok - it took more than 90 seconds'); rmSync(folder, { recursive: true, force: true }); process.exit(1); }, 90_000).unref();
const browser = await chromium.launch({ executablePath: process.env.STUDIO_BROWSER || '/usr/bin/google-chrome' });
let close = () => {};
try {
  const { project, fps } = await makeSameFilm(folder, 24, ffmpeg);
  // As a project made in the container: its files are at its own paths.
  const own = JSON.parse(JSON.stringify(project).replaceAll(filePathToUrl(projects), filePathToUrl(inside)));
  writeFileSync(join(folder, 'project.json'), JSON.stringify({ name: 'Same film', ...own }));

  const page = await (await browser.newContext()).newPage();
  const opened = await page.goto(address);
  await page.getByTestId('project-gate').waitFor();
  const { location } = await (await opened.request().redirectedFrom().response()).allHeaders();
  const cookie = (await page.context().cookies(`${new URL(address).origin}/api/v1`)).map(({ name, value }) => `${name}=${value}`).join('; ');
  const { origin } = new URL(address);
  console.log('ok - the page opens');

  const connected = await connectHttpBackend(`${origin}/api/v1`, location.split('=')[1], (to, init) => fetch(to, { ...init, headers: { ...init?.headers, cookie, origin, 'sec-fetch-site': 'same-origin' } }));
  close = connected.close;
  const { client } = connected;
  const folderPath = `${inside}/${NAME}`;
  await client.project.loadProject({ folderPath, ask: true });
  const settings = { filename: 'film', width: 192, height: 108, fps, quality: 'high' };

  const { files } = await client.handoff.write({ folderPath, project: own, formats: ['fcpxml', 'otio'], settings, hostFolder: '' });
  const texts = files.map((file) => readFileSync(join(folder, file), 'utf8'));
  const named = [...texts[0].matchAll(/src="(file:[^"]+)"/g)].map(([, url]) => url.replaceAll('&amp;', '&'));
  const inOtio = [...texts[1].matchAll(/"target_url": ?"(file:[^"]+)"/g)].map(([, url]) => url);
  assert.ok(named.length >= 8 && inOtio.length >= 8, `files named: ${named.length} and ${inOtio.length}`);
  for (const url of [...named, ...inOtio]) assert.ok(fileURLToPath(url).startsWith(`${folder}/`) && existsSync(fileURLToPath(url)), `${url} is not on this computer`);
  assert.ok(!texts.some((text) => text.includes(`file://${inside}/`)), 'a path of the container was written');
  console.log('ok - FCPXML and OTIO with the paths of this computer');

  const made = await client.project.exportFilm({ folderPath, project: own, settings, jobId: 'film' });
  assert.ok(made.ok, made.error);
  const mp4 = join(folder, made.outputPath.slice(folderPath.length));
  execFileSync(ffmpeg, ['-v', 'error', '-i', mp4, '-f', 'null', '-']);
  console.log('ok - MP4');

  // The page would ask where to keep it.
  client.consent.onQuestion(({ questionId, pick }) => { void client.consent.answer({ questionId, accepted: Boolean(pick), path: `${folderPath}/board.pdf` }); });
  const printed = await client.project.exportStoryboardPdf({ folderPath, defaultFileName: 'board.pdf', html: '<h1>Lluvia 雨</h1>' });
  assert.ok(printed.ok, printed.error);
  assert.equal(readFileSync(join(folder, printed.outputPath.slice(folderPath.length))).subarray(0, 5).toString(), '%PDF-');
  console.log('ok - PDF');
} finally {
  close();
  await browser.close();
  rmSync(folder, { recursive: true, force: true });
}
