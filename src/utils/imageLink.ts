/**
 * How the Download of an image is written; null when the address is no image (a project file can hold any).
 * The browser opens an image of another site instead of saving it: in a tab of its own, never over the work.
 */
export const imageDownload = (url: string | null | undefined) => {
  if (!url || !/^(https?:|file:|blob:|\/(?![\/\\])|data:image\/(png|jpe?g|webp|gif|avif|bmp)[;,])/i.test(url)) return null;
  return { href: url, download: '', target: '_blank', rel: 'noopener noreferrer' } as const;
};
