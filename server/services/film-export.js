/**
 * The film as one MP4 (#108): the clips of the timeline, up to the end of the last one, with the sound of all of them.
 * Every cut falls on a whole picture of the film, so that no black one is left between two clips that touch.
 */
const { messageOfError } = require('./disk-errors');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { ffmpegBinaryPath, inspectVideoStream, resolveExportSourcePath, resolveSourcePath, needsLibvpxAlphaDecode, buildColorMetadataOptions, getFileGuard } = require('./ffmpeg-handler');
const { onlyFile } = require('./media-facts');
const { createHeldFiles } = require('./held-files');
const { realPathOf } = require('./file-access');
const { untilRendererResets } = require('./renderer-lifecycle');
const { placeInFolder } = require('./project-file');
const { basicClip, activeTracks, volumeOfTrack } = require('../../src/playback/basicClip.ts');

const CANCELLED = 'Export cancelled.';
const QUALITIES = {
    high: { crf: 16, preset: 'medium', audio: '320k' },
    standard: { crf: 20, preset: 'medium', audio: '256k' },
    small: { crf: 27, preset: 'fast', audio: '160k' },
};
const SAMPLE_RATE = 48000;
/** A damaged or hostile project could fill the disk or open more files than the system allows. */
const MOST_SECONDS = 24 * 3600;
const MOST_CLIPS = 1000;
/** Of all its images, which stay in memory until the end: some 12 GB. */
const MOST_IMAGE_PIXELS = 4e9;

const number = (value, precision = 9) => Number(value).toFixed(precision).replace(/\.?0+$/, '');
const evenSize = (value, fallback) => Math.round(Math.min(8192, Math.max(16, Number(value) || fallback)) / 2) * 2;

/** 23.976, 29.97 and 59.94 are short for 24000/1001, 30000/1001 and 60000/1001: rounded, an hour would be some frames off. */
const exactRate = (value) => {
    const fps = Math.min(240, Math.max(1, Number(value) || 24));
    const whole = Math.ceil(fps);
    return whole !== fps && [24, 30, 48, 60, 120].includes(whole) && Math.abs(whole * 1000 / 1001 - fps) < 0.006
        ? { fps: whole * 1000 / 1001, text: `${whole * 1000}/1001`, frame: `1001/${whole * 1000}` }
        : { fps, text: number(fps), frame: `1/${number(fps)}` };
};

/**
 * A clip's place in whole frames. Frame `last` belongs to the next clip, so two clips that touch share the boundary, whatever the
 * rounding of their times. Of a clip that starts before 0 s, the frames before it are skipped.
 */
const frameWindow = (start, end, fps) => {
    const asked = Math.round(start * fps);
    const first = Math.max(0, asked);
    const last = Math.max(first + 1, Math.round(end * fps));
    return { first, last, count: last - first, skip: first - asked };
};

/** The name of the file, without a folder nor what a system does not take. */
const fileStem = (name) => String(name || '').replace(/\.mp4$/i, '').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120).trim() || 'film';

/** The first name that nothing has: never over another file. */
const placeFilm = async (film, folder, stem, options) => {
    for (let nth = 1; ; nth += 1) {
        const placed = await placeInFolder(film, folder, `${stem}${nth > 1 ? ` (${nth})` : ''}.mp4`, options);
        if (placed) return placed;
    }
};

/** What is on the timeline, from the bottom to the top, with its file. Throws with everything that has to be put right. */
const planFilm = (folderPath, project) => {
    const list = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);
    const items = new Map(list(project?.mediaItems).map((item) => [item.id, item]));
    const tracks = list(project?.timelineTracks);
    const isOn = activeTracks(tracks);
    const order = new Map(tracks.map((track, index) => [track.id, index]));
    const problems = [];
    const pictures = [];
    const sounds = [];
    for (const saved of list(project?.timelineClips)) {
        const item = items.get(saved.mediaId);
        const clip = basicClip(saved, item);
        if (!clip || clip.end <= 0 || !isOn(clip.trackId, item?.type ?? 'video')) continue;
        const name = `${item?.name || clip.id} @ ${number(clip.start, 2)}s`;
        if (!item) { problems.push(`${name}: its media is missing.`); continue; }
        const source = item.type === 'audio' ? resolveSourcePath(folderPath, item) : resolveExportSourcePath(folderPath, item);
        if (!source) { problems.push(`${name}: its file is missing or offline.`); continue; }
        const volume = clip.volume * volumeOfTrack(tracks[order.get(clip.trackId)]);
        (item.type === 'audio' ? sounds : pictures).push({ clip: { ...clip, volume }, kind: item.type, source });
    }
    if (problems.length) throw new Error(['The film cannot be exported yet:', ...problems.slice(0, 8).map((problem) => `- ${problem}`), ...(problems.length > 8 ? [`- and ${problems.length - 8} more.`] : [])].join('\n'));
    if (!pictures.length) throw new Error(sounds.length ? 'There is only sound on the timeline: add a video or an image.' : 'There is nothing to export: no clip on an active track.');
    if (pictures.length + sounds.length > MOST_CLIPS) throw new Error(`The film has more than ${MOST_CLIPS} clips, too many for one MP4: send it to DaVinci Resolve.`);
    if (![...pictures, ...sounds].every(({ clip }) => clip.start >= -MOST_SECONDS && clip.end <= MOST_SECONDS)) throw new Error('A film can last 24 hours at most: a clip is placed after that.');
    pictures.sort((a, b) => order.get(a.clip.trackId) - order.get(b.clip.trackId) || a.clip.start - b.clip.start || String(a.clip.id).localeCompare(String(b.clip.id)));
    return { pictures, sounds };
};

