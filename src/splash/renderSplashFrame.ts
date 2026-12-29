/**
 * The start animation as a function of time: the same `t` and options give the same picture. The page draws it on a
 * canvas in a worker, and scripts/brand/render-splash-preview.mjs into files.
 */
import { BRACKETS } from '../brand/appLogo.ts';
import { LOGO_PALETTES, STAGE } from '../brand/brandTokens.ts';
import { SCENES, backLight, logo } from './scenes.ts';
import { LOGO_AT, OPEN_AFTER, END_AFTER, REDUCED, splashDuration, type SplashVariant } from './splashTimeline.ts';
import { between, brackets, faded, mixBox, smooth, text, type Ctx, type Stage } from './stage.ts';

export { splashDuration, type SplashVariant } from './splashTimeline.ts';

export const SPLASH_VARIANTS: Array<{ id: SplashVariant; label: string; description: string }> = [
  { id: 'rec', label: 'REC', description: 'The red dot of a camera beats twice and parts into the bars of the logo.' },
  { id: 'cut', label: 'Five cuts', description: 'The needle of a timeline lights the five stages of a film, which fold into the bars.' },
  { id: 'gels', label: 'Light table', description: 'Colour gels cross on a light table and line up as the bars.' },
  { id: 'prism', label: 'Prism', description: 'Ribbons of light gather and stand up as the bars.' },
];

export type SplashOptions = {
  /** In CSS pixels: the caller scales the context for the screen. */
  width: number;
  height: number;
  variant: SplashVariant;
  /** The finished logo comes and goes, without movement. */
  reducedMotion?: boolean;
  background?: 'light' | 'dark';
};

/** Space between the open corners and the edges of the window, in pixels. */
const EDGE = 14;

/** Draws the moment `t`, in seconds. True when the animation is over. */
export function renderSplashFrame(ctx: Ctx, t: number, { width, height, variant, reducedMotion = false, background = 'dark' }: SplashOptions): boolean {
  const colours = LOGO_PALETTES[background];
  const stage: Stage = { ctx, colours, isDark: background === 'dark' };
  const scale = Math.min(width / STAGE.width, height / STAGE.height);
  ctx.clearRect(0, 0, width, height);
  if (t >= splashDuration(variant, reducedMotion)) return true;
  if (!(width > 0 && height > 0)) return false;

  const lockedAt = LOGO_AT[variant];
  const opens = reducedMotion ? smooth(between(t, REDUCED.out, REDUCED.end)) : smooth(between(t, lockedAt + OPEN_AFTER, lockedAt + END_AFTER));
  faded(stage, 1 - opens, () => { ctx.fillStyle = colours.background; ctx.fillRect(0, 0, width, height); });
  ctx.save();
  ctx.translate((width - STAGE.width * scale) / 2, (height - STAGE.height * scale) / 2);
  ctx.scale(scale, scale);
  if (reducedMotion) faded(stage, smooth(t / REDUCED.in) * (1 - opens), () => { backLight(stage); brackets(stage); logo(stage); });
  else if (t < lockedAt) SCENES[variant](stage, t);
  else {
    faded(stage, 1 - opens, () => backLight(stage));
    faded(stage, 1 - smooth(opens * 1.7), () => logo(stage));
    // The corners of the logo go to those of the window, whatever its shape, and are the last to leave.
    const edge = Math.min(EDGE, width / 2, height / 2);
    const window = { x: (STAGE.width - width / scale) / 2 + edge / scale, y: (STAGE.height - height / scale) / 2 + edge / scale, w: (width - 2 * edge) / scale, h: (height - 2 * edge) / scale };
    faded(stage, 1 - smooth(between(opens, 0.75, 1)), () => brackets(stage, mixBox(BRACKETS, window, opens)));
  }
  if (!reducedMotion) faded(stage, 0.85 * smooth(between(t, 0.15, 0.35)) * (1 - smooth(opens * 2)), () => text(stage, 'hint', 320, 334, colours.hint));
  ctx.restore();
  return false;
}
