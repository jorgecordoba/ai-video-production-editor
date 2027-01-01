/**
 * What a media file says of itself: length, size, frames per second, sound and timecode (#99). The exports for editors
 * need the real values, not those a provider promised. Read from what `ffmpeg -i` prints, as the app carries no ffprobe.
 */
const { execFile } = require('child_process');

const NTSC = [[23.98, 24000 / 1001], [29.97, 30000 / 1001], [47.95, 48000 / 1001], [59.94, 60000 / 1001], [119.88, 120000 / 1001]];
const CHANNELS = new Map([['mono', 1], ['stereo', 2], ['2.1', 3], ['3.0', 3], ['quad', 4], ['4.0', 4], ['5.0', 5], ['5.1', 6], ['6.1', 7], ['7.1', 8]]);
const TIMEOUT_MS = 20_000;
/** Formats of one file. Not `image2`: it takes "a%d.png" for a numbered list, and opens files that nobody checked (#271). A playlist or a list of files could lead to any file or computer. */
const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,mpegvideo,m4v,h264,hevc,mxf,flv,asf,ogg,wav,w64,aiff,caf,mp3,aac,flac,ac3,eac3,'
  + 'png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,exr_pipe,dpx_pipe,gif,apng,svg_pipe,jpegxl_pipe';
/**
 * What cameras, editors, phones and the providers make. FFmpeg knows hundreds more, of old games and lost formats, and most of its
 * known memory flaws are in those (JPEG 2000, MagicYUV, ADX, MACE): a file from someone else cannot choose them (#265).
 */
const DECODERS = 'h264,hevc,av1,libdav1d,libaom-av1,vp8,libvpx,vp9,libvpx-vp9,mpeg4,msmpeg4v2,msmpeg4,h263,mpeg1video,mpeg2video,mjpeg,prores,dnxhd,cfhd,dvvideo,qtrle,wmv1,wmv2,wmv3,vc1,theora,flv,'
  + 'rawvideo,v210,ffv1,wrapped_avframe,png,apng,webp,gif,bmp,tiff,exr,dpx,'
  + 'aac,aac_latm,mp3,mp3float,mp2,mp2float,opus,libopus,vorbis,libvorbis,flac,alac,ac3,eac3,'
  + 'pcm_alaw,pcm_mulaw,pcm_u8,pcm_s8,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_f32le,pcm_f32be,pcm_f64le,pcm_f64be,pcm_s16le_planar,pcm_s16be_planar,pcm_s24le_planar,pcm_s32le_planar,pcm_bluray,pcm_dvd,'
  + 'amrnb,amrwb,wmav1,wmav2,wmapro,adpcm_ms,adpcm_ima_wav,adpcm_ima_qt';
/** Of one picture: some 400 MB in memory. A file of some KB can say that it is larger. */
const MOST_PIXELS = 134_217_728;
/** Before `-i` and the file: only that file is read, and only when it is one of those formats, with those decoders. */
const onlyFile = (file) => ['-protocol_whitelist', 'file', '-format_whitelist', FORMATS, '-codec_whitelist', DECODERS, '-max_pixels', String(MOST_PIXELS), '-i', `file:${file}`];
/** Longer files are not read whole to find where their picture ends. */
const MOST_COUNTED_S = 600;

const between = (value, least, most) => (value >= least && value <= most ? value : undefined);
/** The next whole number of frames, when the hundredths that ffmpeg prints are that number. */
const toFrame = (seconds, fps) => {
  const exact = fps ? Math.round(seconds * fps) / fps : 0;
  return exact && Math.abs(exact - seconds) < 0.0051 ? exact : seconds;
};

