import { agentTurnQueue } from './agentTurnQueue.ts';
import type { LocalAgentId, LocalAgentInfo } from './localAgentsService.ts';

/**
 * Renderer side of electron/agent-writer.js: text-only turns for the AI Writer and the
 * text steps, each on a fresh agent session (no tools, no file access, permission
 * requests refused), separate from the assistant chat in localAgentsService.ts.
 */

/** Agents usable for text: the chat agents plus Antigravity (`agy acp`). */
export type WriterAgentId = LocalAgentId | 'antigravity';
export type WriterAgentInfo = Omit<LocalAgentInfo, 'id'> & { id: WriterAgentId; loginCommand?: string };

type AgentWriterBridge = {
  listWriters?: () => Promise<WriterAgentInfo[]>;
  writeText?: (payload: { agent: WriterAgentId; text: string; requestId: string }) => Promise<{ ok: true; text: string; stopReason?: string }>;
  cancelWrite?: (payload: { requestId: string }) => Promise<{ ok: boolean }>;
};

const writerApi = (): AgentWriterBridge | undefined => (typeof window !== 'undefined' ? (window as any).electron?.localAgents : undefined);

/** Electron prefixes IPC errors with "Error invoking remote method '…': Error: "; keep the message. */
const ipcErrorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');

export const listScriptWriterAgents = async (): Promise<WriterAgentInfo[]> => {
  const api = writerApi();
  if (!api?.listWriters) return [];
  try { return await api.listWriters(); } catch { return []; }
};

/** One text-only agent turn; resolves with the full reply. At most two run at once. */
export const writeTextWithLocalAgent = async (agent: WriterAgentId, text: string, requestId: string): Promise<string> => {
  const writeText = writerApi()?.writeText;
  if (!writeText) throw new Error('Terminal agents are only available in the desktop app.');
  return agentTurnQueue.run(requestId, async () => {
    try {
      const result = await writeText({ agent, text, requestId });
      return result.text;
    } catch (error) {
      throw new Error(ipcErrorMessage(error));
    }
  });
};

/** Drops a turn still waiting in the queue, or asks the main process to stop a running one. */
export const cancelLocalAgentWrite = (requestId: string) => {
  if (agentTurnQueue.cancel(requestId)) return Promise.resolve({ ok: true });
  return writerApi()?.cancelWrite?.({ requestId });
};