const pictureFilters = ({ clip, kind, input }, index, { width, height, rate }) => {
    const { fps } = rate;
    const { first, last, count, skip } = frameWindow(clip.start, clip.end, fps);
    // Exactly `count` frames: the last picture is held when the file has fewer than the clip (its sound can be longer, or its
    // stated length rounded), and the rest is cut. `stop` counts frames: `stop_duration` adds nothing without a known rate.
    const holdAndCut = `tpad=stop_mode=clone:stop=${count + skip}${skip ? `,trim=start_frame=${skip}` : ''},trim=end_frame=${count}`;
    const read = kind === 'image'
        ? `fps=${rate.text}`
        // Source times are counted from the cut, wherever the pictures fall: the one before it can still be on screen there, so
        // it is read from a second before (#101). A millisecond early, as the player does (stillTimeOf): some files round the
        // times of their pictures to one. In microseconds first: some files count whole pictures, and the sums would round to them.
        // round=up keeps, for each frame, the last picture at or before its time: the one a player shows.
        // eof_action=pass: a last picture shorter than a frame is kept, so there is one to hold.
        : `settb=AVTB,trim=start=${number(Math.max(0, clip.sourceIn - 1))}:end=${number(clip.sourceOut)},`
            + `setpts=(PTS-${number(Math.min(clip.sourceIn + 0.001, clip.sourceOut - 0.0001))}/TB)/${number(clip.speed)},fps=${rate.text}:start_time=0:round=up:eof_action=pass`;
    // Only what falls inside the frame is enlarged: each clip keeps a picture in memory all along. Cut by the same on both sides,
    // in whole steps of the colour, it stays centred on the same point.
    const seenOf = (side, at) => number(Math.ceil((2 * Math.max(Math.abs(at), Math.abs(1 - at)) * side) / clip.scale) + 4);
    const cropped = clip.scale > 1 ? `,crop=w='iw-4*floor(max(0,iw-${seenOf(width, clip.x / 100)})/4)':h='ih-4*floor(max(0,ih-${seenOf(height, clip.y / 100)})/4)'` : '';
    const size = clip.scale === 1 ? '' : `${cropped},scale=w='max(2,trunc(iw*${number(clip.scale)}/2)*2)':h='max(2,trunc(ih*${number(clip.scale)}/2)*2)'`;
    const seen = clip.opacity === 1 ? '' : `,format=rgba,colorchannelmixer=aa=${number(clip.opacity, 4)}`;
    return [
        // Numbered in frames of the film, so that its first picture lands on its frame with no rounding.
        `[${input}:v:0]${read},${holdAndCut},scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1${size}${seen},settb=${rate.frame},setpts=N+${first}[p${index}]`,
        // It starts and ends half a frame before one: no frame falls on the edges.
        `[film${index}][p${index}]overlay=x='main_w*${number(clip.x / 100)}-overlay_w/2':y='main_h*${number(clip.y / 100)}-overlay_h/2':`
        + `enable='between(t,${number((first - 0.5) / fps)},${number((last - 0.5) / fps)})':eof_action=pass[film${index + 1}]`,
    ];
};

