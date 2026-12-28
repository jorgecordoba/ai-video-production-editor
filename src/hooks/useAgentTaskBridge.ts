import { useEffect } from 'react';
import { startTask, type TaskHandle } from '../services/taskCenter';
import { isLocalAgentsAvailable, onLocalAgentEvent, cancelLocalAgent, type LocalAgentId } from '../services/localAgentsService';

/**
 * Local-agent turns run in the Electron main process and
 * report through IPC events; this hook mirrors them into the task center so the
 * Activity drawer shows everything that is running, not only API calls.
 */
export const useAgentTaskBridge = () => {
  useEffect(() => {
    const disposers: Array<() => void> = [];

    if (isLocalAgentsAvailable()) {
      const turns = new Map<LocalAgentId, TaskHandle>();
      const label = (agent: LocalAgentId) => (agent === 'claude-code' ? 'Claude Code' : agent === 'codex' ? 'Codex' : agent);
      disposers.push(onLocalAgentEvent((event) => {
        if (event.type === 'turn') {
          if (event.phase === 'start') {
            turns.get(event.agent)?.complete();
            turns.set(event.agent, startTask({ label: `${label(event.agent)} is working`, kind: 'agent', provider: event.agent, estimatedMs: 90_000, message: 'Thinking…', cancel: () => { void cancelLocalAgent(event.agent); } }));
          } else {
            const task = turns.get(event.agent);
            if (task) { if (event.phase === 'error') task.fail(event.error || 'Agent turn failed'); else task.complete(event.stopReason ? `Finished (${event.stopReason})` : 'Finished'); }
            turns.delete(event.agent);
          }
        } else if (event.type === 'update') {
          const update = event.update as any;
          const task = turns.get(event.agent);
          if (task && (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') && update.title) task.update({ message: update.status === 'completed' ? `Done: ${update.title}` : update.title });
        } else if (event.type === 'permission') {
          turns.get(event.agent)?.update({ message: 'Waiting for your permission…' });
        } else if (event.type === 'exit') {
          const task = turns.get(event.agent);
          if (task) { task.fail(`${label(event.agent)} exited (${event.code ?? '?'})`); turns.delete(event.agent); }
        }
      }));
    }

    return () => disposers.forEach((dispose) => dispose());
  }, []);
};
