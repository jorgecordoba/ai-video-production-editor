// The effect layers of a clip. Apart from effects.ts, whose list of effects only exists in the built app, so that tests can load it.
import type { ClipEffectLayer, EffectType, TimelineClip } from '../types.ts';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const LEGACY_EFFECT_LAYER_PREFIX = 'legacy';

export const getLegacyEffectLayerId = (effect: EffectType) => `${LEGACY_EFFECT_LAYER_PREFIX}:${effect}`;

export const normalizeEffectLayer = (layer: Partial<ClipEffectLayer> & Pick<ClipEffectLayer, 'effect'>, fallbackIndex = 0): ClipEffectLayer => {
  const intensity = clamp(Number(layer.intensity ?? 100), 0, 100);
  const rawId = typeof layer.id === 'string' ? layer.id.trim() : '';
  return {
    ...layer,
    id: rawId || `fx-${layer.effect}-${fallbackIndex + 1}`,
    effect: layer.effect,
    intensity,
    enabled: layer.enabled !== false,
  };
};

export const getClipEffectLayers = (clip: Pick<TimelineClip, 'effect' | 'effects'>): ClipEffectLayer[] => {
  if (Array.isArray(clip.effects) && clip.effects.length > 0) {
    const normalized = clip.effects
      .map((entry, index) => normalizeEffectLayer(entry, index))
      .filter((entry, index, all) => all.findIndex((candidate) => candidate.id === entry.id) === index);
    if (normalized.length > 0) return normalized;
  }

  if (clip.effect) {
    return [{
      id: getLegacyEffectLayerId(clip.effect),
      effect: clip.effect,
      intensity: 100,
      enabled: true,
    }];
  }

  return [];
};

export const syncClipEffectsLegacyField = <T extends Pick<TimelineClip, 'effect' | 'effects'>>(
  clip: T,
  nextEffects: ClipEffectLayer[],
): T => {
  const normalized = nextEffects.map((entry, index) => normalizeEffectLayer(entry, index));
  const primary = normalized[0]?.effect || null;
  return {
    ...clip,
    effects: normalized,
    effect: primary,
  };
};
