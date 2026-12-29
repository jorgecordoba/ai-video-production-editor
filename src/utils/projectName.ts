import type { StoryBible } from '../types';

/** What a project with no name has in its file. It is not a name: a title says more (#188). */
export const UNTITLED = 'Untitled Project';

/** A name as one short line: a project of someone else can have anything in it, and it goes to questions and to language models. */
export const cleanName = (name: string): string => [...name.slice(0, 1000).replace(/[\p{Cc}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 120).join('').trim();

/** What is a name or a title: '' for none and for the placeholder. */
export const named = (value: unknown): string => {
  const name = typeof value === 'string' ? value.trim() : '';
  return name === UNTITLED ? '' : name;
};

/** The one name of a project, wherever it is shown: the one it was given, else the title of its film, else its folder. */
export const projectLabel = (name: unknown, title: unknown, folder?: string | null): string => [name, title, folder?.split(/[\\/]/).filter(Boolean).pop()].map((value) => named(typeof value === 'string' ? cleanName(value) : '')).find(Boolean) || UNTITLED;

/** The name for project.json: only a given one. A title kept there would stay when the film gets another. */
export const nameForFile = (name: unknown): string => named(name) || UNTITLED;

/** The name of a project just read from its folder, for lists of several. */
export const loadedProjectLabel = (project: { name?: unknown; storyBible?: Partial<StoryBible> | null }, known: string | undefined, folder: string): string => [project.name, project.storyBible?.title, known].map((value) => projectLabel(value, '', '')).find((label) => label !== UNTITLED) ?? projectLabel('', '', folder);

const LONGEST_TITLE = 60;

/** A title from what someone wrote: its first sentence, or as many whole words as fit (#190). */
export const titleFromIdea = (idea: string): string => {
  const line = idea.trim().slice(0, 500).split(/\r?\n/)[0].replace(/\s+/g, ' ');
  const sentence = line.split(/(?<=[.!?…。！？])\s|(?<=[。！？])/)[0].replace(/[.。\s]+$/, '');
  if ([...sentence].length <= LONGEST_TITLE) return sentence;
  const words = [...sentence].slice(0, LONGEST_TITLE + 1).join('');
  const cut = words.lastIndexOf(' ');
  const whole = cut > 0 ? words.slice(0, cut) : [...sentence].slice(0, LONGEST_TITLE).join('');
  return whole.replace(/[\s,;:.–—-]+$/, '');
};
