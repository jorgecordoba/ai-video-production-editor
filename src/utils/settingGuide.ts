/**
 * The six questions behind "Help me describe it" (#252). The answers live in "Always true on screen", one line for
 * each with its name in front: no other text is saved, and the lines are read back when the window opens again.
 */
export const SETTING_TOPICS = [
  { id: 'technology', label: 'Technology and transport', question: 'What do people use, and how do they move?', example: 'e.g. Whale-oil lamps, hand tools, wooden boats and horse carts.' },
  { id: 'buildings', label: 'Buildings and materials', question: 'What are houses, streets and rooms made of?', example: 'e.g. Black tarred wood on stone piles. Copper roofs gone green.' },
  { id: 'people', label: 'People and clothes', question: 'What do people wear, and what sets groups apart?', example: 'e.g. Waxed wool in rust and grey. Guild members wear a brass fish pin.' },
  { id: 'signs', label: 'Signs and writing', question: 'What language, script or form are signs, posters and labels in?', example: 'e.g. Hand-painted pictures, no letters.' },
  { id: 'light', label: 'Light, weather and colour', question: 'What light, weather and colours repeat?', example: 'e.g. Low grey light and drizzle. Everything is wet.' },
  { id: 'never', label: 'Never seen', question: 'What would break the illusion?', example: 'e.g. Mobile phones, cars, plastic, neon.' },
] as const;
export type SettingTopic = (typeof SETTING_TOPICS)[number]['id'];
export type SettingAnswers = Record<SettingTopic, string> & { /** What was written with no question. */ rest: string };

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const topicOf = (line: string) => SETTING_TOPICS.find(({ label }) => line.trimStart().toLowerCase().startsWith(`${label.toLowerCase()}:`));

/**
 * The text as answers. Only a line that is whole by itself is one. What was written by hand under a name, as a list
 * under "Never seen:", stays with its name in `rest`: apart from it, it would say the opposite.
 */
export const readSettingAnswers = (text: string): SettingAnswers => {
  const answers: SettingAnswers = { technology: '', buildings: '', people: '', signs: '', light: '', never: '', rest: '' };
  const blocks: string[][] = [[]];
  for (const line of text.split('\n')) {
    if (topicOf(line)) blocks.push([line]);
    else blocks.at(-1)!.push(line);
  }
  const rest: string[] = [];
  for (const [first = '', ...more] of blocks) {
    const topic = topicOf(first);
    const value = topic ? first.trimStart().slice(topic.label.length + 1).trim() : '';
    if (topic && value && !more.some((line) => line.trim())) answers[topic.id] = [answers[topic.id], value].filter(Boolean).join(' ');
    else rest.push(first, ...more);
  }
  return { ...answers, rest: rest.join('\n').trim() };
};

/** The answers as the text of the field: what was there first, then a line for each question with an answer. */
export const writeSettingAnswers = (answers: SettingAnswers) =>
  [answers.rest.trim(), ...SETTING_TOPICS.map(({ id, label }) => (oneLine(answers[id]) ? `${label}: ${oneLine(answers[id])}` : ''))].filter(Boolean).join('\n');
