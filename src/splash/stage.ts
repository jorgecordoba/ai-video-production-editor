/** What the four start animations draw with. All in units of the 640 × 360 stage. */
import { BARS, BAR_WIDTH, BRACKETS, BRACKET_ARM, BRACKET_WIDTH, NAME_AT, TILE, TILE_RADIUS, cornersOf, type Box } from '../brand/appLogo.ts';
import { BRAND_TEXTS } from '../brand/brandGlyphs.generated.ts';
import type { LogoPalette } from '../brand/brandTokens.ts';

export type Ctx = CanvasRenderingContext2D;
export type Point = readonly [number, number];
export type Stage = { ctx: Ctx; colours: LogoPalette; isDark: boolean };

export const clamp = (value: number) => Math.max(0, Math.min(1, value));
export const mix = (from: number, to: number, k: number) => from + (to - from) * k;
export const mixPoint = (from: Point, to: Point, k: number): Point => [mix(from[0], to[0], k), mix(from[1], to[1], k)];
export const mixBox = (from: Box, to: Box, k: number): Box => ({ x: mix(from.x, to.x, k), y: mix(from.y, to.y, k), w: mix(from.w, to.w, k), h: mix(from.h, to.h, k) });
export const mixColour = (from: string, to: string, k: number) => {
  const [a, b] = [from, to].map((colour) => parseInt(colour.slice(1), 16));
  return `#${[16, 8, 0].map((shift) => Math.round(mix((a >> shift) & 255, (b >> shift) & 255, clamp(k))).toString(16).padStart(2, '0')).join('')}`;
};
/** #RRGGBB with an opacity. */
export const withAlpha = (colour: string, alpha: number) => `${colour}${Math.round(clamp(alpha) * 255).toString(16).padStart(2, '0')}`;

export const smooth = (k: number) => 0.5 - Math.cos(Math.PI * clamp(k)) / 2;
export const easeOut = (k: number) => 1 - (1 - clamp(k)) ** 3;
export const easeInOut = (k: number) => { const x = clamp(k); return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2; };
/** How far `t` is between two times, 0 to 1. */
export const between = (t: number, from: number, to: number) => clamp((t - from) / (to - from));

const paths = new Map<string, Path2D>();
const pathOf = (d: string) => {
  let path = paths.get(d);
  if (!path) paths.set(d, path = new Path2D(d));
  return path;
};

/** Draws with its own opacity, and leaves the canvas as it was. */
export const faded = ({ ctx }: Stage, alpha: number, draw: () => void) => {
  if (alpha <= 0.003) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  draw();
  ctx.restore();
};

export const box = ({ ctx }: Stage, { x, y, w, h }: Box, radius: number | number[], fill: string | null, stroke?: string, lineWidth = 1) => {
  if (w <= 0 || h <= 0) return;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  // A canvas does not take a width of 0: it would go on with the one before.
  if (stroke && lineWidth > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
};

export const text = ({ ctx }: Stage, key: keyof typeof BRAND_TEXTS, x: number, y: number, colour: string) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = colour;
  ctx.fill(pathOf(BRAND_TEXTS[key].d));
  ctx.restore();
};

/** Round light that ends in nothing, without a ring. */
export const light = ({ ctx }: Stage, x: number, y: number, radius: number, colour: string, alpha: number) => {
  if (alpha <= 0.003) return;
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  for (let step = 0; step <= 8; step += 1) gradient.addColorStop(step / 8, withAlpha(colour, alpha * (1 - smooth(step / 8))));
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
};

export const brackets = (stage: Stage, frame: Box = BRACKETS, colour = stage.colours.bracket, arm: number = BRACKET_ARM) => {
  const { ctx } = stage;
  ctx.strokeStyle = colour;
  ctx.lineWidth = BRACKET_WIDTH;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.stroke(new Path2D(cornersOf(frame, arm)));
};

export const tile = (stage: Stage, area: Box = TILE) => box(stage, area, TILE_RADIUS * (area.w / TILE.w), stage.colours.tile, stage.colours.tileBorder, 1.5);
export const bar = (stage: Stage, index: number, area: Box = BARS[index], colour = stage.colours.bars[index]) => box(stage, area, Math.min(BAR_WIDTH / 2, area.w / 2, area.h / 2), colour);
export const bars = (stage: Stage) => BARS.forEach((_, index) => bar(stage, index));

export const NAME_HALF = BRAND_TEXTS.name.width / 2 + 4;
export const name = (stage: Stage, dy = 0) => text(stage, 'name', NAME_AT.x, NAME_AT.y + dy, stage.colours.text);
/** The name, only between two places across. */
export const nameBetween = (stage: Stage, from: number, to: number, dy = 0) => {
  if (to <= from) return;
  const { ctx } = stage;
  ctx.save();
  ctx.beginPath();
  ctx.rect(from, NAME_AT.y - 38, to - from, 52);
  ctx.clip();
  name(stage, dy);
  ctx.restore();
};
