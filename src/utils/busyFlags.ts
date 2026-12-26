/**
 * "Generating…" marks saved while a request ran. Nothing resumes them after opening a project, and
 * a mark left on would keep its buttons disabled for good (#38), so they are cleared on load.
 */
export const clearBusyFlags = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map((item) => clearBusyFlags(item)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
    if (key === 'creatureBusyStep') return [key, null];
    if (/^isGenerating/.test(key) && typeof entry === 'boolean') return [key, false];
    return [key, clearBusyFlags(entry)];
  })) as T;
};