/** The facts in the text of `ffmpeg -i`. Only from its own lines: a comment inside the file is printed too, further in. */
const parseMediaFacts = (text) => {
  // What is written to is described after what is read.
  const lines = String(text || '').split(/\r?\n/).filter((line) => line.length <= 1000);
  const output = lines.findIndex((line) => /^Output #0/.test(line));
  const input = output < 0 ? lines : lines.slice(0, output);
  const streams = [];
  let length;
  for (const line of input) {
    const stream = /^  Stream #0:\d+(?:\[[^\]]{1,32}\])?(?:\([^)]{1,32}\))?: (Video|Audio|Data|Subtitle|Attachment): (.*)$/.exec(line);
    if (stream) streams.push({ type: stream[1], says: stream[2], more: [] });
    else if (/^    /.test(line)) streams.at(-1)?.more.push(line);
    else length ??= /^  Duration: (\d{1,5}):(\d\d):(\d\d(?:\.\d{1,6})?),/.exec(line);
  }
  const picture = streams.find(({ type, says }) => type === 'Video' && !says.includes('(attached pic)'));
  const sounds = streams.filter(({ type }) => type === 'Audio');
  const facts = { duration: null, hasAudio: sounds.length > 0 };
  if (picture) {
    const size = /[ ,](\d{2,5})x(\d{2,5})(?=[ ,[]|$)/.exec(picture.says);
    const [width, height] = [between(Number(size?.[1]), 16, 16384), between(Number(size?.[2]), 16, 16384)];
    if (width && height) {
      const turned = picture.more.some((line) => /^ {6,8}displaymatrix: rotation of -?(90|270)(?:\.0+)? degrees/.test(line));
      Object.assign(facts, turned ? { width: height, height: width } : { width, height });
    }
    // Some formats keep no average, only the rate of the stream.
    const printed = between(Number((/[ ,]([\d.]+) fps\b/.exec(picture.says) ?? /[ ,]([\d.]+) tbr\b/.exec(picture.says))?.[1]), 1, 1000);
    if (printed) facts.fps = NTSC.find(([short]) => Math.abs(short - printed) < 0.011)?.[1] ?? printed;
  }
  if (sounds.length) {
    const [{ says }] = sounds;
    const layout = / Hz, ([^,(]{1,40})/.exec(says)?.[1]?.trim() ?? '';
    const rate = between(Number(/, (\d{1,7}) Hz/.exec(says)?.[1]), 8000, 384000);
    const channels = CHANNELS.get(layout) ?? between(Number(/^(\d{1,3}) channels/.exec(layout)?.[1]), 1, 16);
    if (rate) facts.audioRate = rate;
    if (channels) facts.audioChannels = channels;
    if (sounds.length > 1) facts.audioStreams = Math.min(sounds.length, 64);
  }
  if (length) facts.duration = toFrame(Number(length[1]) * 3600 + Number(length[2]) * 60 + Number(length[3]), facts.fps);
  // Of the picture, or of the whole file.
  const timecode = [...streams.flatMap(({ more }) => more), ...input].map((line) => /^(?: {4}| {8})timecode\s*: (\d\d:\d\d:\d\d[:;]\d\d)\s*$/.exec(line)?.[1]).find(Boolean);
  if (timecode) facts.timecode = timecode;
  return facts;
};

const run = (ffmpegPath, args) => new Promise((resolve) => {
  execFile(ffmpegPath, ['-hide_banner', '-nostdin', ...args], { timeout: TIMEOUT_MS, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => resolve({ done: !error, text: `${stdout || ''}\n${stderr || ''}` }));
});

/** From the first picture to the end of the last, in the lines of `-f framecrc`: stream, decoded, shown, lasts… */
const pictureLength = (listed, fps) => {
  const [, num, den] = /^#tb 0: (\d+)\/(\d+)/m.exec(listed) ?? [];
  let from = Infinity;
  let to = -Infinity;
  for (const [, shown, lasts] of listed.matchAll(/^0, +-?\d+, +(-?\d+), +(\d+),/gm)) {
    from = Math.min(from, Number(shown));
    to = Math.max(to, Number(shown) + (Number(lasts) || den / num / fps));
  }
  return to > from && num > 0 ? toFrame(((to - from) * num) / den, fps) : 0;
};

/** Reads a file, and only that file. */
const readMediaFacts = async (ffmpegPath, file) => {
  const input = onlyFile(file);
  const facts = parseMediaFacts((await run(ffmpegPath, input)).text);
  // The length is that of the longest stream. A sound that outlasts the picture would end a shot in black.
  if (facts.hasAudio && facts.fps && facts.duration <= MOST_COUNTED_S) {
    // One line for each picture, with its time. Cut short by the time limit, it says nothing.
    const listed = await run(ffmpegPath, ['-v', 'error', ...input, '-map', '0:V:0', '-c', 'copy', '-f', 'framecrc', '-']);
    const seconds = listed.done ? pictureLength(listed.text, facts.fps) : 0;
    if (seconds > 0 && seconds < facts.duration - 0.5 / facts.fps) facts.pictureDuration = seconds;
  }
  return facts;
};

module.exports = { onlyFile, parseMediaFacts, pictureLength, readMediaFacts };
