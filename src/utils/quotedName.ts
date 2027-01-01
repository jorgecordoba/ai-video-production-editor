/** A name that a project or an agent chose, inside a question: short and flat, so that it cannot pass for a line of the app. */
export const flatName = (name: string): string => { const flat = name.replace(/[\s"“”]+/g, ' ').trim(); return flat.length > 40 ? `${flat.slice(0, 40)}…` : flat; };
export const quotedName = (name: string): string => `“${flatName(name)}”`;

/** What a picked file or address is called in a question. */
export const fileLabel = (file: { name: string } | null | undefined, url?: string | null): string => {
  if (file) return quotedName(file.name);
  if (!url || /^(?:blob|data):/i.test(url)) return 'a local file';
  const last = url.split(/[?#]/)[0].split(/[\\/]|%2F|%5C/i).filter(Boolean).at(-1) ?? url;
  try { return quotedName(decodeURIComponent(last)); } catch { return quotedName(last); }
};

const numbers = new Map<string, number>();
/** A short number for an address, the same each time: to see that a picture was swapped for another of the same name. */
export const addressNumber = (url: string): number => {
  if (!numbers.has(url)) numbers.set(url, numbers.size + 1);
  return numbers.get(url)!;
};
/** The same for a file, which may have no address. */
export const fileKey = (file: { name: string; size: number; lastModified: number } | null | undefined) => (file ? [file.name, file.size, file.lastModified] : null);
