/**
 * How each start animation becomes the logo (#182). Each function draws one moment, `t` seconds after the start, and at
 * LOGO_AT what it draws is the logo: renderSplashFrame.ts goes on from there.
 */
import { BARS, BRACKETS, BRACKET_ARM, NAME_AT, TILE, type Box } from '../brand/appLogo.ts';
import type { SplashVariant } from './splashTimeline.ts';
import { NAME_HALF, bar, bars, between, box, brackets, easeInOut, easeOut, faded, light, mix, mixBox, mixColour, mixPoint, name, nameBetween, smooth, text, tile, withAlpha, type Point, type Stage } from './stage.ts';

const GLOW = 330;
const studioLight = (stage: Stage, amount = 1) => light(stage, 320, 180, GLOW, stage.colours.glow, amount);
/** The tile comes out of its own middle. */
const growingTile = (stage: Stage, k: number) => faded(stage, k * 1.5, () => { const w = TILE.w * mix(0.72, 1, easeOut(k)); tile(stage, { x: 320 - w / 2, y: 144 - w / 2, w, h: w }); });

/* A red dot of a camera that records. At its second beat it leaves, stretches, and parts into the five bars. */
const DOT: Point = [243, 121];
const CAPSULE: Box = { x: BARS[0].x, y: 135, w: 46.4, h: 18 };
const DROPS = [11, 14, 18, 13, 10];
const rec = (stage: Stage, t: number) => {
  const { colours } = stage;
  studioLight(stage);
  const wide = easeInOut(between(t, 0.75, 1.9));
  faded(stage, smooth(t / 0.2), () => brackets(stage, mixBox({ x: 210, y: 92, w: 220, h: 176 }, BRACKETS, wide)));
  const leaves = between(t, 0.72, 1.25);
  faded(stage, smooth(t / 0.2) * (1 - smooth(leaves * 4)), () => text(stage, 'rec', DOT[0] + 20 - 12 * smooth(leaves * 4), DOT[1] + 6.7, colours.recText));
  growingTile(stage, between(t, 1.5, 1.85));

  const parts = easeInOut(between(t, 1.25, 1.65));
  if (parts <= 0) {
    // Two soft beats of 0.48 s; the dot goes at the top of the second.
    const beat = t < 0.72 ? Math.sin((Math.PI * t) / 0.48) ** 2 : 1;
    const radius = mix(9, 12.5, beat);
    const move = easeInOut(leaves);
    const [cx, cy] = mixPoint(mixPoint(DOT, [286, 108], move), mixPoint([286, 108], [320, 144], move), move);
    const w = mix(radius * 2, CAPSULE.w, smooth(between(t, 0.86, 1.25)));
    const h = mix(radius * 2, CAPSULE.h, move);
    faded(stage, smooth(t / 0.2), () => {
      light(stage, cx, cy, 40, colours.rec, mix(0.18, 0.42, beat) * (1 - move));
      box(stage, { x: cx - w / 2, y: cy - h / 2, w, h }, Math.min(w, h) / 2, colours.rec);
    });
  } else {
    BARS.forEach((end, index) => {
      const slice: Box = { x: CAPSULE.x + (CAPSULE.w / 5) * index, y: CAPSULE.y, w: CAPSULE.w / 5, h: CAPSULE.h };
      const drop: Box = { x: end.x, y: 144 - DROPS[index] / 2, w: end.w, h: DROPS[index] };
      const grown = easeOut(between(t, 1.52 + index * 0.025, 1.95 + index * 0.025));
      const now = mixBox(mixBox(slice, drop, parts), end, grown);
      const outer = mix(CAPSULE.h / 2, 3.2, parts), inner = 3.2 * parts;
      const [left, right] = [index === 0 ? outer : inner, index === 4 ? outer : inner];
      box(stage, now, [left, right, right, left], mixColour(colours.rec, colours.bars[index], smooth(between(t, 1.3, 1.75))));
    });
  }
  // The corners pull the name open from its middle.
  const open = NAME_HALF * easeOut(between(t, 1.85, 2.3));
  nameBetween(stage, 320 - open, 320 + open);
};