/** atempo takes from half to double. */
const tempo = (speed) => {
    const steps = [];
    let left = speed;
    while (left > 2) { steps.push('atempo=2,'); left /= 2; }
    while (left < 0.5) { steps.push('atempo=0.5,'); left *= 2; }
    return `${steps.join('')}${Math.abs(left - 1) < 0.0001 ? '' : `atempo=${number(left)},`}`;
};
const soundFilter = ({ clip, input }, index) => {
    // What is before the start of the film is not heard.
    const skipped = Math.max(0, -clip.start);
    const from = clip.sourceIn + skipped * clip.speed;
    return `[${input}:a:0]atrim=start=${number(from)}:end=${number(Math.max(from + 0.001, clip.sourceOut))},asetpts=PTS-STARTPTS,${tempo(clip.speed)}atrim=duration=${number(clip.end - clip.start - skipped)},`
        + `volume=${number(clip.volume, 4)},aresample=${SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${Math.round(Math.max(0, clip.start) * 1000)}:all=1[s${index}]`;
};

/** Everything FFmpeg is told, but the output. */
const filmCommand = (plan, { width, height, rate }) => {
    const inputs = [];
    const add = (entry, options = []) => { inputs.push([...options, ...onlyFile(entry.openAs ?? entry.source)]); return { ...entry, input: inputs.length - 1 }; };
    const pictures = plan.pictures.map((entry) => {
        const { count, skip } = frameWindow(entry.clip.start, entry.clip.end, rate.fps);
        return add(entry, entry.kind === 'image' ? ['-loop', '1', '-t', number((count + skip) / rate.fps + 1)] : entry.isVp9Alpha ? ['-c:v', 'libvpx-vp9'] : []);
    });
    const sounds = [...pictures.filter((entry) => entry.hasAudio), ...plan.sounds.map((entry) => add(entry))].filter(({ clip }) => clip.volume > 0);
    const frames = Math.max(...[...pictures, ...sounds].map(({ clip }) => frameWindow(clip.start, clip.end, rate.fps).last));
    const seconds = frames / rate.fps;
    const graph = [
        `color=c=black:s=${width}x${height}:r=${rate.text},trim=end_frame=${frames}[film0]`,
        ...pictures.flatMap((entry, index) => pictureFilters(entry, index, { width, height, rate })),
        ...sounds.map(soundFilter),
        sounds.length
            ? `${sounds.map((_, index) => `[s${index}]`).join('')}amix=inputs=${sounds.length}:normalize=0:dropout_transition=0,apad=whole_dur=${number(seconds)},atrim=duration=${number(seconds)}[sound]`
            : `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=duration=${number(seconds)}[sound]`,
    ];
    return { inputs: inputs.flat(), graph: graph.join(';\n'), video: `film${pictures.length}`, seconds, frames };
};

const runFfmpeg = (args, { seconds, onProgress, signal, onStart }) => new Promise((resolve, reject) => {
    const child = spawn(ffmpegBinaryPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    if (child.pid) onStart?.(child.pid);
    let said = '';
    let line = '';
    const stop = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (chunk) => {
        const lines = (line + chunk).split('\n');
        line = lines.pop();
        for (const entry of lines) {
            const done = /^out_time_us=(\d+)/.exec(entry);
            if (done) onProgress?.(Math.min(99.5, (Number(done[1]) / 1e6 / seconds) * 100));
        }
    });
    child.stderr.on('data', (chunk) => { said = (said + chunk).slice(-4000); });
    child.on('error', reject);
    child.on('close', (code) => {
        signal?.removeEventListener('abort', stop);
        // It says so of subtitles too, which are not used.
        const refused = /Codec \((?!mov_text|subrip|srt|ass|ssa|webvtt|text\))([\w-]+)\) not on whitelist/.exec(said)?.[1];
        if (signal?.aborted) reject(new Error(CANCELLED));
        else if (code === 0) resolve();
        else if (/No space left on device|ENOSPC/i.test(said)) reject(new Error('The disk is full, so the film was not exported. Free some space and try again.'));
        else if (refused) reject(new Error(`A clip is in a format that the app does not open (${refused}). Convert it to H.264 or ProRes and use that file.`));
        else reject(new Error(`FFmpeg stopped (${code}): ${said.trim().split('\n').slice(-4).join('\n') || 'no reason given'}`));
    });
});

/**
 * `settings`: filename, width, height, fps and quality (high, standard or small). It goes to the project's exports folder, under a
 * name nobody has, and only once it is whole.
 */
const exportFilm = async (folderPath, project, settings = {}, { onProgress, signal, sender, notes } = {}) => {
    if (!folderPath) throw new Error('Save the project first: the film goes to its exports folder.');
    const guard = getFileGuard();
    const rate = exactRate(settings.fps);
    const width = evenSize(settings.width, 1920);
    const height = evenSize(settings.height, 1080);
    const quality = QUALITIES[settings.quality] || QUALITIES.high;
    const plan = planFilm(folderPath, project);
    const held = createHeldFiles(guard);
    try { return await renderFilm({ plan, held, guard, rate, width, height, quality, folderPath, settings, onProgress, signal, sender, notes }); } finally { await held.close(); }
};

