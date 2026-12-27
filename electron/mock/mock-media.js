/**
 * The pictures, videos and sounds of the mock mode (#124). Each says what it is in the picture itself and inside the
 * file (`MARK`, read back by `isMockFile`), so that it cannot pass for a real take. Everything about one is in its id:
 * the same id makes the same file, also after the app was closed.
 */
const { spawn } = require('node:child_process');
const { open } = require('node:fs/promises');
const zlib = require('node:zlib');

const MARK = 'AI Video Studio mock media';
const KINDS = { v: 'video', i: 'image', a: 'audio' };
const MOST_PIXELS = 2560;
const MOST_SECONDS = { v: 120, i: 0.5, a: 600 };
const OUTCOMES = ['ok', 'moderation', 'quota', 'server'];

const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(-40).replace(/^-+|-+$/g, '');
/** At most 128 letters, digits and hyphens: what Runway's ids are. */
const writeId = ({ kind, seconds, width, height, count, outcome, readyAt, seed, model }) =>
  `mock-${kind[0]}-${Math.round(seconds * 10)}-${width}x${height}-${count}-${outcome}-${Math.round(readyAt).toString(36)}-${seed}-${slug(model) || 'model'}`;
const readId = (text) => {
  const parts = /mock-([via])-(\d{1,4})-(\d{2,4})x(\d{2,4})-(\d)-([a-z]+)-([0-9a-z]{1,10})-([0-9a-f]{4})-([a-z0-9-]{1,40})/.exec(text);
  if (!parts || !OUTCOMES.includes(parts[6])) return null;
  const [id, kind, tenths, width, height, count, outcome, readyAt, seed, model] = parts;
  // The id can come from a project of somebody else: nothing larger than what this mode makes.
  if (Math.max(width, height) > MOST_PIXELS || Math.min(width, height) < 64 || width % 2 || height % 2) return null;
  return { id, kind: KINDS[kind], seconds: Math.min(MOST_SECONDS[kind], Math.max(0.5, tenths / 10)), width: Number(width), height: Number(height), count: Number(count), outcome, readyAt: parseInt(readyAt, 36), seed, model };
};

// 5 × 7 letters, a row per number: ffmpeg-static has no text of its own.
const LETTERS = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 27, 17], X: [17, 17, 10, 4, 10, 17, 17], Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 6, 8, 16, 31], 3: [30, 1, 1, 14, 1, 1, 30], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12], '-': [0, 0, 0, 14, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12],
};

/** A still in raw RGB: a colour of its own, stripes and what it is. */
const drawLabel = ({ width, height, lines, hue }) => {
  const pixels = Buffer.alloc(width * height * 3);
  const base = [0, 1, 2].map((channel) => 60 + Math.round(40 * Math.cos(((hue + channel * 120) * Math.PI) / 180)));
  const stripe = Math.max(8, Math.round(Math.min(width, height) / 12));
  for (let y = 0, at = 0; y < height; y += 1) for (let x = 0; x < width; x += 1, at += 3) {
    const lift = Math.floor((x + y) / stripe) % 2 ? 0 : 18;
    pixels[at] = base[0] + lift; pixels[at + 1] = base[1] + lift; pixels[at + 2] = base[2] + lift;
  }
  const longest = Math.max(...lines.map(({ length }) => length));
  const size = Math.max(1, Math.floor(Math.min((width * 0.9) / (longest * 6), (height * 0.7) / (lines.length * 10))));
  const top = Math.floor((height - lines.length * 10 * size) / 2);
  lines.forEach((line, row) => [...line].forEach((letter, column) => (LETTERS[letter] ?? []).forEach((bits, y) => {
    for (let x = 0; x < 5; x += 1) if (bits & (16 >> x)) {
      const left = Math.floor((width - line.length * 6 * size) / 2) + (column * 6 + x) * size;
      for (let dy = 0; dy < size; dy += 1) {
        const from = ((top + (row * 10 + y) * size + dy) * width + left) * 3;
        pixels.fill(255, from, from + size * 3);
      }
    }
  })));
  return pixels;
};