/* The needle of a timeline lights the five stages of a film, and they fold into the bars. */
const CARD = { x: 65, y: 138, w: 94, h: 84, step: 104 };
const STRIPS = [58, 72, 88, 68, 50];
const cardInside = (stage: Stage, index: number, x: number, colour: string) => {
  const { ctx, colours } = stage;
  const y = CARD.y;
  text(stage, `stage${index as 0 | 1 | 2 | 3 | 4}`, x + 9, y + 17, colour);
  const soft = withAlpha(colour, 0.38);
  if (index === 0) [62, 74, 50, 66].forEach((w, line) => box(stage, { x: x + 9, y: y + 29 + line * 11, w, h: 4 }, 2, line ? soft : colour));
  if (index === 1) [0, 1, 2, 3].forEach((cell) => box(stage, { x: x + 9 + (cell % 2) * 40, y: y + 27 + Math.floor(cell / 2) * 25, w: 36, h: 21 }, 3, cell ? soft : withAlpha(colour, 0.7)));
  if (index === 2) {
    box(stage, { x: x + 9, y: y + 27, w: 76, h: 46 }, 4, soft);
    ctx.beginPath(); ctx.arc(x + 47, y + 50, 11, 0, Math.PI * 2); ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 47, y + 50, 4, 0, Math.PI * 2); ctx.fillStyle = colour; ctx.fill();
  }
  if (index === 3) ([[9, 28, 34, 1], [46, 28, 39, 0.4], [9, 44, 48, 0.4], [60, 44, 25, 0.8], [9, 60, 60, 0.6]] as const).forEach(([dx, dy, w, a]) => box(stage, { x: x + dx, y: y + dy, w, h: 12 }, 2.5, withAlpha(colour, a)));
  if (index === 4) {
    box(stage, { x: x + 9, y: y + 27, w: 76, h: 46 }, 4, soft);
    ctx.beginPath(); ctx.moveTo(x + 37, y + 50); ctx.lineTo(x + 44, y + 57); ctx.lineTo(x + 58, y + 42);
    ctx.strokeStyle = colours.text; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  }
};
const cut = (stage: Stage, t: number) => {
  const { ctx, colours } = stage;
  studioLight(stage, smooth(between(t, 1.2, 1.8)));
  const arrives = smooth(t / 0.28);
  const folds = easeInOut(between(t, 1.12, 1.55));
  const ruler = arrives * (1 - smooth(between(t, 1.05, 1.25)));
  faded(stage, ruler * 0.7, () => {
    ctx.fillStyle = colours.hint;
    ctx.fillRect(57, 122, 526, 1);
    for (let tick = 0; tick <= 25; tick += 1) ctx.fillRect(65 + tick * 20.4, tick % 5 ? 118 : 114, 1, tick % 5 ? 4 : 8);
  });
  growingTile(stage, between(t, 1.5, 1.82));
  const needle = mix(65, 580, smooth(between(t, 0.2, 1.05)));
  BARS.forEach((end, index) => {
    const colour = colours.bars[index];
    const x = CARD.x + index * CARD.step;
    const lit = smooth(between(needle, x - 4, x + CARD.w * 0.55));
    const card: Box = { x, y: CARD.y, w: CARD.w, h: CARD.h };
    const strip: Box = { x: 320 + (index - 2) * 30 - 11, y: 180 - STRIPS[index] / 2, w: 22, h: STRIPS[index] };
    const now = mixBox(mixBox(card, strip, folds), end, easeInOut(between(t, 1.45, 1.85)));
    const radius = Math.min(mix(7, 3.2, folds), now.w / 2);
    faded(stage, arrives, () => {
      // The colour of the border fills the card while it folds.
      box(stage, now, radius, mixColour(mixColour(colours.background, colours.tile, mix(0.6, 1, lit)), colour, smooth(folds * 1.6)), mixColour(colours.tileBorder, colour, Math.max(lit, folds)), 1.5 * (1 - folds));
      faded(stage, mix(0.35, 1, lit) * (1 - smooth(folds * 3)), () => { ctx.beginPath(); ctx.rect(now.x, now.y, now.w, now.h); ctx.clip(); cardInside(stage, index, now.x, mixColour(colours.hint, colour, lit)); });
    });
  });
  faded(stage, ruler, () => {
    ctx.fillStyle = colours.bars[2];
    ctx.fillRect(needle - 1, 118, 2, 114);
    ctx.beginPath(); ctx.moveTo(needle - 5, 110); ctx.lineTo(needle + 5, 110); ctx.lineTo(needle, 119); ctx.fill();
  });
  const frame = easeOut(between(t, 1.5, 1.95));
  faded(stage, frame, () => brackets(stage, mixBox({ x: 180, y: 118, w: 280, h: 124 }, BRACKETS, frame)));
  // It comes up from behind an edge, as a card into its place.
  const rises = easeOut(between(t, 1.72, 2.06));
  if (rises > 0) nameBetween(stage, 320 - NAME_HALF, 320 + NAME_HALF, 46 * (1 - rises));
};

