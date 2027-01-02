/**
 * "Save frame": capture one frame of a video at its native size as PNG and add it to the project
 * as a new image. The video itself is never copied or moved. With a project folder
 * the PNG is written to media/images at once, like collected media; without one it stays a data
 * URL, which the next project save writes to disk like any other generated image.
 */
import { readableToSend } from '../utils/outsideFiles.ts';
import type { MediaItem } from '../types';
import { backend } from '../backend/client.ts';
import { extractFrameFromVideo } from '../utils/helpers';
import { clampFrameTime, dataUrlToBytes, frameStillFileName, frameTimecode, isTaintedCanvasError, localOriginalUrl, pngSize, TAINTED_FRAME_MESSAGE } from '../utils/videoFrameStill';
import { writeMediaIntoProject } from './projectService';

/** `originalUrl`: the full-size file when `url` is a playback proxy (MediaItem.sourceUrl). */
export type FrameSource = { id: string; name: string; url: string; originalUrl?: string; duration?: number };

export type CapturedFrame = { dataUrl: string; bytes: Uint8Array; width: number; height: number; time: number; fromProxy: boolean };

/** How close the shown frame must be to the requested time to be used as is. */
const SAME_FRAME_SECONDS = 1 / 240;
/** Larger frames are refused: one RGBA canvas of 8192×8192 is already 268 MB. */
const MAX_FRAME_PIXELS = 8192 * 8192;

const tooLarge = (width: number, height: number) => new Error(`The video is too large to save a frame (${width}×${height}).`);

/** The frame a <video> element shows now, as a native-size PNG data URL; null if it has none yet. */
const drawShownFrame = (video: HTMLVideoElement): string | null => {
  if (video.readyState < 2 || video.seeking || !video.videoWidth || !video.videoHeight) return null;
  if (video.videoWidth * video.videoHeight > MAX_FRAME_PIXELS) throw tooLarge(video.videoWidth, video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png'); // throws SecurityError when the canvas is tainted
  } finally {
    canvas.width = 0; // free the pixels now, not at the next GC
  }
};

/** A hidden-element capture; `time` is where the video really landed (clamped to its length). */
const loadAndCapture = async (url: string, time: number) => {
  let landed = time;
  const dataUrl = await extractFrameFromVideo(url, time, { mimeType: 'image/png', maxPixels: MAX_FRAME_PIXELS, onSeeked: (seconds) => { landed = seconds; } });
  return { dataUrl, time: landed };
};

/**
 * A native-size PNG of the video at `time`.
 * - A proxied clip is captured from its original file when this browser can decode it, else from
 *   the proxy (`fromProxy`).
 * - Otherwise the frame a visible player already shows is used when it is at that time (exact, no
 *   reload), else the video is loaded in a hidden element (with CORS).
 */
export const captureVideoFrame = async (input: { url: string; originalUrl?: string; time: number; duration?: number; video?: HTMLVideoElement | null }): Promise<CapturedFrame> => {
  readableToSend(input.url);
  let time = clampFrameTime(input.time, input.duration ?? input.video?.duration);
  let dataUrl: string | null = null;
  let fromProxy = false;
  let tainted = false;
  // The visible player may be switched to another clip while the original file loads.
  const shownSrc = input.video?.currentSrc;
  const originalUrl = localOriginalUrl(input.url, input.originalUrl);
  if (originalUrl) {
    try {
      ({ dataUrl, time } = await loadAndCapture(originalUrl, time));
    } catch {
      fromProxy = true; // e.g. ProRes, which Chromium can't decode: the proxy is the best there is
    }
  }
  const video = input.video;
  if (!dataUrl && video && video.currentSrc === shownSrc && Math.abs((video.currentTime || 0) - time) <= SAME_FRAME_SECONDS) {
    try {
      dataUrl = drawShownFrame(video);
    } catch (error) {
      if (!isTaintedCanvasError(error)) throw error;
      tainted = true; // retry below with a CORS request
    }
  }
  if (!dataUrl) {
    try {
      ({ dataUrl, time } = await loadAndCapture(input.url, time));
    } catch (error) {
      if (isTaintedCanvasError(error) || tainted) throw new Error(TAINTED_FRAME_MESSAGE);
      throw error;
    }
  }
  const { bytes } = dataUrlToBytes(dataUrl);
  const size = pngSize(bytes);
  if (!size) throw new Error('The captured frame is not a PNG image.');
  if (size.width * size.height > MAX_FRAME_PIXELS) throw tooLarge(size.width, size.height);
  return { dataUrl, bytes, ...size, time, fromProxy };
};

export type SavedFrame = { item: MediaItem; width: number; height: number; savedToDisk: boolean; fromProxy: boolean };

type SaveFrameInput = {
  source: FrameSource;
  time: number;
  video?: HTMLVideoElement | null;
  projectPath?: string | null;
};

/** One save at a time, for the button, the shortcut and the MCP tool together (each holds full-size copies). */
let saving = false;

/** Capture the frame and turn it into a project image (written to the project folder when there is one). */
export const saveVideoFrameAsMedia = async (input: SaveFrameInput): Promise<SavedFrame> => {
  if (saving) throw new Error('A frame is already being saved.');
  saving = true;
  try {
    return await saveOneFrame(input);
  } finally {
    saving = false;
  }
};

const saveOneFrame = async (input: SaveFrameInput): Promise<SavedFrame> => {
  const frame = await captureVideoFrame({ url: input.source.url, originalUrl: input.source.originalUrl, time: input.time, duration: input.source.duration, video: input.video });
  const name = frameStillFileName(input.source.name, frame.time);
  const item: MediaItem = {
    id: `frame-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    type: 'image',
    url: frame.dataUrl,
    source: 'generated',
    generatedBy: 'Saved frame',
    analysisNotes: [`Frame at ${frameTimecode(frame.time)} (${frame.time.toFixed(3)} s) of ${input.source.name}, ${frame.width}×${frame.height}${frame.fromProxy ? ', from the playback proxy (the original could not be decoded here)' : ''}`],
  };
  const result = { width: frame.width, height: frame.height, fromProxy: frame.fromProxy };
  const canWrite = Boolean(input.projectPath && backend().project);
  if (!canWrite) return { item, ...result, savedToDisk: false };
  // The file is named from the clip name without ".png" (the extension comes from the MIME type).
  const written = await writeMediaIntoProject({ folderPath: input.projectPath!, item: { ...item, name: name.replace(/\.png$/i, '') }, bytes: frame.bytes, mime: 'image/png' });
  return { item: { ...item, url: written.url }, ...result, savedToDisk: true };
};
