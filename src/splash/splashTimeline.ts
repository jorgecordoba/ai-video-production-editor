/** Times of the start animations in seconds, for the picture (renderSplashFrame.ts) and the sound (startSound.ts). */
export type SplashVariant = 'rec' | 'cut' | 'gels' | 'prism';

/** When each one has become the logo. What comes after is the same in all. */
export const LOGO_AT: Record<SplashVariant, number> = { rec: 2.35, cut: 2.1, gels: 2.35, prism: 2.2 };

/** Seconds after the logo is there: it stays, and then its corners open to those of the window. */
export const OPEN_AFTER = 0.5;
export const END_AFTER = 1;

export const REDUCED = { in: 0.18, out: 0.4, end: 0.6 } as const;

export const splashDuration = (variant: SplashVariant, reducedMotion = false): number => (reducedMotion ? REDUCED.end : LOGO_AT[variant] + END_AFTER);
