import React, { useEffect, useState } from 'react';
import { AGENT_TEXT_PROVIDERS, AGENT_TEXT_PROVIDER_ISOLATION, AGENT_TEXT_PROVIDER_LABELS, type AgentTextProvider } from '../services/agentLlmService';
import { isLocalAgentsAvailable } from '../services/localAgentsService';
import { listScriptWriterAgents, type WriterAgentInfo } from '../services/agentWriterClient';
import type { LocalLlmConfig } from '../services/localLlmService';

/**
 * Extra "Use for text features" choices in Local AI: a terminal agent signed in on this
 * computer answers every text step (see agentLlmService.ts). Desktop app only.
 */
const AgentTextProviderOptions: React.FC<{
  value: LocalLlmConfig['textProvider'];
  onChange: (provider: AgentTextProvider) => void;
}> = ({ value, onChange }) => {
  const available = isLocalAgentsAvailable();
  const [agents, setAgents] = useState<WriterAgentInfo[]>([]);
  useEffect(() => {
    if (available) void listScriptWriterAgents().then(setAgents);
  }, [available]);

  return (
    <>
      {AGENT_TEXT_PROVIDERS.map((id) => {
        const info = agents.find((agent) => agent.id === id);
        const status = !available ? 'desktop app only'
          : !info ? 'checking…'
            : !info.installed ? `not installed. ${info.loginHint}`
              : `${info.version || 'installed'}; uses your own CLI login`;
        return (
          <label key={id}>
            <input type="radio" checked={value === id} disabled={!available} onChange={() => onChange(id)} />
            <span>
              <strong>{AGENT_TEXT_PROVIDER_LABELS[id]}</strong> for all text steps, {AGENT_TEXT_PROVIDER_ISOLATION[id]} <em className="text-gray-400">({status})</em>
            </span>
          </label>
        );
      })}
    </>
  );
};

export default AgentTextProviderOptions;
