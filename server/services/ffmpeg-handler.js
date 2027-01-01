/** What FFmpeg does with a single file: finding it, reading what it holds and making the copy that the app plays. */
const ffmpegStatic = require('ffmpeg-static');
const { resolveProjectTarget } = require('./project-paths');
const { onlyFile } = require('./media-facts');
const { createHeldFiles } = require('./held-files');
const { filePathOfUrl } = require('./file-access');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const ffmpegBinaryPath = ffmpegStatic || 'ffmpeg';

let fileGuard = { assertReadable: () => undefined, assertKnownComputer: () => undefined, assertWritable: () => undefined };
/** studio-services.js sets what may be read and written (file-access.js); it throws for the rest. */
const setFileGuard = (guard) => { fileGuard = guard; };
const getFileGuard = () => fileGuard;

/** FFmpeg would wait for a pipe for ever. */
const isFile = (file) => Boolean(fs.statSync(file, { throwIfNoEntry: false })?.isFile());

/** The file of an address in project.json, or null when it is missing or may not be read. Checked before the disk is touched. */
const linkedFile = (url) => {
    const file = filePathOfUrl(url);
    if (!file) return null;
    try { fileGuard.assertReadable(file); } catch { return null; }
    return isFile(file) ? file : null;
};

const resolveSourcePath = (folderPath, mediaItem) => {
    if (!mediaItem) return null;
    if (mediaItem.path) {
        let projectPath = null;
        try {
            projectPath = resolveProjectTarget(folderPath, mediaItem.path).target;
            fileGuard.assertReadable(projectPath);
        } catch { projectPath = null; } // leaves the project, or may not be read
        if (projectPath && isFile(projectPath)) {
            return projectPath;
        }
    }
    return linkedFile(mediaItem.url) || linkedFile(mediaItem.sourceUrl);
};

/** Containers that can carry an alpha master (ProRes 4444, VP9/PNG alpha, image sequences). */
const ALPHA_MASTER_EXTENSIONS = new Set(['.mov', '.mxf', '.webm', '.mkv', '.png', '.tif', '.tiff', '.exr']);

/**
 * Source for the export render. The project copy of an imported clip (`path`) can be a
 * playback transcode (e.g. VP9 that FFmpeg's native decoder reads without alpha); the
 * imported master next to it (`sourceUrl`, e.g. a ProRes 4444 title) keeps
 * its alpha and full quality, so it wins when it exists and is in another container.
 */
const resolveExportSourcePath = (folderPath, mediaItem) => {
    const projectCopy = resolveSourcePath(folderPath, mediaItem);
    // Not `originUrl`: it says where a Library item came from, and nobody is asked about it when a project is opened.
    return betterMaster(mediaItem, projectCopy) && linkedFile(mediaItem.sourceUrl) || projectCopy;
};
/** The path of the original that an export prefers to the copy of a clip, if it is there and may be read. */
const betterMaster = (mediaItem, projectCopy) => {
    const master = mediaItem?.type === 'video' ? filePathOfUrl(mediaItem.sourceUrl) : null;
    const masterExt = master ? path.extname(master).toLowerCase() : '';
    return master && master !== projectCopy && ALPHA_MASTER_EXTENSIONS.has(masterExt) && masterExt !== path.extname(projectCopy ?? '').toLowerCase() ? master : null;
};
/** The original that an export would take, if it may be read: a better one than the copy, or the only file there is. */
const exportMasterOf = (folderPath, mediaItem) => {
    const source = resolveSourcePath(folderPath, mediaItem);
    return betterMaster(mediaItem, source) ?? (source && source === filePathOfUrl(mediaItem.sourceUrl) ? source : null);
};

/** FFmpeg's native VP9 decoder drops the alpha plane; libvpx-vp9 keeps it. */
const needsLibvpxAlphaDecode = (info) => Boolean(info && info.codec === 'vp9' && info.alphaMode);

const sanitizeFileStem = (value) => String(value || 'video')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'video';

const pixelFormatHasAlpha = (pixelFormat) => /^(yuva|rgba|bgra|argb|abgr|gbrap|ya\d)/i.test(String(pixelFormat || ''));

/** A copy to edit with is of a shot or a take, not of a day of video: a small crafted file could fill the disk (#271). */
const MOST_PROXY_SECONDS = 6 * 3600;
const MOST_PROXY_BYTES = 30 * 1024 ** 3;
const PROXY_TIMEOUT_MS = 3 * 3600_000;
/** One at a time: each uses the whole computer. */
let lastProxy = Promise.resolve();

const prepareVideoProxy = (request) => {
    const made = lastProxy.then(() => makeVideoProxy(request));
    lastProxy = made.catch(() => undefined);
    return made;
};

