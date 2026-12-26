/**
 * "Generating…" marks saved while a request ran. Nothing resumes them after opening a project, and
 * a mark left on would keep its buttons disabled for good (#38), so they are cleared on load.
 */
export const clearBusyFlags = <T>(value: T, depth = 0): T => {
  if (depth > 50) return value; // deeper than any project: a damaged file still opens
  if (Array.isArray(value)) return value.map((item) => clearBusyFlags(item, depth + 1)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
    if (key === 'creatureBusyStep') return [key, null];
    if (/^isGenerating/.test(key) && typeof entry === 'boolean') return [key, false];
    return [key, clearBusyFlags(entry, depth + 1)];
  })) as T;
};
