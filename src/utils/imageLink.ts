/**
 * How the Download of an image is written; null when the address is no image (a project file can hold any).
 * The browser opens an image of another site instead of saving it: in a tab of its own, never over the work.
 */
/** The same for any file of the app: an image, a video, a sound or another result. */
export const fileDownload = (url: string | null | undefined) => {
  if (!url || !/^(https?:|file:|blob:|\/(?![\/\\])|data:(image\/(png|jpe?g|webp|gif|avif|bmp)|video\/[\w.+-]+|audio\/[\w.+-]+)[;,])/i.test(url)) return null;
  return { href: url, download: '', target: '_blank', rel: 'noopener noreferrer' } as const;
};
export const imageDownload = (url: string | null | undefined) => {
  if (!url || !/^(https?:|file:|blob:|\/(?![\/\\])|data:image\/(png|jpe?g|webp|gif|avif|bmp)[;,])/i.test(url)) return null;
  return { href: url, download: '', target: '_blank', rel: 'noopener noreferrer' } as const;
};
