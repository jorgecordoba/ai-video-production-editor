/** What the Video page needs before it can generate, and the one line that says it beside the button (#220). */
export type GenerationReadinessItem = {
  label: string;
  detail: string;
  title?: string;
  state: 'ready' | 'needed' | 'optional';
};

export type ReadinessNote = { label: string; text: string; state: 'ready' | 'needed' };

/** What is missing first, with words that say what to do; then what is ready. What is optional, and the price, are not repeated here. */
export const getReadinessLine = (items: GenerationReadinessItem[]): ReadinessNote[] => {
  const notes = items
    .filter((item) => item.state !== 'optional' && item.label !== 'Cost' && !(item.label === 'Prompt' && item.state === 'ready'))
    .map((item): ReadinessNote => ({
      label: item.label,
      text: item.state === 'needed' && item.label !== 'Prompt' && item.label !== 'API' ? `${item.label}: ${item.detail}` : item.detail,
      state: item.state === 'needed' ? 'needed' : 'ready',
    }));
  return [...notes.filter((note) => note.state === 'needed'), ...notes.filter((note) => note.state === 'ready')];
};
