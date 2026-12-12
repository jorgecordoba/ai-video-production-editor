import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScriptLength } from '../types';
import { generateScriptWithMode } from '../services/geminiService';
import { isAgentTextProvider } from '../services/agentLlmService';
import { getLocalLlmConfig, onLocalLlmConfigChange, setLocalLlmConfig } from '../services/localLlmService';
import { isLocalAgentsAvailable } from '../services/localAgentsService';
import { cancelLocalAgentWrite, listScriptWriterAgents, writeTextWithLocalAgent, type WriterAgentInfo } from '../services/agentWriterClient';
import { SCRIPT_PROVIDER_LABELS, writeScriptWithProvider, type ScriptProvider, type ScriptWritingMode } from '../services/scriptWriter';

/** Errors the writer already shows next to itself (agent not installed, not signed in, cancelled). */
const inlineErrors = new WeakSet<object>();

/**
 * Project AI Writer: the provider (= the app-wide text provider from Local AI), the
 * terminal agents found on this computer, and one write/cancel at a time. Agent turns
 * are text-only (electron/agent-writer.js); the script is only returned once complete.
 */
export const useScriptWriter = () => {
  const [provider, setProviderState] = useState<ScriptProvider>(() => getLocalLlmConfig().textProvider);
  useEffect(() => onLocalLlmConfigChange((config) => setProviderState(config.textProvider)), []);
  const providerRef = useRef(provider);
  providerRef.current = provider;

  const agentsAvailable = isLocalAgentsAvailable();
  const [agents, setAgents] = useState<WriterAgentInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);

  const refreshAgents = useCallback(() => {
    if (agentsAvailable) void listScriptWriterAgents().then(setAgents);
  }, [agentsAvailable]);
  useEffect(() => { refreshAgents(); }, [refreshAgents]);

  const setProvider = useCallback((next: ScriptProvider) => {
    setError(null);
    setLocalLlmConfig({ textProvider: next });
  }, []);

  const write = useCallback(async (idea: string, length: ScriptLength, mode: ScriptWritingMode): Promise<string> => {
    const current = providerRef.current;
    const agent = isAgentTextProvider(current) ? current : null;
    const fail = (err: unknown): never => {
      const failure = err instanceof Error ? err : new Error(String(err));
      setError(failure.message);
      inlineErrors.add(failure);
      refreshAgents();
      throw failure;
    };
    if (agent && !agentsAvailable) fail(new Error(`${SCRIPT_PROVIDER_LABELS[agent]} runs through its terminal login and is only available in the desktop app.`));
    const requestId = `script-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    setError(null);
    setActiveRequestId(agent ? requestId : null);
    try {
      return await writeScriptWithProvider(current, { idea, length, mode }, {
        gemini: generateScriptWithMode,
        agent: (agentId, prompt) => writeTextWithLocalAgent(agentId, prompt, requestId, 'AI Writer script'),
      });
    } catch (err) {
      if (agent) fail(err);
      throw err;
    } finally {
      setActiveRequestId(null);
    }
  }, [agentsAvailable, refreshAgents]);

  const cancel = useCallback(() => {
    if (activeRequestId) void cancelLocalAgentWrite(activeRequestId);
  }, [activeRequestId]);

  const agent = isAgentTextProvider(provider) ? provider : null;
  return {
    provider,
    setProvider,
    agent,
    agentInfo: agent ? agents.find((info) => info.id === agent) || null : null,
    agents,
    agentsAvailable,
    refreshAgents,
    error,
    clearError: () => setError(null),
    isWriting: Boolean(activeRequestId),
    write,
    cancel,
    /** True for errors already shown next to the writer (skip the global error banner). */
    showsError: (err: unknown) => typeof err === 'object' && err !== null && inlineErrors.has(err),
  };
};

export type ScriptWriterState = ReturnType<typeof useScriptWriter>;
