#!/usr/bin/env node
/**
 * The start animations as videos with their sound, in build/brand-preview/: splash-<variant>-<dark|light>.mp4.
 *
 *   node scripts/brand/render-splash-preview.mjs [--variants rec,cut,gels,prism] [--background dark|light]
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PREVIEW_DIR, canvasLib, ensureDir, ffmpegPath, loadTs } from './brand-lib.mjs';

const { SPLASH_VARIANTS, renderSplashFrame, splashDuration } = await loadTs('src/splash/renderSplashFrame.ts');
const { encodeWav, synthStartSound } = await loadTs('src/splash/startSound.ts');

const option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const variants = option('variants', SPLASH_VARIANTS.map(({ id }) => id).join(',')).split(',');
const background = option('background', 'dark');
const [WIDTH, HEIGHT, FPS, RATE] = [1280, 720, 60, 48000];
ensureDir(PREVIEW_DIR);

/** Something like the pages of the app, for the splash to open on. */
const drawApp = (ctx) => {
  const [page, panel, line] = background === 'dark' ? ['#0F1115', '#171A20', '#232833'] : ['#F5F2EB', '#FFFFFF', '#E4DED3'];
  ctx.fillStyle = page; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = panel; ctx.fillRect(0, 0, WIDTH, 40); ctx.fillRect(0, 41, 200, HEIGHT);
  ctx.fillStyle = line;
  for (let row = 0; row < 8; row += 1) { ctx.fillRect(20, 64 + row * 34, 120, 12); ctx.fillRect(240, 80 + row * 72, 700 + (row * 137) % 260, 44); }
};

for (const variant of variants) {
  const wav = join(PREVIEW_DIR, `splash-${variant}-${background}.wav`);
  const file = join(PREVIEW_DIR, `splash-${variant}-${background}.mp4`);
  writeFileSync(wav, encodeWav(synthStartSound(variant, RATE), RATE, 24));
  const ffmpeg = spawn(ffmpegPath(), [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH}x${HEIGHT}`, '-r', String(FPS), '-i', '-', '-i', wav,
    '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(ffmpeg, 'close');
  const canvas = canvasLib.createCanvas(WIDTH, HEIGHT), splash = canvasLib.createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  for (let frame = 0; frame < (splashDuration(variant) + 0.5) * FPS; frame += 1) {
    drawApp(ctx);
    renderSplashFrame(splash.getContext('2d'), frame / FPS, { width: WIDTH, height: HEIGHT, variant, background });
    ctx.drawImage(splash, 0, 0);
    if (!ffmpeg.stdin.write(Buffer.from(ctx.getImageData(0, 0, WIDTH, HEIGHT).data.buffer))) await once(ffmpeg.stdin, 'drain');
  }
  ffmpeg.stdin.end();
  const [code] = await closed;
  rmSync(wav);
  if (code !== 0) throw new Error(`ffmpeg ended with ${code}`);
  console.log(file);
}
