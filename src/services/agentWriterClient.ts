import { agentTurnQueue, AgentTurnCancelledError } from './agentTurnQueue.ts';
import { agentActivity, describeAgentPrompt, type AgentActivityItem } from './agentActivity.ts';
import type { LocalAgentId, LocalAgentInfo } from './localAgentsService.ts';

/**
 * Renderer side of electron/agent-writer.js: text-only turns for the AI Writer and the
 * text steps, each on a fresh, restricted agent session (see electron/agent-writer.js),
 * separate from the assistant chat in localAgentsService.ts.
 */

/** Agents usable for text: the chat agents plus Antigravity (`agy acp`). */
export type WriterAgentId = LocalAgentId | 'antigravity';
export type WriterAgentInfo = Omit<LocalAgentInfo, 'id'> & { id: WriterAgentId; loginCommand?: string };

type AgentWriterBridge = {
  listWriters?: () => Promise<WriterAgentInfo[]>;
  writeText?: (payload: { agent: WriterAgentId; text: string; requestId: string }) => Promise<{ ok: true; text: string; stopReason?: string }>;
  cancelWrite?: (payload: { requestId: string }) => Promise<{ ok: boolean }>;
  onWriteActivity?: (callback: (payload: { requestId: string; items: AgentActivityItem[] }) => void) => () => void;
};

const WRITER_AGENT_LABELS: Record<WriterAgentId, string> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };

const writerApi = (): AgentWriterBridge | undefined => (typeof window !== 'undefined' ? (window as any).electron?.localAgents : undefined);

/** Electron prefixes IPC errors with "Error invoking remote method '…': Error: "; keep the message. */
const ipcErrorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');

export const listScriptWriterAgents = async (): Promise<WriterAgentInfo[]> => {
  const api = writerApi();
  if (!api?.listWriters) return [];
  try { return await api.listWriters(); } catch { return []; }
};

/** Live activity from the main process feeds the Agent activity window (subscribed once). */
let listeningToActivity = false;
const listenToActivity = (api: AgentWriterBridge) => {
  if (listeningToActivity || !api.onWriteActivity) return;
  listeningToActivity = true;
  api.onWriteActivity((payload) => {
    if (payload && typeof payload.requestId === 'string' && Array.isArray(payload.items)) agentActivity.activity(payload.requestId, payload.items);
  });
};

/** A turn ended by the user (queued or running) rather than failed. */
export const isCancelledTurnError = (error: unknown) => error instanceof AgentTurnCancelledError || /\bwas cancelled\b/i.test(error instanceof Error ? error.message : String(error));

/**
 * One text-only agent turn; resolves with the full reply. At most two run at once.
 * `label` names the step in the Agent activity window.
 */
export const writeTextWithLocalAgent = async (agent: WriterAgentId, text: string, requestId: string, label?: string): Promise<string> => {
  const api = writerApi();
  const writeText = api?.writeText;
  if (!writeText) throw new Error('Terminal agents are only available in the desktop app.');
  listenToActivity(api!);
  agentActivity.begin({ id: requestId, agent, agentLabel: WRITER_AGENT_LABELS[agent] || agent, label: label || describeAgentPrompt(text), prompt: text });
  try {
    const reply = await agentTurnQueue.run(requestId, async () => {
      agentActivity.start(requestId);
      try {
        const result = await writeText({ agent, text, requestId });
        return result.text;
      } catch (error) {
        throw new Error(ipcErrorMessage(error));
      }
    });
    agentActivity.finish(requestId, 'done');
    return reply;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    agentActivity.finish(requestId, isCancelledTurnError(error) ? 'cancelled' : 'failed', message);
    throw error;
  }
};

/** Drops a turn still waiting in the queue, or asks the main process to stop a running one. */
export const cancelLocalAgentWrite = (requestId: string) => {
  if (agentTurnQueue.cancel(requestId)) return Promise.resolve({ ok: true });
  return writerApi()?.cancelWrite?.({ requestId });
};
