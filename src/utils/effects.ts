import { EffectType } from '../types';

export * from './clipEffectLayers';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const hasOverlayRenderer = (effect: EffectType) => {
  return (
    effect === EffectType.FIRE_OVERLAY ||
    effect === EffectType.LIGHTNING_OVERLAY ||
    effect === EffectType.EXPLOSION_OVERLAY ||
    effect === EffectType.GLITCH_OVERLAY ||
    effect === EffectType.COMIC
  );
};

export const buildStyleFilterForEffect = (effect: EffectType, intensity01: number) => {
  const i = clamp(intensity01, 0, 1);
  if (i <= 0) return '';

  switch (effect) {
    case EffectType.GRAYSCALE:
      return `grayscale(${Math.round(100 * i)}%)`;
    case EffectType.SEPIA:
      return `sepia(${Math.round(100 * i)}%)`;
    case EffectType.INVERT:
      return `invert(${Math.round(100 * i)}%)`;
    case EffectType.BLUR:
      return `blur(${(8 * i).toFixed(2)}px)`;
    case EffectType.VIBRANT:
      return `saturate(${(100 + 65 * i).toFixed(1)}%) contrast(${(100 + 12 * i).toFixed(1)}%)`;
    case EffectType.WARM_TONE:
      return `sepia(${(22 * i).toFixed(1)}%) saturate(${(100 + 30 * i).toFixed(1)}%) hue-rotate(${(-8 * i).toFixed(1)}deg)`;
    case EffectType.COOL_TONE:
      return `saturate(${(100 + 2 * i).toFixed(1)}%) hue-rotate(${(18 * i).toFixed(1)}deg) contrast(${(100 + 4 * i).toFixed(1)}%)`;
    case EffectType.NOIR:
      return `grayscale(${Math.round(100 * i)}%) contrast(${(100 + 40 * i).toFixed(1)}%) brightness(${(100 - 8 * i).toFixed(1)}%)`;
    case EffectType.VHS:
      return `contrast(${(100 + 20 * i).toFixed(1)}%) saturate(${(100 - 20 * i).toFixed(1)}%) blur(${(1.2 * i).toFixed(2)}px)`;
    case EffectType.VAN_GOGH:
      return `saturate(${(100 + 55 * i).toFixed(1)}%) contrast(${(100 + 32 * i).toFixed(1)}%) hue-rotate(${(-10 * i).toFixed(1)}deg) brightness(${(100 + 8 * i).toFixed(1)}%)`;
    case EffectType.ANIME:
      return `saturate(${(100 + 48 * i).toFixed(1)}%) contrast(${(100 + 42 * i).toFixed(1)}%) brightness(${(100 + 4 * i).toFixed(1)}%)`;
    case EffectType.WATERCOLOR:
      return `saturate(${(100 + 20 * i).toFixed(1)}%) contrast(${(100 - 4 * i).toFixed(1)}%) blur(${(0.9 * i).toFixed(2)}px) brightness(${(100 + 6 * i).toFixed(1)}%)`;
    case EffectType.COMIC:
      return `contrast(${(100 + 65 * i).toFixed(1)}%) saturate(${(100 + 22 * i).toFixed(1)}%) brightness(${(100 - 2 * i).toFixed(1)}%)`;
    case EffectType.GLITCH_OVERLAY:
      return `contrast(${(100 + 32 * i).toFixed(1)}%) saturate(${(100 + 22 * i).toFixed(1)}%) hue-rotate(${(-6 * i).toFixed(1)}deg)`;
    default:
      return '';
  }
};

export const mergeFilterChunk = (base: string, chunk: string) => {
  const cleanChunk = chunk.trim();
  if (!cleanChunk) return base;
  return base ? `${base} ${cleanChunk}` : cleanChunk;
};
