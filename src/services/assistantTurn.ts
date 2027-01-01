/**
 * One turn of the Gemini assistant (#277): it answers, or asks for tools and is told their results, as many times as it needs.
 * Each round is paid, so a turn has an end, and the user can stop it between two steps.
 */
export const MOST_ROUNDS = 25;

type Call = { id?: string; name?: string; args?: Record<string, unknown> };
type Answer = { functionCalls?: Call[] };
export type ToolAnswer = { id?: string; name: string; response: { result: unknown } };

const STOPPED = { success: false, message: 'The user stopped the assistant, so this was not done.' };

export const runAssistantTurn = async <A extends Answer>({ ask, use, answered, isStopped, mostRounds = MOST_ROUNDS }: {
  /** The model, with all that was said until now. */
  ask: () => Promise<A>;
  use: (name: string, args: Record<string, unknown> | undefined) => Promise<unknown>;
  /** What the model asked for and what came back, together: Gemini refuses a request without its answer. */
  answered: (answer: A, results: ToolAnswer[]) => void;
  isStopped: () => boolean;
  mostRounds?: number;
}): Promise<{ end: 'answer'; answer: A } | { end: 'stopped' | 'too long' }> => {
  for (let round = 0; round < mostRounds; round += 1) {
    const answer = await ask();
    if (isStopped()) return { end: 'stopped' };
    const calls = answer.functionCalls ?? [];
    if (!calls.length) return { end: 'answer', answer };
    const results: ToolAnswer[] = [];
    for (const { id, name = '', args } of calls) results.push({ id, name, response: { result: isStopped() ? STOPPED : await use(name, args) } });
    answered(answer, results);
    if (isStopped()) return { end: 'stopped' };
  }
  return { end: 'too long' };
};
