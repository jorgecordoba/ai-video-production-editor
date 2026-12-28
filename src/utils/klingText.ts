/** Kling's advanced boxes: one shot per line ("3| A close-up", with its seconds or without), and ids between commas. */
export const parseKlingMultiPrompt = (value: string): Array<{ prompt: string; duration?: number }> => {
  const lines = (value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines
    .map((line) => {
      const durationMatch = line.match(/^(\d+(?:\.\d+)?)\s*[\|:]\s*(.+)$/);
      if (durationMatch) {
        const duration = Number(durationMatch[1]);
        const prompt = durationMatch[2].trim();
        return {
          prompt,
          duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
        };
      }
      return { prompt: line };
    })
    .filter((entry) => !!entry.prompt);
};

export const parseCsvList = (value: string): string[] => {
  return (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};