/* Colour gels fall on a light table, their colours mix where they cross, and they line up. */
type Gel = { from: Point; at: Point; cross: Point; turn: number; crossTurn: number; w: number; h: number };
const GELS: Gel[] = [
  { from: [-90, 60], at: [196, 176], cross: [272, 176], turn: -24, crossTurn: -21, w: 30, h: 146 },
  { from: [180, -120], at: [258, 164], cross: [296, 172], turn: -11, crossTurn: -14, w: 32, h: 158 },
  { from: [330, 480], at: [326, 178], cross: [320, 168], turn: 7, crossTurn: 5, w: 32, h: 168 },
  { from: [560, -120], at: [392, 170], cross: [346, 176], turn: 19, crossTurn: 17, w: 30, h: 154 },
  { from: [740, 300], at: [452, 180], cross: [368, 172], turn: -16, crossTurn: -13, w: 28, h: 142 },
];
const LINED = [62, 80, 98, 76, 54];
const gels = (stage: Stage, t: number) => {
  const { ctx, colours, isDark } = stage;
  const cools = smooth(between(t, 1.55, 2.25));
  studioLight(stage, cools);
  light(stage, 320, 176, 340, colours.warm, (isDark ? 0.3 : 0.5) * smooth(t / 0.4) * (1 - cools));
  const inward = easeInOut(between(t, 0.95, 2.0));
  faded(stage, smooth(t / 0.3) * mix(0.75, 1, inward), () => brackets(stage, mixBox({ x: 50, y: 46, w: 540, h: 268 }, BRACKETS, inward), mixColour(mixColour(colours.warm, colours.bracket, 0.25), colours.bracket, inward)));
  growingTile(stage, between(t, 1.62, 1.95));
  GELS.forEach((gel, index) => {
    const falls = easeOut(between(t, 0.12 + index * 0.05, 0.62 + index * 0.05));
    if (falls <= 0) return;
    const crosses = smooth(between(t, 0.72, 1.18));
    const lines = easeInOut(between(t, 1.15, 1.62));
    const seats = easeInOut(between(t, 1.55, 1.98));
    const end = BARS[index];
    const [cx, cy] = mixPoint(mixPoint(mixPoint(mixPoint(gel.from, gel.at, falls), gel.cross, crosses), [320 + (index - 2) * 19, 162], lines), [end.x + end.w / 2, 144], seats);
    const w = mix(mix(gel.w, 12, lines), end.w, seats), h = mix(mix(gel.h, LINED[index], lines), end.h, seats);
    const turn = mix(mix(mix(gel.turn * 2.2, gel.turn, falls), gel.crossTurn, crosses), 0, lines);
    const radius = Math.min(mix(5, 3.2, lines), w / 2);
    const area: Box = { x: -w / 2, y: -h / 2, w, h };
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((turn * Math.PI) / 180);
    // Film lets the light through; the bars of the logo do not.
    const solid = smooth(between(t, 1.3, 1.75));
    faded(stage, 0.66 * (1 - solid), () => { ctx.globalCompositeOperation = isDark ? 'screen' : 'multiply'; box(stage, area, radius, colours.bars[index]); });
    faded(stage, 0.5 * (1 - solid), () => box(stage, area, radius, null, mixColour(colours.bars[index], isDark ? '#FFFFFF' : '#000000', 0.25), 0.8));
    faded(stage, solid, () => box(stage, area, radius, colours.bars[index]));
    ctx.restore();
  });
  // The lamp goes over the name.
  const sweep = between(t, 1.85, 2.3);
  const x = mix(320 - NAME_HALF, 320 + NAME_HALF, smooth(sweep));
  nameBetween(stage, 320 - NAME_HALF, x);
  if (sweep > 0) light(stage, x, NAME_AT.y - 14, 60, colours.warm, 0.4 * Math.sin(Math.PI * sweep));
};

