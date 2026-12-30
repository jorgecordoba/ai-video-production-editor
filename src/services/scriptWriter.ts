import type { ScriptLength } from '../types';

/**
 * Project AI Writer: one screenplay prompt for every provider, and the routing between
 * Gemini (geminiService) and terminal agents (Codex, Claude Code, Antigravity) driven over
 * ACP by the local server. Free of service imports so it can be unit tested;
 * callers pass the Gemini and agent functions in.
 */

export type ScriptWritingMode = 'fast' | 'slow';
export type ScriptAgentProvider = 'claude-code' | 'codex' | 'antigravity';
/** Same values as the Local AI text provider setting (localLlmService `textProvider`). */
export type ScriptProvider = 'gemini' | 'local' | ScriptAgentProvider;

export const SCRIPT_PROVIDER_LABELS: Record<ScriptProvider, string> = {
  gemini: 'Gemini',
  local: 'Local AI',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

export const SCRIPT_AGENT_PROVIDERS: ScriptAgentProvider[] = ['claude-code', 'codex', 'antigravity'];

export const isScriptProvider = (value: unknown): value is ScriptProvider =>
  value === 'gemini' || value === 'local' || SCRIPT_AGENT_PROVIDERS.includes(value as ScriptAgentProvider);

export const getScriptLengthInstruction = (length: ScriptLength): string => {
  switch (length) {
    case 'teaser': return "Write a high-impact 30-second teaser script (approx 0.5 - 1 page). Focus on hooks and mystery.";
    case 'trailer': return "Write a 60-90 second trailer script (approx 1-2 pages). Follow a 3-act structure: Setup, Confrontation, Climax.";
    case 'short': return "Write a 5-10 minute short film script (approx 5-10 pages). Develop characters and a complete narrative arc.";
    case 'feature': return "Write a detailed Treatment and the First Scene for a 90-minute feature film. Do not write the full 90 pages. Outline the major beats of the Feature Film first, then write the opening scene in standard screenplay format.";
    case 'commercial': return "Write a compelling 15-60 second TV Commercial / Ad script. Focus on: 1. The Hook (Grab attention immediately), 2. The Value Proposition (Solve a problem), 3. The Call to Action (CTA). Keep dialogue snappy. Mention specific products/logos visually.";
    case 'micro-drama': return "Write a compact vertical micro-drama script for 45-120 seconds (ReelShort style). Start with a hook in the first 3 seconds, include a sharp emotional twist, and end with a cliffhanger.";
    case 'reelshort': return "Write an episodic ReelShort-style script (2-4 minutes). Use fast pacing, high emotional stakes, short punchy dialogue beats, and 2-3 cliffhanger moments.";
    default: return "Write a cinematic script with clear scene structure and visual storytelling.";
  }
};

/** The screenplay brief shared by every provider. */
export const buildScreenplayPrompt = (idea: string, length: ScriptLength, setting = ''): string => `You are an expert screenwriter embodying the storytelling principles of Robert McKee (Story) and Joseph Campbell (The Hero's Journey).

        Task: Write a script based on the idea: "${idea}".
        Format: Standard Final Draft Industry Format (Scene Headings in CAPS, Character names centered, Dialogue centered).

        ${getScriptLengthInstruction(length)}
${setting ? `\n${setting}\n` : ''}
        Apply McKee's principle of "Conflict" in every scene. Ensure the dialogue has subtext.`;

/**
 * Terminal agents are coding agents: tell them this is a text-only turn and what the reply
 * must contain. Gemini gets Fast/Quality through model choice; agents get it as an instruction.
 */
export const buildAgentScreenplayPrompt = (idea: string, length: ScriptLength, mode: ScriptWritingMode, setting = ''): string => [
  buildScreenplayPrompt(idea, length, setting).replace(/^ {8}/gm, ''),
  '',
  mode === 'fast'
    ? 'Pace: write a tight, efficient first draft.'
    : 'Pace: take the time for a polished draft; revise structure, conflict and dialogue before you answer.',
  '',
  'Rules for this reply:',
  '- This is a writing task only. Do not use tools, read or write files, or run commands.',
  '- Reply with the screenplay text only: no preamble, no explanation, no closing remarks, no Markdown code fences.',
].join('\n');

/** Drop the wrapping some agents add anyway: a lone code fence or a "Here is the script:" line. */
export const cleanAgentScript = (text: string): string => {
  let result = String(text || '').trim();
  const fenced = result.match(/^```[a-zA-Z-]*\n([\s\S]*?)\n```$/);
  if (fenced) result = fenced[1].trim();
  result = result.replace(/^(?:sure[,!.]?\s*)?here(?:'s| is) (?:the|your|a) [^\n]{0,60}(?:script|screenplay|draft)[^\n]{0,40}:\s*\n+/i, '');
  return result.trim();
};

export type ScriptWriterDeps = {
  gemini: (idea: string, length: ScriptLength, mode: ScriptWritingMode, setting?: string) => Promise<string>;
  agent: (agent: ScriptAgentProvider, prompt: string) => Promise<string>;
};

/** Route one writing request; resolves with the finished script or throws without side effects. */
export const writeScriptWithProvider = async (
  provider: ScriptProvider,
  request: { idea: string; length: ScriptLength; mode: ScriptWritingMode; setting?: string },
  deps: ScriptWriterDeps,
): Promise<string> => {
  const idea = request.idea.trim();
  if (!idea) throw new Error('Please enter an idea.');
  // Local AI goes through the Gemini client, which withLocalLlm answers from the local model.
  if (provider === 'gemini' || provider === 'local') return deps.gemini(idea, request.length, request.mode, request.setting);
  if (!SCRIPT_AGENT_PROVIDERS.includes(provider)) throw new Error(`Unknown script provider: ${provider}`);
  const raw = await deps.agent(provider, buildAgentScreenplayPrompt(idea, request.length, request.mode, request.setting));
  const script = cleanAgentScript(raw);
  if (!script) throw new Error(`${SCRIPT_PROVIDER_LABELS[provider]} returned an empty script.`);
  return script;
};
