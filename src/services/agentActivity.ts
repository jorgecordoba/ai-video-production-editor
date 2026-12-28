/**
 * Agent activity: what each text-only agent turn (text steps and the AI Writer) is doing, for the
 * floating Agent activity window. Kept in memory only (last MAX_TURNS turns, cleared when the app
 * closes): prompts and replies are not written to the project.
 *
 * server/services/agent-writer.js streams each turn's reply, thoughts, tool calls and plan on
 * 'localAgents:writeActivity'; agentWriterClient.ts records when a turn is queued, starts and ends.
 */

export type AgentActivityItem =
  | { kind: 'text' | 'thought'; text: string }
  | { kind: 'tool'; id: string; title?: string; status?: string }
  | { kind: 'plan'; entries: Array<{ content: string; status: string }> };

export type AgentTurnStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export type AgentTurn = {
  id: string;
  agent: string;
  agentLabel: string;
  label: string;
  prompt: string;
  status: AgentTurnStatus;
  queuedAt: number;
  startedAt?: number;
  finishedAt?: number;
  items: AgentActivityItem[];
  /** Characters of reply text and thoughts received (the window shows only the last part of a huge reply). */
  receivedChars: number;
  error?: string;
};

export const MAX_TURNS = 50;
const MAX_PROMPT_CHARS = 20_000;
/** Per turn; older text is dropped from the front so a runaway reply cannot fill the memory. */
const MAX_TEXT_CHARS = 200_000;

type Listener = (turns: AgentTurn[]) => void;

export const createAgentActivityStore = (now: () => number = Date.now) => {
  let turns: AgentTurn[] = [];
  const listeners = new Set<Listener>();
  const emit = () => { const snapshot = turns; listeners.forEach((listener) => listener(snapshot)); };
  const patch = (id: string, fn: (turn: AgentTurn) => AgentTurn) => {
    let changed = false;
    turns = turns.map((turn) => {
      if (turn.id !== id) return turn;
      changed = true;
      return fn(turn);
    });
    if (changed) emit();
  };

  const trimText = (items: AgentActivityItem[]) => {
    let total = items.reduce((sum, item) => sum + (item.kind === 'text' || item.kind === 'thought' ? item.text.length : 0), 0);
    if (total <= MAX_TEXT_CHARS) return items;
    const out = [...items];
    while (total > MAX_TEXT_CHARS && out.length) {
      const first = out[0];
      if (first.kind !== 'text' && first.kind !== 'thought') { out.shift(); continue; }
      const excess = total - MAX_TEXT_CHARS;
      if (first.text.length <= excess) { out.shift(); total -= first.text.length; continue; }
      out[0] = { ...first, text: `…${first.text.slice(excess + 1)}` };
      total = MAX_TEXT_CHARS;
    }
    return out;
  };

  const add = (items: AgentActivityItem[], incoming: AgentActivityItem[]) => {
    const out = [...items];
    for (const item of incoming) {
      const last = out[out.length - 1];
      if ((item.kind === 'text' || item.kind === 'thought') && last && last.kind === item.kind) {
        out[out.length - 1] = { ...last, text: last.text + item.text };
      } else if (item.kind === 'tool') {
        // tool_call_update: update the call in place.
        const index = out.findIndex((entry) => entry.kind === 'tool' && entry.id === item.id);
        if (index >= 0) out[index] = { ...(out[index] as typeof item), ...Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)) } as typeof item;
        else out.push(item);
      } else if (item.kind === 'plan') {
        const index = out.findIndex((entry) => entry.kind === 'plan');
        if (index >= 0) out[index] = item;
        else out.push(item);
      } else {
        out.push(item);
      }
    }
    return trimText(out);
  };

  return {
    /** A turn was asked for (it may wait for one of the two agent slots). */
    begin: (input: { id: string; agent: string; agentLabel: string; label: string; prompt: string }) => {
      const prompt = input.prompt.length > MAX_PROMPT_CHARS ? `${input.prompt.slice(0, MAX_PROMPT_CHARS)}\n…` : input.prompt;
      const turn: AgentTurn = { ...input, prompt, status: 'queued', queuedAt: now(), items: [], receivedChars: 0 };
      turns = [turn, ...turns.filter((entry) => entry.id !== input.id)].slice(0, MAX_TURNS);
      emit();
    },
    start: (id: string) => patch(id, (turn) => (turn.status === 'queued' ? { ...turn, status: 'running', startedAt: now() } : turn)),
    activity: (id: string, items: AgentActivityItem[]) => {
      if (!items.length) return;
      patch(id, (turn) => ({
        ...turn,
        status: turn.status === 'queued' ? 'running' : turn.status,
        startedAt: turn.startedAt ?? now(),
        items: add(turn.items, items),
        receivedChars: turn.receivedChars + items.reduce((sum, item) => sum + (item.kind === 'text' || item.kind === 'thought' ? item.text.length : 0), 0),
      }));
    },
    finish: (id: string, status: 'done' | 'failed' | 'cancelled', error?: string) => patch(id, (turn) => ({ ...turn, status, finishedAt: now(), ...(error ? { error } : {}) })),
    /** Remove finished turns from the list (running ones stay). */
    clearFinished: () => {
      const next = turns.filter((turn) => turn.status === 'queued' || turn.status === 'running');
      if (next.length === turns.length) return;
      turns = next;
      emit();
    },
    get: () => turns,
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      listener(turns);
      return () => { listeners.delete(listener); };
    },
  };
};

export const agentActivity = createAgentActivityStore();

export const isTurnActive = (turn: AgentTurn) => turn.status === 'queued' || turn.status === 'running';

/**
 * A short name for a text step when its caller did not give one: the first meaningful line of
 * the request, without markdown.
 */
export const describeAgentPrompt = (prompt: string, fallback = 'Text step') => {
  const line = String(prompt || '')
    .split('\n')
    .map((entry) => entry.replace(/^[#>*\-\s]+/, '').trim())
    .find((entry) => entry.length >= 8);
  if (!line) return fallback;
  return line.length > 72 ? `${line.slice(0, 71).trimEnd()}…` : line;
};