const makeVideoProxy = async ({ sourcePath, cacheRoot, fileName, maxWidth = 1280, crf = 23, preset = 'veryfast', signal }) => {
    if (signal?.aborted) throw new Error('Stopped.');
    if (!sourcePath || !fs.existsSync(sourcePath)) {
        throw new Error('Source video file is missing.');
    }

    const stats = await fs.promises.stat(sourcePath);
    if (!stats.isFile()) throw new Error('This is not a video file.'); // FFmpeg would wait for a pipe for ever
    await fs.promises.mkdir(cacheRoot, { recursive: true });

    const cacheKey = crypto
        .createHash('sha1')
        .update(`${sourcePath}:${stats.size}:${stats.mtimeMs}`)
        .digest('hex')
        .slice(0, 12);

    const stem = sanitizeFileStem(fileName || path.basename(sourcePath));
    const held = createHeldFiles(fileGuard);
    let partial = null;
    try {
        const source = await held.hold(sourcePath);
        const sourceInfo = await inspectVideoStream(sourcePath, signal, source);
        if (sourceInfo?.durationSeconds > MOST_PROXY_SECONDS) throw new Error(`This video is longer than ${MOST_PROXY_SECONDS / 3600} hours. Cut it in parts to edit it here.`);
        // Sources with an alpha channel (e.g. ProRes 4444 titles) need a proxy that keeps it,
        // otherwise an overlay track turns into an opaque frame. Chromium plays VP9 alpha in WebM.
        const hasAlpha = pixelFormatHasAlpha(sourceInfo?.pixelFormat);
        const extension = hasAlpha ? '-alpha.webm' : '.mp4';
        const proxyPath = path.join(cacheRoot, `${stem}-${cacheKey}${extension}`);
        const scaleFilter = `scale=min(${Math.max(640, Number(maxWidth) || 1280)}\\,iw):-2`;

        if (!fs.existsSync(proxyPath)) {
            // Under another name until it is whole: one that was cut would be taken for the copy the next time.
            partial = path.join(cacheRoot, `.${crypto.randomUUID()}.partial${extension}`);
            await execFileAsync(ffmpegBinaryPath, [
                '-hide_banner', '-nostdin', '-nostats', '-loglevel', 'error', '-y',
                ...onlyFile(source),
                '-map', '0:v:0', '-map', '0:a?',
                ...(hasAlpha ? [
                    '-vf', `${scaleFilter},format=yuva420p`,
                    '-c:v', 'libvpx-vp9',
                    '-pix_fmt', 'yuva420p',
                    '-auto-alt-ref', '0',
                    '-b:v', '0',
                    '-crf', '30',
                    '-deadline', 'realtime',
                    '-cpu-used', '8',
                    '-row-mt', '1',
                    '-c:a', 'libopus', '-b:a', '160k',
                ] : [
                    '-vf', scaleFilter,
                    '-c:v', 'libx264',
                    '-preset', preset,
                    '-crf', String(Math.max(16, Math.min(32, Number(crf) || 23))),
                    '-pix_fmt', 'yuv420p',
                    '-c:a', 'aac', '-b:a', '160k',
                    '-movflags', '+faststart',
                ]),
                '-t', String(MOST_PROXY_SECONDS), '-fs', String(MOST_PROXY_BYTES),
                partial,
            ], { timeout: PROXY_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, windowsHide: true, signal });
            await held.assertSame();
            if ((await fs.promises.stat(partial)).size >= MOST_PROXY_BYTES * 0.99) throw new Error('The copy of this video to edit with is too large. Cut the video in parts.');
            await fs.promises.rename(partial, proxyPath);
            partial = null;
        }

        return {
            proxyPath,
            durationSeconds: sourceInfo?.durationSeconds ?? null,
        };
    } catch (error) {
        if (error?.name === 'AbortError' || signal?.aborted) throw new Error('Stopped.');
        throw error;
    } finally {
        if (partial) await fs.promises.rm(partial, { force: true });
        await held.close();
    }
};