const renderFilm = async ({ plan, held, guard, rate, width, height, quality, folderPath, settings, onProgress, signal, sender, notes }) => {
    for (const entry of [...plan.pictures, ...plan.sounds]) entry.openAs = await held.hold(entry.source);
    let imagePixels = 0;
    for (const entry of plan.pictures) {
        const info = await inspectVideoStream(entry.source, signal, entry.openAs);
        if (signal?.aborted) throw new Error(CANCELLED);
        if (entry.kind !== 'video') { imagePixels += info?.pixels ?? 0; continue; }
        entry.info = info;
        entry.hasAudio = Boolean(entry.info?.hasAudio);
        entry.isVp9Alpha = needsLibvpxAlphaDecode(entry.info);
    }
    if (imagePixels > MOST_IMAGE_PIXELS) throw new Error('The images of this film are too large to keep in memory together. Use smaller ones, or send the film to DaVinci Resolve.');
    const { inputs, graph, video, seconds, frames } = filmCommand(plan, { width, height, rate });

    const folder = path.join(folderPath, 'exports');
    guard.assertWritable(path.join(folder, 'film.mp4'));
    await guard.allowInside?.(folderPath, folder, sender);
    await fs.promises.mkdir(folder, { recursive: true });
    // FFmpeg opens what it writes by its name, which others can see: so that is in a folder of this user only, on the disk of the
    // app's data, and not in the project, where somebody else could put a link with that name (#263).
    const work = await fs.promises.mkdtemp(path.join(notes ?? os.tmpdir(), 'avpe-film-'));
    works.add(work);
    const partialName = `.film-${process.pid}-${Date.now()}.partial.mp4`;
    const partial = path.join(work, partialName);
    let copy = null;
    const note = notes && path.join(notes, `${randomUUID()}.json`);
    const leaveNote = (more) => { if (note) fs.writeFileSync(note, JSON.stringify({ server: process.pid, partial, work, ...more }), { mode: 0o600 }); };
    try {
        leaveNote();
        if (signal?.aborted) throw new Error(CANCELLED);
        // In a file: the filters of a long film do not fit in a command.
        const script = path.join(work, 'filters.txt');
        await fs.promises.writeFile(script, graph);
        onProgress?.(0);
        await runFfmpeg([
            '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...inputs, '-filter_complex_script', script, '-map', `[${video}]`, '-map', '[sound]',
            '-r', rate.text, '-c:v', 'libx264', '-preset', quality.preset, '-crf', String(quality.crf), '-pix_fmt', 'yuv420p',
            ...buildColorMetadataOptions(plan.pictures.find((entry) => entry.info)?.info).flatMap((option) => option.split(' ')),
            '-c:a', 'aac', '-b:a', quality.audio, '-movflags', '+faststart', partial,
        ], { seconds, onProgress, signal, onStart: (encoder) => { try { leaveNote({ encoder }); } catch (error) { console.warn('[export] no note of the encoder', error); } } });
        await held.assertSame();
        // The folder can be another one by now.
        guard.assertWritable(path.join(folder, 'film.mp4'));
        const realFolder = await realPathOf(folder);
        await guard.allowInside?.(folderPath, realFolder, sender);
        if (signal?.aborted) throw new Error(CANCELLED);
        const outputPath = await placeFilm(partial, realFolder, fileStem(settings.filename), {
            copyName: partialName,
            onCopy: (file) => { copy = file; partials.add(file); try { leaveNote({ copy: file }); } catch (error) { console.warn('[export] no note of the copy', error); } },
        });
        onProgress?.(100);
        return { outputPath, seconds, frames };
    } finally {
        partials.delete(copy);
        works.delete(work);
        if (note) await fs.promises.rm(note, { force: true });
        await fs.promises.rm(work, { recursive: true, force: true });
    }
};

/**
 * A note of each export in the data folder, so that the next start can clean what a crash or a power cut left (#160):
 * FFmpeg goes on without the server that started it.
 */
