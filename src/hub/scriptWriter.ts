import type { ScriptLength } from '../types';
import { generateScriptWithMode } from '../services/geminiService';
import { isAgentTextProvider } from '../services/agentLlmService';
import { getLocalLlmConfig, onLocalLlmConfigChange, setLocalLlmConfig } from '../services/localLlmService';
import { NO_LOCAL_AGENTS, isLocalAgentsAvailable } from '../services/localAgentsService';
import { cancelLocalAgentWrite, listScriptWriterAgents, writeTextWithLocalAgent, type WriterAgentInfo } from '../services/agentWriterClient';
import { SCRIPT_PROVIDER_LABELS, writeScriptWithProvider, type ScriptProvider, type ScriptWritingMode } from '../services/scriptWriter';
import { createStore, derived } from '../state/store.ts';

/**
 * Project AI Writer: the provider (= the app-wide text provider from Local AI), the
 * terminal agents found on this computer, and one write/cancel at a time. Agent turns
 * are text-only (server/services/agent-writer.js); the script is only returned once complete.
 */
const writer = createStore({
    provider: getLocalLlmConfig().textProvider as ScriptProvider,
    agents: [] as WriterAgentInfo[],
    error: null as string | null,
    activeRequestId: null as string | null,
});
onLocalLlmConfigChange((config) => writer.patch({ provider: config.textProvider }));

/** Errors the writer already shows next to itself (agent not installed, not signed in, cancelled). */
const inlineErrors = new WeakSet<object>();

export const refreshAgents = () => {
    if (isLocalAgentsAvailable()) void listScriptWriterAgents().then((agents) => writer.patch({ agents }));
};

const setProvider = (next: ScriptProvider) => {
    writer.patch({ error: null });
    setLocalLlmConfig({ textProvider: next });
};

const write = async (idea: string, length: ScriptLength, mode: ScriptWritingMode, setting = ''): Promise<string> => {
    const { provider } = writer.now();
    const agent = isAgentTextProvider(provider) ? provider : null;
    const fail = (err: unknown): never => {
        const failure = err instanceof Error ? err : new Error(String(err));
        writer.patch({ error: failure.message });
        inlineErrors.add(failure);
        refreshAgents();
        throw failure;
    };
    if (agent && !isLocalAgentsAvailable()) fail(new Error(`${SCRIPT_PROVIDER_LABELS[agent]} runs through its terminal login. ${NO_LOCAL_AGENTS}`));
    const requestId = `script-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    writer.patch({ error: null, activeRequestId: agent ? requestId : null });
    try {
        return await writeScriptWithProvider(provider, { idea, length, mode, setting }, {
            gemini: generateScriptWithMode,
            agent: (agentId, prompt) => writeTextWithLocalAgent(agentId, prompt, requestId, 'AI Writer script'),
        });
    } catch (err) {
        if (agent) fail(err);
        throw err;
    } finally {
        writer.patch({ activeRequestId: null });
    }
};

const cancel = () => {
    const { activeRequestId } = writer.now();
    if (activeRequestId) void cancelLocalAgentWrite(activeRequestId);
};

const clearError = () => writer.patch({ error: null });

/** True for errors already shown next to the writer (skip the global error banner). */
const showsError = (err: unknown) => typeof err === 'object' && err !== null && inlineErrors.has(err);

export const getScriptWriter = derived(() => {
    const { provider, agents, error, activeRequestId } = writer.get();
    const agent = isAgentTextProvider(provider) ? provider : null;
    return {
        provider,
        setProvider,
        agent,
        agentInfo: agent ? agents.find((info) => info.id === agent) || null : null,
        agents,
        agentsAvailable: isLocalAgentsAvailable(),
        refreshAgents,
        error,
        clearError,
        isWriting: Boolean(activeRequestId),
        write,
        cancel,
        showsError,
    };
});

export type ScriptWriterState = ReturnType<typeof getScriptWriter>;
