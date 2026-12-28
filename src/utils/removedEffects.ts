/**
 * The GPU effects (Lens & Film FX, OpenFX) left the app in #104. Clips of older projects keep
 * their `fxStack` in the project file; nothing draws it. This only counts what no longer shows.
 */
export const removedEffectsOf = (clip: { fxStack?: unknown }): number => {
  const stack = clip.fxStack as { nodes?: unknown } | null | undefined;
  const list = Array.isArray(stack) ? stack : Array.isArray(stack?.nodes) ? stack.nodes : [];
  return list.slice(0, 99).filter((entry) => entry && typeof entry === 'object' && (entry as { enabled?: unknown }).enabled !== false).length;
};
