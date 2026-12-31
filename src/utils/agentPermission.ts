import { visible } from './showable.ts';
import type { AcpToolCallUpdate, LocalAgentEvent, LocalAgentId } from '../services/localAgentsService.ts';

export type PermissionRequest = Extract<LocalAgentEvent, { type: 'permission' }>;
export type PermissionPart = { label: string; text: string };

const LONGEST = 20_000;
/** The spaces at the start of a line of code are no trick. */
const visibleLine = (line: string) => { const [indent] = /^(?:[+-] )? {0,40}/.exec(line)!; return indent + visible(line.slice(indent.length)); };
/** Whole, a line each, with what cannot be seen made visible. What does not fit is told, never dropped in silence. */
const readable = (text: string) => {
  const lines = text.replace(/\t/g, '  ').split(/\r?\n/).map(visibleLine).join('\n');
  return lines.length > LONGEST ? `${lines.slice(0, LONGEST)}\n[Cut here: ${lines.length - LONGEST} more characters are not shown]` : lines;
};
const words = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 1) ?? '');
const quoted = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);
const commandOf = (value: unknown) => (Array.isArray(value) ? value.map((word) => quoted(String(word))).join(' ') : words(value));

/** Only what changes: the lines that leave with "-", those that come with "+". */
const changeOf = (before: string, after: string) => {
  const old = before ? before.split('\n') : [];
  const next = after ? after.split('\n') : [];
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start += 1;
  let end = 0;
  while (end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end += 1;
  return [...old.slice(start, old.length - end).map((line) => `- ${line}`), ...next.slice(start, next.length - end).map((line) => `+ ${line}`)].join('\n') || '(no change)';
};

const isEmpty = (value: unknown) => value === undefined || value === null || (typeof value === 'object' && !Object.keys(value).length);
/** What the agent said before about this call, with what it says now on top. Nothing takes the place of something. */
export const mergeToolCall = (before: AcpToolCallUpdate | undefined, now: AcpToolCallUpdate): AcpToolCallUpdate => ({
  ...before, ...Object.fromEntries(Object.entries(now).filter(([, value]) => !isEmpty(value))),
}) as AcpToolCallUpdate;

/** All that the user needs to decide (#255): the command, its folder, the files and the changes, not only a title that the agent wrote. */
export const describePermission = (call: AcpToolCallUpdate | undefined): { title: string; parts: PermissionPart[] } => {
  const parts: PermissionPart[] = [];
  const add = (label: string, text: string) => { if (text.trim()) parts.push({ label, text: readable(text) }); };
  const input = call?.rawInput;
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const { command, cwd, ...rest } = input as Record<string, unknown>;
    if (command !== undefined && command !== null) add('Command', commandOf(command));
    if (cwd !== undefined && cwd !== null) add('Folder', words(cwd));
    add('Details', Object.entries(rest).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => `${key}: ${words(value)}`).join('\n'));
  } else if (input !== undefined && input !== null) add('Details', words(input));
  add('Files', (call?.locations ?? []).map(({ path }) => path).join('\n'));
  for (const entry of call?.content ?? []) {
    if (entry.type === 'diff') add(`Change in ${visible(entry.path ?? 'a file')}`, changeOf(entry.oldText ?? '', entry.newText ?? ''));
    else add('The agent says', entry.content?.text ?? entry.text ?? words(entry));
  }
  return { title: readable(call?.title || call?.kind || 'Run a tool'), parts };
};

/**
 * The requests that wait for the user, the oldest first (#261): of every agent, whichever is chosen in the panel, and none
 * takes the place of another. They go when their turn ends.
 */
export const nextPermissions = (waiting: PermissionRequest[], event: LocalAgentEvent): PermissionRequest[] => {
  if (event.type === 'permission') return [...waiting.filter(({ requestId }) => requestId !== event.requestId), event];
  if (event.type === 'exit' || event.type === 'turn') return waiting.some(({ agent }) => agent === event.agent) ? waiting.filter(({ agent }) => agent !== event.agent) : waiting;
  return waiting;
};

export const callKey = (agent: LocalAgentId, toolCallId: string) => `${agent} ${toolCallId}`;
