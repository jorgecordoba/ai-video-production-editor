// `npm start` builds what is missing or old, and nothing else (#122).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ffmpegProblem, installedFfmpegProblem } from '../scripts/check-ffmpeg.mjs';
import { needsBuild } from '../scripts/start-server.mjs';

test('it builds when a build is missing or older than its sources', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'studio-start-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name: string, seconds: number) => { mkdirSync(join(root, name, '..'), { recursive: true }); writeFileSync(join(root, name), ''); utimesSync(join(root, name), seconds, seconds); };
  const settle = () => { for (const name of ['src/hub', 'src', 'server']) utimesSync(join(root, name), 100, 100); };
  put('src/hub/a.ts', 100); put('server/main.ts', 100);
  settle();
  assert.equal(needsBuild(root), true);
  put('dist/index.html', 200);
  assert.equal(needsBuild(root), true, 'the server is missing');
  put('dist-server/main.js', 200);
  assert.equal(needsBuild(root), false);
  put('src/hub/a.ts', 300);
  assert.equal(needsBuild(root), true);
  put('src/hub/a.ts', 100); settle();
  assert.equal(needsBuild(root), false);
  rmSync(join(root, 'src/hub/a.ts'));
  assert.equal(needsBuild(root), true, 'a file was removed');
});

test('the server ends when its terminal is closed (#160)', { skip: process.platform === 'win32' }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'studio-hangup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const server = spawn(process.execPath, ['--no-warnings', '--import', `data:text/javascript,globalThis.__dirname=${JSON.stringify(import.meta.dirname)}`, fileURLToPath(new URL('./main.ts', import.meta.url)), '--no-open', '--no-agents', '--port', '0', '--root', root, '--data', join(root, 'data')], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HOME: root } });
  await new Promise<void>((resolve, reject) => { let text = ''; server.stdout.on('data', (part) => { text += part; if (text.includes('works once')) resolve(); }); server.once('exit', () => reject(new Error(`it did not start: ${text}`))); });
  server.stdout.destroy(); // nobody reads it any more
  const ended = new Promise((resolve) => { server.once('exit', (code, signal) => resolve([code, signal])); });
  server.kill('SIGHUP');
  assert.deepEqual(await ended, [0, null]);
});

test('an FFmpeg that is not the one the app was made with is not started (#279)', (t) => {
  assert.equal(installedFfmpegProblem(), null, 'the one that npm installed');
  const folder = mkdtempSync(join(tmpdir(), 'studio-ffmpeg-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const other = join(folder, 'ffmpeg');
  assert.equal(ffmpegProblem(other), null, 'there is none');
  writeFileSync(other, 'another program');
  assert.match(ffmpegProblem(other, 'linux-x64')!, /not the one this app was made with[\s\S]*npm install/);
  assert.match(ffmpegProblem(other, 'plan9-x64')!, /not the one/);
});
