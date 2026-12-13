/** Frame guide previews are at most this tall (px); wider ratios fill the column width. */
export const FRAME_GUIDE_MAX_HEIGHT = 360;

const parseRatio = (ratio: string | null | undefined): [number, number] | null => {
  const match = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/i.exec(ratio || '');
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || !(width > 0 && height > 0) || width / height > 10 || height / width > 10) return null;
  return [width, height];
};

/**
 * The CSS `aspect-ratio` of a frame guide preview (Filming shot card) for the shot's aspect ratio
 * ("16:9", "2.39:1", "9:16", "1280:720"). Anything unreadable falls back to 16 / 9.
 */
export const frameGuideAspect = (ratio: string | null | undefined): string => {
  const parsed = parseRatio(ratio);
  return parsed ? `${parsed[0]} / ${parsed[1]}` : '16 / 9';
};

/**
 * Style of a frame guide box: the ratio, and a width that keeps that ratio within the maximum
 * height (a 9:16 box gets narrower instead of being cut to a different shape).
 */
export const frameGuideStyle = (ratio: string | null | undefined): { aspectRatio: string; width: string } => {
  const [width, height] = parseRatio(ratio) || [16, 9];
  const maxWidth = Math.round((FRAME_GUIDE_MAX_HEIGHT * width) / height);
  return { aspectRatio: `${width} / ${height}`, width: `min(100%, ${maxWidth}px)` };
};
