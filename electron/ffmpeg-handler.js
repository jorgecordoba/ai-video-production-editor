/** What FFmpeg does with a single file: finding it, reading what it holds and making the copy that the app plays. */
const ffmpegStatic = require('ffmpeg-static');
const { resolveProjectTarget } = require('./project-paths');
const { onlyFile } = require('./media-facts');
const { filePathOfUrl } = require('./file-access');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const ffmpegBinaryPath = ffmpegStatic ? ffmpegStatic.replace('app.asar', 'app.asar.unpacked') : 'ffmpeg';

let fileGuard = { assertReadable: () => undefined, assertKnownComputer: () => undefined, assertWritable: () => undefined };
/** main.js sets what may be read and written (file-access.js); it throws for the rest. */
const setFileGuard = (guard) => { fileGuard = guard; };
const getFileGuard = () => fileGuard;

/** The file of an address in project.json, or null when it is missing or may not be read. Checked before the disk is touched. */
const linkedFile = (url) => {
    const file = filePathOfUrl(url);
    if (!file) return null;
    try { fileGuard.assertReadable(file); } catch { return null; }
    return fs.existsSync(file) ? file : null;
};

const resolveSourcePath = (folderPath, mediaItem) => {
    if (!mediaItem) return null;
    if (mediaItem.path) {
        let projectPath = null;
        try {
            projectPath = resolveProjectTarget(folderPath, mediaItem.path).target;
            fileGuard.assertReadable(projectPath);
        } catch { projectPath = null; } // leaves the project, or may not be read
        if (projectPath && fs.existsSync(projectPath)) {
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
    if (!mediaItem || mediaItem.type !== 'video') return projectCopy;
    const copyExt = projectCopy ? path.extname(projectCopy).toLowerCase() : '';
    // Not `originUrl`: it says where a Library item came from, and nobody is asked about it when a project is opened.
    const master = linkedFile(mediaItem.sourceUrl);
    const masterExt = master ? path.extname(master).toLowerCase() : '';
    return master && master !== projectCopy && ALPHA_MASTER_EXTENSIONS.has(masterExt) && masterExt !== copyExt ? master : projectCopy;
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

const prepareVideoProxy = async ({ sourcePath, cacheRoot, fileName, maxWidth = 1280, crf = 23, preset = 'veryfast' }) => {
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
    const sourceInfo = await inspectVideoStream(sourcePath);
    // Sources with an alpha channel (e.g. ProRes 4444 titles) need a proxy that keeps it,
    // otherwise an overlay track turns into an opaque frame. Chromium plays VP9 alpha in WebM.
    const hasAlpha = pixelFormatHasAlpha(sourceInfo?.pixelFormat);
    const proxyPath = path.join(cacheRoot, `${stem}-${cacheKey}${hasAlpha ? '-alpha.webm' : '.mp4'}`);
    const scaleFilter = `scale=min(${Math.max(640, Number(maxWidth) || 1280)}\\,iw):-2`;

    if (hasAlpha && !fs.existsSync(proxyPath)) {
        await execFileAsync(ffmpegBinaryPath, [
            '-hide_banner', '-y',
            ...onlyFile(sourcePath),
            '-map', '0:v:0', '-map', '0:a?',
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
            proxyPath,
        ]);
    }

    if (!fs.existsSync(proxyPath)) {
        await execFileAsync(ffmpegBinaryPath, [
            '-hide_banner',
            '-y',
            ...onlyFile(sourcePath),
            '-map',
            '0:v:0',
            '-map',
            '0:a?',
            '-vf',
            `scale=min(${Math.max(640, Number(maxWidth) || 1280)}\\,iw):-2`,
            '-c:v',
            'libx264',
            '-preset',
            preset,
            '-crf',
            String(Math.max(16, Math.min(32, Number(crf) || 23))),
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '160k',
            '-movflags',
            '+faststart',
            proxyPath,
        ]);
    }

    return {
        proxyPath,
        durationSeconds: sourceInfo?.durationSeconds ?? null,
    };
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

const inspectVideoStream = async (sourcePath, signal) => {
    if (!sourcePath) return null;
    if (videoStreamInfoCache.has(sourcePath)) {
        return videoStreamInfoCache.get(sourcePath);
    }

    let combinedOutput = '';
    try {
        const { stdout, stderr } = await execFileAsync(ffmpegBinaryPath, ['-hide_banner', '-nostdin', ...onlyFile(sourcePath)], { timeout: 20_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, signal });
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
        videoStreamInfoCache.set(sourcePath, null);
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

    const info = {
        durationSeconds,
        hasAudio,
        pixelFormat,
        codec,
        alphaMode,
        ...sourceColor,
    };

    videoStreamInfoCache.set(sourcePath, info);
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
    setFileGuard,
    getFileGuard,
    needsLibvpxAlphaDecode,
    inspectVideoStream,
    buildColorMetadataOptions,
    ffmpegBinaryPath,
};
