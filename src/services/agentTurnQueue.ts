/**
 * Limits how many terminal-agent turns run at once. Every turn starts its own agent
 * process (server/services/agent-writer.js), and several text steps can fire together.
 * A queued turn can be cancelled before it starts.
 */

export class AgentTurnCancelledError extends Error {
  constructor() {
    super('Cancelled before the agent started.');
    this.name = 'AgentTurnCancelledError';
  }
}

type Waiter = { id: string; start: () => void; reject: (error: Error) => void };

export const createAgentTurnQueue = (maxConcurrent = 2) => {
  let running = 0;
  const waiting: Waiter[] = [];

  const next = () => {
    while (running < maxConcurrent && waiting.length) {
      const waiter = waiting.shift()!;
      running += 1;
      waiter.start();
    }
  };

  /** Run `task` once a slot is free; `id` lets `cancel` drop it while it waits. */
  const run = <T,>(id: string, task: () => Promise<T>): Promise<T> => new Promise<T>((resolve, reject) => {
    waiting.push({
      id,
      reject,
      start: () => {
        task().then(resolve, reject).finally(() => {
          running -= 1;
          next();
        });
      },
    });
    next();
  });

  /** True when the turn was still waiting and has been dropped. */
  const cancel = (id: string) => {
    const index = waiting.findIndex((waiter) => waiter.id === id);
    if (index < 0) return false;
    const [waiter] = waiting.splice(index, 1);
    waiter.reject(new AgentTurnCancelledError());
    return true;
  };

  return { run, cancel, stats: () => ({ running, waiting: waiting.length }) };
};

/** Shared by the script writer and every text step. */
export const agentTurnQueue = createAgentTurnQueue(2);
