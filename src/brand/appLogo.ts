/** Geometry of the logo (brandTokens.ts), as SVG text for the icons. The start animation draws the same numbers. */
import { BRAND_TEXTS } from './brandGlyphs.generated.ts';
import { APP_NAME, LOGO_PALETTES, type LogoPalette } from './brandTokens.ts';

export type Box = { x: number; y: number; w: number; h: number };

export const BRACKETS: Box = { x: 96, y: 80, w: 448, h: 200 };
export const BRACKET_ARM = 28;
export const BRACKET_WIDTH = 2.5;
export const TILE: Box = { x: 288, y: 112, w: 64, h: 64 };
export const TILE_RADIUS = 13;
export const NAME_AT = { x: 320, y: 236 } as const;

const HEIGHTS = [26, 34, 42, 32, 22];
export const BAR_WIDTH = 6.4;
export const BARS: readonly Box[] = HEIGHTS.map((h, index) => ({ x: 296.8 + index * 10, y: 144 - h / 2, w: BAR_WIDTH, h }));

/** The mark alone, on 64 × 64: thicker, for icons. */
export const MARK_BARS: readonly Box[] = [20, 26, 34, 24, 18].map((h, index) => ({ x: 13.4 + index * 8, y: 32 - h / 2, w: 5.2, h }));
/** And on 16 × 16, in whole pixels, for the tab of the browser: the corners would be a blur there. */
export const TINY_BARS: readonly Box[] = [6, 8, 12, 8, 4].map((h, index) => ({ x: 1 + index * 3, y: 8 - h / 2, w: 2, h }));

/** The four corners of a box, as path data. */
export const cornersOf = ({ x, y, w, h }: Box, arm: number) => [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]
  .map(([cx, cy, sx, sy]) => `M${cx} ${cy + sy * arm}L${cx} ${cy}L${cx + sx * arm} ${cy}`).join('');

const rect = ({ x, y, w, h }: Box, rx: number, rest: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ${rest}/>`;
const bars = (boxes: readonly Box[], colours: readonly string[]) => boxes.map((box, index) => rect({ ...box, x: Math.round(box.x * 10) / 10 }, box.w / 2, `fill="${colours[index]}"`)).join('');
const svg = (viewBox: string, content: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${APP_NAME}">${content}</svg>\n`;

/** The whole logo without background, with the space it needs around. */
export const logoSvg = (palette: LogoPalette) => svg('64 48 512 264', [
  `<path d="${cornersOf(BRACKETS, BRACKET_ARM)}" fill="none" stroke="${palette.bracket}" stroke-width="${BRACKET_WIDTH}" stroke-linecap="square"/>`,
  rect(TILE, TILE_RADIUS, `fill="${palette.tile}" stroke="${palette.tileBorder}" stroke-width="1.5"`),
  bars(BARS, palette.bars),
  `<path transform="translate(${NAME_AT.x} ${NAME_AT.y})" d="${BRAND_TEXTS.name.d}" fill="${palette.text}"/>`,
].join(''));

/** One colour, for stamps and print: `currentColor` takes the one of the text around. */
export const monoLogoSvg = (colour = 'currentColor') => logoSvg({ ...LOGO_PALETTES.dark, tile: 'none', tileBorder: colour, bracket: colour, text: colour, bars: [colour, colour, colour, colour, colour] });

export const markSvg = (palette: LogoPalette = LOGO_PALETTES.dark) => svg('0 0 64 64', [
  rect({ x: 1, y: 1, w: 62, h: 62 }, 14, `fill="${palette.tile}" stroke="${palette.tileBorder}" stroke-width="2"`),
  `<path d="${cornersOf({ x: 8.5, y: 8.5, w: 47, h: 47 }, 9.5)}" fill="none" stroke="${palette.bracket}" stroke-width="3.2" stroke-linecap="square"/>`,
  bars(MARK_BARS, palette.bars),
].join(''));

export const tinyMarkSvg = (palette: LogoPalette = LOGO_PALETTES.dark) => svg('0 0 16 16', rect({ x: 0, y: 0, w: 16, h: 16 }, 3, `fill="${palette.tile}"`) + bars(TINY_BARS, palette.bars));