const isRunning = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
/** The command of a process, to be sure that it is still ours: the number may be of another one by now. */
const commandOf = (pid) => new Promise((resolve) => {
    if (process.platform === 'linux') { fs.readFile(`/proc/${pid}/cmdline`, 'utf8', (error, text) => resolve(error ? '' : text)); return; } // a container has no `ps`
    const [program, args] = process.platform === 'win32'
        ? ['powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`]]
        : ['ps', ['-ww', '-o', 'command=', '-p', String(pid)]];
    execFile(program, args, { timeout: 10_000, windowsHide: true }, (error, stdout) => resolve(error ? '' : String(stdout)));
});
const cleanLeftExports = async (notes) => {
    for (const name of await fs.promises.readdir(notes).catch(() => [])) {
        if (!name.endsWith('.json')) continue;
        const note = path.join(notes, name);
        try {
            const { server, encoder, partial, copy, work } = JSON.parse(await fs.promises.readFile(note, 'utf8')) ?? {};
            // Only what an export makes is stopped or deleted, whatever a note says.
            const isPartial = (file) => path.isAbsolute(String(file)) && /^\.film-\d+-\d+\.partial\.mp4$/.test(path.basename(String(file)));
            const isOurs = isPartial(partial);
            if (Number.isInteger(server) && server > 0 && server !== process.pid && isRunning(server) && (await commandOf(server)).includes('server')) continue; // another one, at work
            if (isOurs && Number.isInteger(encoder) && encoder > 0 && (await commandOf(encoder)).includes(path.basename(partial))) {
                try { process.kill(encoder, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } // it ended by itself
                await new Promise((resolve) => { setTimeout(resolve, 200); });
            }
            for (const file of [partial, copy].filter(isPartial)) await fs.promises.rm(file, { force: true });
            if ([notes, os.tmpdir()].includes(path.dirname(String(work))) && /^avpe-film-[A-Za-z0-9]{6}$/.test(path.basename(work))) await fs.promises.rm(work, { recursive: true, force: true });
        } catch (error) { if (!(error instanceof SyntaxError)) { console.warn('[export] what an export left could not be cleaned', error); continue; } }
        await fs.promises.rm(note, { force: true });
    }
};

/** Files that are not whole yet: gone too when the app closes meanwhile. */
const partials = new Set();
/** Their temporary folders. */
const works = new Set();

/** The exports that are running, by the id the page gives them. */
const registerFilmExportIpc = (ipcMain, { dataFolder, assertFolderThere, allowOriginals = async (_folderPath, project) => project } = {}) => {
    const notes = dataFolder ? path.join(dataFolder, 'exports') : null;
    if (notes) fs.mkdirSync(notes, { recursive: true, mode: 0o700 });
    const cleaned = notes ? cleanLeftExports(notes) : Promise.resolve();
    const running = new Map();
    ipcMain.handle('project:exportFilm', async (event, { folderPath, project, settings, jobId, outside } = {}) => {
        const id = String(jobId || '');
        if (running.size) return { ok: false, error: 'A film is already being exported.' };
        const controller = new AbortController();
        running.set(id, controller);
        try {
            await cleaned;
            await assertFolderThere?.(folderPath);
            // Nobody could stop it after the page is loaded again.
            const made = await untilRendererResets(event.sender, () => controller.abort(), async () => {
              // Cancelled while the user is asked: the film does not wait for that answer, which allows nothing then.
              const cancelled = new Promise((resolve) => { controller.signal.addEventListener('abort', () => resolve(null), { once: true }); });
              const allowed = await Promise.race([allowOriginals(folderPath, project, outside, event.sender, controller.signal), cancelled]);
              if (!allowed) controller.abort();
              if (controller.signal.aborted) throw new Error(CANCELLED);
              return exportFilm(folderPath, allowed, settings, {
                notes,
                signal: controller.signal,
                sender: event.sender,
                onProgress: (percent) => { if (!event.sender.isDestroyed()) event.sender.send('export:progress', { jobId: id, percent }); },
              });
            });
            return { ok: true, ...made };
        } catch (error) {
            return { ok: false, cancelled: controller.signal.aborted, error: messageOfError(error) };
        } finally {
            running.delete(id);
        }
    });
    ipcMain.handle('project:cancelExport', (_event, { jobId } = {}) => {
        const controller = running.get(String(jobId || ''));
        controller?.abort();
        return { ok: Boolean(controller) };
    });
    return {
        stopAll: () => {
            for (const controller of running.values()) controller.abort();
            for (const work of works) try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* the next start deletes it */ }
            for (const partial of partials) try { fs.rmSync(partial, { force: true }); } catch { /* in use: it stays, with its name */ }
        },
    };
};

module.exports = { cleanLeftExports, exportFilm, registerFilmExportIpc, exactRate, frameWindow, fileStem };