/* Ribbons of light come out of a field of dots, gather, and stand up as the bars. */
type Ribbon = readonly [Point, Point, Point, Point];
const FLOW: Ribbon[] = [
  [[-30, 246], [120, 236], [190, 150], [330, 158]],
  [[-30, 208], [100, 212], [200, 132], [350, 150]],
  [[-30, 172], [130, 150], [240, 158], [372, 146]],
  [[670, 120], [540, 116], [430, 170], [292, 156]],
  [[670, 176], [520, 196], [420, 158], [276, 152]],
];
const GATHER: Array<readonly [Point, Point]> = [[[176, 236], [262, 208]], [[204, 206], [284, 204]], [[262, 262], [316, 222]], [[436, 204], [356, 204]], [[462, 234], [372, 210]]];
/** The first part of a curve. */
const firstPart = (curve: Ribbon, u: number): Ribbon => {
  const [a, b, c, d] = curve;
  const ab = mixPoint(a, b, u), bc = mixPoint(b, c, u), cd = mixPoint(c, d, u), abc = mixPoint(ab, bc, u), bcd = mixPoint(bc, cd, u);
  return [a, ab, abc, mixPoint(abc, bcd, u)];
};
const mixRibbon = (from: Ribbon, to: Ribbon, k: number) => from.map((point, index) => mixPoint(point, to[index], k)) as unknown as Ribbon;
const prism = (stage: Stage, t: number) => {
  const { ctx, colours, isDark } = stage;
  studioLight(stage, smooth(t / 0.5));
  faded(stage, 0.42 * smooth(t / 0.4) * (1 - smooth(between(t, 1.15, 1.6))), () => {
    ctx.fillStyle = colours.hint;
    for (let row = -3; row <= 3; row += 1) for (let column = -6; column <= 6; column += 1) {
      const wave = 0.5 + 0.5 * Math.sin(t * 5 - Math.hypot(row, column) * 0.9);
      ctx.beginPath(); ctx.arc(320 + column * 44, 180 + row * 44, 0.9 + 0.8 * wave, 0, Math.PI * 2); ctx.fill();
    }
  });
  const sharp = easeInOut(between(t, 1.05, 1.5));
  light(stage, 320, 144, 90, colours.bars[2], (isDark ? 0.3 : 0.2) * Math.sin(Math.PI * between(t, 0.55, 1.75)));
  growingTile(stage, between(t, 1.2, 1.55));
  BARS.forEach((end, index) => {
    const x = end.x + end.w / 2, top = end.y + end.w / 2, bottom = end.y + end.h - end.w / 2;
    const upright: Ribbon = [[x, bottom], [x, mix(bottom, top, 1 / 3)], [x, mix(bottom, top, 2 / 3)], [x, top]];
    const [far, bend] = GATHER[index];
    const gathered: Ribbon = [far, bend, [x, 196], [x, top]];
    const gathers = easeInOut(between(t, 0.48, 1.1));
    const sway = 9 * Math.sin(t * 4 + index * 1.3) * (1 - gathers);
    const flow = FLOW[index].map(([px, py], point) => [px, py + sway * (point === 1 ? 1 : point === 2 ? -1 : 0)] as const) as unknown as Ribbon;
    const curve = mixRibbon(mixRibbon(firstPart(flow, mix(0.05, 1, smooth(t / 0.6))), gathered, gathers), upright, sharp);
    const stroke = (width: number, alpha: number) => faded(stage, alpha * smooth(t / 0.3), () => {
      ctx.beginPath(); ctx.moveTo(...curve[0]); ctx.bezierCurveTo(...curve[1], ...curve[2], ...curve[3]);
      ctx.strokeStyle = colours.bars[index]; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke();
    });
    const width = mix(mix(2, 3.4, gathers), end.w, sharp);
    // Out of focus until they stand.
    for (const [extra, alpha] of [[15, 0.05], [9, 0.09], [4.5, 0.16]]) stroke(width + extra, alpha * (1 - sharp));
    stroke(width, mix(0.8, 1, sharp));
  });
  const thrown = easeOut(between(t, 1.45, 1.95));
  faded(stage, thrown * 2, () => brackets(stage, mixBox(TILE, BRACKETS, thrown), colours.bracket, mix(8, BRACKET_ARM, thrown)));
  // From behind, into focus.
  const focus = easeOut(between(t, 1.78, 2.15));
  faded(stage, focus, () => {
    const size = mix(0.86, 1, focus);
    ctx.translate(NAME_AT.x, NAME_AT.y - 14); ctx.scale(size, size); ctx.translate(-NAME_AT.x, 14 - NAME_AT.y);
    name(stage);
  });
};

/** The finished logo. */
export const logo = (stage: Stage) => { tile(stage); bars(stage); name(stage); };
export const backLight = studioLight;
export const SCENES: Record<SplashVariant, (stage: Stage, t: number) => void> = { rec, cut, gels, prism };
