import React from 'react';
import type { ScriptWriterState } from '../hooks/useScriptWriter';
import { openLocalAgentLogin } from '../services/localAgentsService';
import { AGENT_TEXT_PROVIDER_ISOLATION, isAgentTextProvider } from '../services/agentLlmService';
import { SCRIPT_AGENT_PROVIDERS, SCRIPT_PROVIDER_LABELS, type ScriptProvider } from '../services/scriptWriter';

/** Who writes the script: the app-wide text provider (Gemini, Local AI or a terminal agent). */
export const ScriptWriterProviderSelect: React.FC<{ writer: ScriptWriterState }> = ({ writer }) => (
  <select
    value={writer.provider}
    onChange={(event) => writer.setProvider(event.target.value as ScriptProvider)}
    onFocus={writer.refreshAgents}
    disabled={writer.isWriting}
    title="Who writes the script. Terminal agents use your own Codex, Claude Code or Antigravity login on this computer. Same setting as Local AI → Use for text features."
    className="bg-gray-800 border border-gray-600 rounded-lg p-2 text-sm text-gray-300"
  >
    <option value="gemini">{SCRIPT_PROVIDER_LABELS.gemini}</option>
    <option value="local">{SCRIPT_PROVIDER_LABELS.local}</option>
    {SCRIPT_AGENT_PROVIDERS.map((id) => {
      const info = writer.agents.find((agent) => agent.id === id);
      const suffix = !writer.agentsAvailable ? ' (desktop app)' : !info?.installed ? ' (not installed)' : '';
      return (
        <option key={id} value={id} disabled={!writer.agentsAvailable && writer.provider !== id}>
          {SCRIPT_PROVIDER_LABELS[id]}{suffix}
        </option>
      );
    })}
  </select>
);

/** CLI status, errors (with "Open login" for sign-in errors) and Cancel while an agent writes. */
export const ScriptWriterStatus: React.FC<{ writer: ScriptWriterState }> = ({ writer }) => {
  const { agent, agentInfo, error } = writer;
  return (
    <>
      {agent && (
        <p className="text-[11px] text-gray-400">
          {!writer.agentsAvailable
            ? `${SCRIPT_PROVIDER_LABELS[agent]} uses the CLI login on your computer, so it only works in the desktop app.`
            : !agentInfo?.installed
              ? `${SCRIPT_PROVIDER_LABELS[agent]} CLI not found on PATH. ${agentInfo?.loginHint || ''}`
              : `${SCRIPT_PROVIDER_LABELS[agent]}${agentInfo.version ? ` ${agentInfo.version}` : ''} writes with your own terminal login; ${isAgentTextProvider(agent) ? AGENT_TEXT_PROVIDER_ISOLATION[agent] : 'text only'}.`}
        </p>
      )}
      {error && (
        <div className="text-[11px] text-red-300 bg-red-950/40 border border-red-800/60 rounded-lg p-2 flex items-start gap-2" role="alert">
          <span className="flex-grow">{error}</span>
          {agent && /not signed in/i.test(error) && (
            <button type="button" className="text-red-100 underline shrink-0" onClick={() => { void openLocalAgentLogin(agent); }}>
              Open login
            </button>
          )}
          <button type="button" className="text-red-200 shrink-0" aria-label="Dismiss" onClick={writer.clearError}>×</button>
        </div>
      )}
      {writer.isWriting && agent && (
        <button type="button" onClick={writer.cancel} className="bg-gray-700 hover:bg-gray-600 text-white font-bold py-2 rounded-lg text-sm w-full">
          Cancel ({SCRIPT_PROVIDER_LABELS[agent]} is writing…)
        </button>
      )}
    </>
  );
};
