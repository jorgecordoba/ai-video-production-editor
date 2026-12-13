/**
 * "Save frame": the pure parts of turning the current frame of a video into a project image
 * (file name, time clamp, data URL decoding, error wording). The DOM capture and the project write
 * live in src/services/videoFrameStill.ts.
 */

/** Seeking exactly to the end often shows no frame; stay this far before it. */
const END_MARGIN_SECONDS = 0.001;

/** A time the video can show: finite, not negative, not past the end. */
export const clampFrameTime = (time: number, duration?: number | null): number => {
  const t = Number.isFinite(time) && time > 0 ? time : 0;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return t;
  return Math.min(t, Math.max(0, duration - END_MARGIN_SECONDS));
};

/** 65.25 s -> "00-01-05-250" (hours-minutes-seconds-milliseconds; no colons, they break Windows file names). */
export const frameTimecode = (time: number): string => {
  const totalMs = Math.round(clampFrameTime(time) * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(Math.floor(totalSeconds / 3600))}-${pad(Math.floor(totalSeconds / 60) % 60)}-${pad(totalSeconds % 60)}-${pad(ms, 3)}`;
};

/** "<clip name>_frame_<timecode>.png", without the clip's extension or characters a file name can't hold. */
export const frameStillFileName = (clipName: string, time: number): string => {
  const base = (clipName || '')
    .trim()
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 120);
  return `${base || 'clip'}_frame_${frameTimecode(time)}.png`;
};

/** The bytes and MIME type of a data URL (base64 or percent-encoded). */
export const dataUrlToBytes = (dataUrl: string): { mime: string; bytes: Uint8Array } => {
  const match = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/is.exec(dataUrl || '');
  if (!match) throw new Error('Not a data URL.');
  const mime = (match[1] || 'text/plain').toLowerCase();
  const payload = match[4];
  if (match[3]) {
    const binary = atob(payload.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return { mime, bytes };
  }
  return { mime, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
};

/** Width and height of a PNG from its header, or null when the bytes are not a PNG. */
export const pngSize = (bytes: Uint8Array): { width: number; height: number } | null => {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || signature.some((value, index) => bytes[index] !== value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null; // first chunk must be IHDR
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
};

/** A canvas that drew a cross-origin video without CORS cannot be read ("tainted"). */
export const isTaintedCanvasError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === 'SecurityError' || /tainted|cross-origin|insecure/i.test(String(message || ''));
};

export const TAINTED_FRAME_MESSAGE = 'The server of this video does not allow reading its frames (CORS). Import the clip into the project first, then save the frame.';