const parseDurationSeconds = (raw) => {
    const match = String(raw || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
    if (!match) return null;
    const hours = Number(match[1]) || 0;
    const minutes = Number(match[2]) || 0;
    const seconds = Number(match[3]) || 0;
    return (hours * 3600) + (minutes * 60) + seconds;
};

const SOURCE_COLORSPACE_TOKENS = new Set(['bt709', 'bt2020nc', 'bt2020ncl', 'bt470bg', 'smpte170m', 'fcc']);
const SOURCE_PRIMARIES_TOKENS = new Set(['bt709', 'bt2020', 'bt470bg', 'smpte170m', 'smpte431', 'smpte432']);
const SOURCE_TRC_TOKENS = new Set(['bt709', 'arib-std-b67', 'smpte2084', 'linear', 'gamma22', 'gamma28', 'iec61966-2-1']);

const parseSourceColorMetadata = (pixelMeta) => {
    const rawTokens = String(pixelMeta || '')
        .split(',')
        .flatMap((entry) => entry.trim().split('/'))
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);

    const firstShared = rawTokens.find((entry) => entry === 'bt709');
    return {
        colorRange: rawTokens.includes('pc') ? 'pc' : rawTokens.includes('tv') ? 'tv' : undefined,
        colorspace: rawTokens.find((entry) => SOURCE_COLORSPACE_TOKENS.has(entry)) || firstShared,
        colorPrimaries: rawTokens.find((entry) => SOURCE_PRIMARIES_TOKENS.has(entry)) || firstShared,
        colorTrc: rawTokens.find((entry) => SOURCE_TRC_TOKENS.has(entry)) || firstShared,
    };
};

const videoStreamInfoCache = new Map();

/** `openAs`: the name to open it by, when it is held open (held-files.js). */
const inspectVideoStream = async (sourcePath, signal, openAs = sourcePath) => {
    if (!sourcePath) return null;
    // Of this very file: another can take its name.
    const stats = await fs.promises.stat(openAs).catch(() => null);
    const key = stats ? [sourcePath, stats.dev, stats.ino, stats.size, stats.mtimeMs].join('|') : '';
    if (videoStreamInfoCache.has(key)) return videoStreamInfoCache.get(key);
    const keep = (info) => {
        if (!key) return;
        if (videoStreamInfoCache.size >= 1000) videoStreamInfoCache.clear();
        videoStreamInfoCache.set(key, info);
    };

    let combinedOutput = '';
    try {
        const { stdout, stderr } = await execFileAsync(ffmpegBinaryPath, ['-hide_banner', '-nostdin', ...onlyFile(openAs)], { timeout: 20_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, windowsHide: true, signal });
        combinedOutput = `${stdout || ''}\n${stderr || ''}`;
    } catch (error) {
        // Always: there is no output file. Stopped or too slow, it says nothing of the file.
        if (error?.name === 'AbortError' || error?.killed) throw new Error(signal?.aborted ? 'Stopped.' : `${path.basename(sourcePath)} could not be read in 20 seconds.`);
        combinedOutput = `${error?.stdout || ''}\n${error?.stderr || ''}`;
    }

    const videoLine = combinedOutput
        .split(/\r?\n/)
        .map((entry) => entry.trim())
        .find((entry) => entry.includes('Video:'));

    if (!videoLine) {
        keep(null);
        return null;
    }

    const descriptor = videoLine.split('Video:')[1] || '';
    const descriptorParts = descriptor.split(',').map((entry) => entry.trim()).filter(Boolean);
    const pixelDescriptor = descriptorParts[1] || '';
    const pixelMatch = pixelDescriptor.match(/^([a-z0-9_]+)(?:\(([^)]*)\))?/i);
    const pixelFormat = pixelMatch?.[1] || '';
    const codec = (descriptorParts[0] || '').split(/\s+/)[0].toLowerCase();
    const alphaMode = /alpha_mode\s*:\s*1/.test(combinedOutput);
    const sourceColor = parseSourceColorMetadata(pixelMatch?.[2] || '');
    const durationSeconds = parseDurationSeconds(combinedOutput);
    const hasAudio = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio:/.test(combinedOutput);

    const size = /[ ,](\d{1,6})x(\d{1,6})(?=[ ,[]|$)/.exec(descriptor);
    const info = {
        pixels: size ? Number(size[1]) * Number(size[2]) : 0,
        durationSeconds,
        hasAudio,
        pixelFormat,
        codec,
        alphaMode,
        ...sourceColor,
    };

    keep(info);
    return info;
};

const buildColorMetadataOptions = (metadata) => {
    if (!metadata) return [];

    const options = [];
    if (metadata.colorRange) options.push(`-color_range ${metadata.colorRange}`);
    if (metadata.colorspace) options.push(`-colorspace ${metadata.colorspace}`);
    if (metadata.colorPrimaries) options.push(`-color_primaries ${metadata.colorPrimaries}`);
    if (metadata.colorTrc) options.push(`-color_trc ${metadata.colorTrc}`);
    return options;
};

module.exports = {
    prepareVideoProxy,
    resolveSourcePath,
    resolveExportSourcePath,
    exportMasterOf,
    setFileGuard,
    getFileGuard,
    needsLibvpxAlphaDecode,
    inspectVideoStream,
    buildColorMetadataOptions,
    ffmpegBinaryPath,
};
