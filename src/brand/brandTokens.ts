/**
 * The logo of the application (#182): five colour bars, one for each stage of a film, in a rounded tile above the name,
 * framed by the corners of a viewfinder. Everything is measured on a stage of 640 × 360 units, the one of the start
 * animation: the finished logo is in its middle.
 */
export const APP_NAME = 'AI Video Studio';
export const STAGE = { width: 640, height: 360 } as const;

export type LogoPalette = {
  background: string;
  /** The soft light behind the logo. */
  glow: string;
  tile: string;
  tileBorder: string;
  bracket: string;
  text: string;
  hint: string;
  /** Script, Storyboard, Filming, Edit, Delivery. */
  bars: readonly [string, string, string, string, string];
  rec: string;
  recText: string;
  /** Lamp of the light table. */
  warm: string;
};

/** The light one has the same hues, darker: each bar has at least 4.4:1 on its white tile. */
export const LOGO_PALETTES: Record<'dark' | 'light', LogoPalette> = {
  dark: {
    background: '#0F1115', glow: '#1C2233', tile: '#171A20', tileBorder: '#3C4653', bracket: '#B3BBC7', text: '#F3F4F6', hint: '#9CA3AF',
    bars: ['#9CA3AF', '#AAB4FF', '#7C8CFF', '#D8B46A', '#57B894'], rec: '#E5484D', recText: '#F87171', warm: '#D8B46A',
  },
  light: {
    background: '#F5F2EB', glow: '#FFFFFF', tile: '#FFFFFF', tileBorder: '#C9C0B5', bracket: '#4B5563', text: '#1F2937', hint: '#4B5563',
    bars: ['#5B6472', '#6370D6', '#3B49C6', '#9C7422', '#247A5B'], rec: '#C81E2B', recText: '#B41B27', warm: '#E9B44C',
  },
};
