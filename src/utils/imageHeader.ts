/** The size of a PNG, JPEG or WebP from its first bytes, without decoding it. Pure and synchronous. */

/** Camera pictures can have a preview and a colour profile before their size. */
const MOST_READ = 1_000_000;

/** `image`: a data URI. Null when it is not one, or its size is not where it should be. */
export const imageSizeOf = (image: string): { width: number; height: number } | null => {
  const comma = image.startsWith('data:') ? image.indexOf(';base64,') : -1;
  if (comma < 0) return null;
  let text: string;
  try {
    text = atob(image.slice(comma + 8, comma + 8 + MOST_READ).replace(/[^A-Za-z0-9+/]/g, '').replace(/^((?:.{4})*).{0,3}$/s, '$1'));
  } catch {
    return null;
  }
  const at = (index: number) => text.charCodeAt(index) || 0;
  const big = (index: number, bytes: number) => Array.from({ length: bytes }, (_, step) => at(index + step)).reduce((sum, byte) => sum * 256 + byte, 0);
  const little = (index: number, bytes: number) => Array.from({ length: bytes }, (_, step) => at(index + bytes - 1 - step)).reduce((sum, byte) => sum * 256 + byte, 0);
  const sized = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);

  if (text.startsWith('\x89PNG')) return sized(big(16, 4), big(20, 4));
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') {
    const kind = text.slice(12, 16);
    if (text.length < (kind === 'VP8L' ? 25 : 30)) return null;
    if (kind === 'VP8X') return sized(little(24, 3) + 1, little(27, 3) + 1);
    if (kind === 'VP8 ') return sized(little(26, 2) % 16384, little(28, 2) % 16384);
    if (kind === 'VP8L') { const bits = little(21, 4); return sized((bits % 16384) + 1, (Math.floor(bits / 16384) % 16384) + 1); }
    return null;
  }
  if (!text.startsWith('\xff\xd8')) return null;
  for (let index = 2; index + 9 < text.length;) {
    if (at(index) !== 0xff) return null;
    const marker = at(index + 1);
    if (marker === 0xff) { index += 1; continue; }
    // SOF0 to SOF15, except the tables and the arithmetic coding between them.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return sized(big(index + 7, 2), big(index + 5, 2));
    index += 2 + big(index + 2, 2);
  }
  return null;
};
