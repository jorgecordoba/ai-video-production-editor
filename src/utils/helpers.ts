import { readableToSend } from './outsideFiles.ts';
import { backend } from '../backend/client.ts';
import { noteFileRead } from '../backend/providerTransport.ts';
import { waveformPeaks } from './waveformPeaks.ts';

export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const parts = reader.result.split(',');
        if (parts.length === 2) {
          resolve(parts[1]);
        } else {
          resolve(""); // Resolve empty if no comma found, let caller handle
        }
      } else {
        reject(new Error('Failed to read file as Base64 string.Result was not a string.'));
      }
    };
    reader.onerror = (error) => reject(error);
  });
};

/** The length of a video. It fails after 30 s: a file already paid for must not wait for ever on a browser that answers nothing. */
export const getVideoDuration = async (fileOrUrl: File | string): Promise<number> => (await readVideoFacts(fileOrUrl)).duration;

/** `hasPicture`: false when the browser cannot show the pictures of the file (ProRes, for example), only read or play the rest. */
export const readVideoFacts = (fileOrUrl: File | string): Promise<{ duration: number; hasPicture: boolean }> => {
  return new Promise((resolve, reject) => {
    const isFile = fileOrUrl instanceof File;
    const url = isFile ? URL.createObjectURL(fileOrUrl) : (fileOrUrl as string);

    const video = document.createElement('video');
    video.preload = 'metadata';
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      if (isFile) window.URL.revokeObjectURL(url);
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('The video did not report its length.'))), 30_000);

    video.onloadedmetadata = () => finish(() => resolve({ duration: video.duration, hasPicture: video.videoWidth > 0 }));
    video.onerror = () => finish(() => reject(new Error("Failed to load video metadata. The file may be invalid or unsupported.")));

    video.src = url;
  });
};

// Audio helpers for Live API
export const decode = (base64: string): Uint8Array => {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

export async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

export const encode = (bytes: Uint8Array): string => {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export const getBase64FromUrl = async (url: string): Promise<{ base64: string; mimeType: string; }> => {
  const response = await fetch(readableToSend(url));
  // An error page is not an image: it would be sent to the model.
  if (response.status >= 400) throw new Error(`The image could not be loaded (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (blob.type.startsWith('text/html')) throw new Error('The image could not be loaded: its address returned a web page.');
  // Use the existing fileToBase64 helper
  const base64 = await fileToBase64(new File([blob], "reference", { type: blob.type }));
  const { mediaRoot } = backend();
  if (mediaRoot && url.startsWith(`${mediaRoot}/`)) noteFileRead(base64, url);
  return { base64, mimeType: blob.type };
};

export const generateWaveformData = async (audioUrl: string): Promise<number[]> => {
  try {
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    const response = await fetch(audioUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    const rawData = audioBuffer.getChannelData(0); // Get data from the first channel
    // ~10 points per second (200–6000) so long songs still show their structure.
    const samples = Math.max(200, Math.min(6000, Math.round(audioBuffer.duration * 10)));
    return waveformPeaks(rawData, samples);
  } catch (e) {
    console.error("Error generating waveform data:", e);
    return []; // Return empty array on error
  }
};

export const extractFrameFromVideo = (
  videoUrl: string,
  time: number,
  /** Defaults: native size, JPEG at 0.85. `mimeType: 'image/png'` for a lossless frame. */
  options?: { maxWidth?: number; quality?: number; mimeType?: 'image/jpeg' | 'image/png'; onSeeked?: (seconds: number) => void; maxPixels?: number }
): Promise<string> => {
  return new Promise((resolve, reject) => {
    readableToSend(videoUrl);
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return reject(new Error('Canvas 2D context is not available.'));
    }

    // Configure video element for frame extraction
    video.crossOrigin = 'anonymous';
    video.muted = true;

    // Timeout to prevent hanging indefinetely
    // Stop loading the hidden video on timeout too, so stalled URLs don't pile up decoders.
    const timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error('Frame extraction timed out'));
    }, 10000);

    const cleanup = () => {
      clearTimeout(timeoutId);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('error', onError);
      if (video.src.startsWith('blob:') && video.src !== videoUrl) {
        URL.revokeObjectURL(video.src);
      }
      video.removeAttribute('src'); // Stop loading
      video.load();
      canvas.width = 0; // release the bitmap (a native-size frame can be large)
    };

    const onSeeked = () => {
      try {
        const rawWidth = video.videoWidth;
        const rawHeight = video.videoHeight;
        if (options?.maxPixels && !options.maxWidth && rawWidth * rawHeight > options.maxPixels) {
          throw new Error(`The video is too large to save a frame (${rawWidth}×${rawHeight}).`);
        }
        let targetWidth = rawWidth;
        let targetHeight = rawHeight;
        if (options?.maxWidth && rawWidth > options.maxWidth) {
          const ratio = options.maxWidth / rawWidth;
          targetWidth = options.maxWidth;
          targetHeight = Math.max(1, Math.round(rawHeight * ratio));
        }
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        const quality = options?.quality ?? 0.85;
        const dataUrl = options?.mimeType === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
        options?.onSeeked?.(video.currentTime);
        cleanup();
        resolve(dataUrl);
      } catch (e) {
        cleanup();
        reject(e);
      }
    };

    const onLoadedMetadata = () => {
      // Ensure seek time is within video duration
      let seekTime = time;
      if (Number.isFinite(video.duration)) {
        // Just before the end: seeking exactly to it can show no frame.
        seekTime = Math.min(time, Math.max(0, video.duration - 0.001));
      }
      video.currentTime = seekTime;
    };

    const onError = (e: Event) => {
      cleanup();
      const err = (e.target as HTMLVideoElement).error;
      reject(new Error(`Failed to load video for frame extraction: ${err?.message || 'Unknown error'} (Code: ${err?.code})`));
    };

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('error', onError);

    // Directly set src.
    // Previous version used fetch() which causes issues with blob URLs and unnecessary network requests.
    video.src = videoUrl;
  });
};
