import type { UpscaledOutput } from './upscaleRequest.ts';

/** Used after the provider answered, so it waits little. The size of a returned file, which is what some providers bill; null when it cannot be read. Never throws: the file is already paid for. */
export const measureMedia = (url: string, kind: 'image' | 'video', fps = 0): Promise<UpscaledOutput | null> => new Promise((resolve) => {
  let release = () => {};
  const done = (output: UpscaledOutput | null) => { clearTimeout(timer); release(); resolve(output); };
  const timer = setTimeout(() => done(null), 5_000);
  try {
    if (kind === 'image') {
      const image = new Image();
      release = () => { image.onload = null; image.onerror = null; image.src = ''; };
      image.onload = () => done({ width: image.naturalWidth, height: image.naturalHeight, fps, seconds: 0 });
      image.onerror = () => done(null);
      image.src = url;
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    release = () => { video.onloadedmetadata = null; video.onerror = null; video.removeAttribute('src'); video.load(); };
    video.onloadedmetadata = () => done({ width: video.videoWidth, height: video.videoHeight, fps, seconds: video.duration });
    video.onerror = () => done(null);
    video.src = url;
  } catch {
    done(null);
  }
});