const AT_ONCE = 2;
const MOST_WAITING = 50;
const TIMEOUT_MS = 60_000;
let running = 0;
const waiting = [];
/** A few at a time: a picture that waits is not drawn yet. */
const inTurn = async (work) => {
  if (running >= AT_ONCE) {
    if (waiting.length >= MOST_WAITING) throw new Error('too many files at once.');
    await new Promise((go) => { waiting.push(go); });
  } else running += 1;
  try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else running -= 1; }
};
const run = (ffmpeg, args, input) => new Promise((resolve, reject) => {
  const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args, 'pipe:1'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout: TIMEOUT_MS, killSignal: 'SIGKILL' });
  const out = [];
  let problem = '';
  child.stdout.on('data', (part) => out.push(part));
  child.stderr.on('data', (part) => { problem = `${problem}${part}`.slice(-2000); });
  child.stdin.on('error', () => undefined);
  child.on('error', reject);
  child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`Mock media: ${problem || code}`))));
  child.stdin.end(input);
});

/** A PNG says what it is in a text block, before its end. */
const markPng = (png) => {
  const data = Buffer.from(`tEXtComment\0${MARK}`, 'latin1');
  const block = Buffer.alloc(data.length + 8);
  block.writeUInt32BE(data.length - 4, 0);
  data.copy(block, 4);
  block.writeUInt32BE(zlib.crc32(data), data.length + 4);
  // After the signature and the header, which are always 33 bytes.
  return Buffer.concat([png.subarray(0, 33), block, png.subarray(33)]);
};

const tone = (seed) => 220 + (parseInt(seed, 16) % 24) * 20;
/** The file of an id; `index` tells apart several of one request. */
const makeMedia = (ffmpeg, spec, index = 0) => inTurn(async () => {
  const { kind, seconds, width, height, seed, model } = spec;
  const mark = ['-metadata', `comment=${MARK}`];
  if (kind === 'audio') {
    return { type: 'audio/mpeg', body: await run(ffmpeg, ['-f', 'lavfi', '-i', `sine=f=${tone(seed)}:r=44100:d=${seconds}`, '-af', 'volume=0.3', '-c:a', 'libmp3lame', '-b:a', '96k', ...mark, '-f', 'mp3']) };
  }
  const lines = ['MOCK', model.toUpperCase(), `${kind === 'video' ? `${seconds} S - ` : ''}${width}X${height}${spec.count > 1 ? ` - ${index + 1}` : ''}`, 'NOTHING WAS PAID'];
  const label = drawLabel({ width, height, lines, hue: (parseInt(seed, 16) + index * 67) % 360 });
  const raw = ['-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', `${width}x${height}`];
  if (kind === 'image') return { type: 'image/png', body: markPng(await run(ffmpeg, [...raw, '-i', 'pipe:0', '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe'], label)) };
  const thick = Math.max(4, Math.round(height / 60));
  return { type: 'video/mp4', body: await run(ffmpeg, [
    ...raw, '-framerate', '24', '-i', 'pipe:0', '-f', 'lavfi', '-i', `color=white:s=${width}x${thick}:r=24:d=${seconds}`, '-f', 'lavfi', '-i', `sine=f=${tone(seed)}:r=48000:d=${seconds}`,
    // A bar that fills up, so that a cut and the playhead can be seen.
    '-filter_complex', `[0:v]loop=-1:1:0,setpts=N/(24*TB)[still];[still][1:v]overlay=x='-w+w*t/${seconds}':y=H-h:shortest=1,format=yuv420p[v];[2:a]volume=0.1[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'stillimage', '-g', '24', '-c:a', 'aac', ...mark, '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4',
  ], label) };
});

const END_BYTES = 64 * 1024;
/** Whether a file is one of these: they say it near one of their ends, whichever way they were saved. */
const isMockFile = async (file) => {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    for (const at of new Set([0, Math.max(0, size - END_BYTES)])) {
      const part = Buffer.alloc(Math.min(END_BYTES, size));
      const { bytesRead } = await handle.read(part, 0, part.length, at);
      if (part.subarray(0, bytesRead).includes(MARK)) return true;
    }
    return false;
  } finally { await handle.close(); }
};

module.exports = { MARK, OUTCOMES, isMockFile, makeMedia, readId, writeId };
