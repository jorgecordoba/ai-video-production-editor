import type { GoogleGenAI } from '@google/genai';
import { geminiSchemaToJsonSchema, getLocalLlmConfig, isLocalServable, shouldUseLocalLlm, type LocalLlmConfig } from './localLlmService.ts';
import { isLocalAgentsAvailable } from './localAgentsService.ts';
import { cancelLocalAgentWrite, writeTextWithLocalAgent } from './agentWriterClient.ts';
import { startTask } from './taskCenter.ts';
import { describeAgentPrompt } from './agentActivity.ts';

/**
 * Terminal agents (Claude Code, Codex, Antigravity) as the text provider.
 *
 * Same pattern as `withLocalLlm`: the app's text steps call Gemini through
 * `ai.models.generateContent`; when an agent is the selected text provider,
 * `withAgentLlm` answers text-only requests with one text-only agent turn
 * (server/services/agent-writer.js: no studio MCP, no client file access, permission
 * requests refused, restricted session mode, empty temp folder; Claude Code also
 * without user settings, MCP servers or tools) and returns a Gemini-shaped
 * response. Requests with images, video, audio or function calling are passed on
 * to the local model or Gemini.
 */

export const AGENT_TEXT_PROVIDERS = ['claude-code', 'codex', 'antigravity'] as const;
export type AgentTextProvider = typeof AGENT_TEXT_PROVIDERS[number];

export const AGENT_TEXT_PROVIDER_LABELS: Record<AgentTextProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

/**
 * What each agent can still do in a text step (server/services/agent-utils.js: textOnlySessionParams,
 * textOnlyEnv, textOnlyModePlan). Shown next to the choice: only Claude Code is fully isolated.
 */
export const AGENT_TEXT_PROVIDER_ISOLATION: Record<AgentTextProvider, string> = {
  'claude-code': 'text only: no tools, files, settings or MCP servers',
  codex: 'read-only mode; the MCP servers in its config.toml and web search are turned off; it can still read files on this computer',
  antigravity: 'read-only mode required (refused otherwise); keeps its own settings and can read files on this computer',
};

export const isAgentTextProvider = (value: unknown): value is AgentTextProvider =>
  AGENT_TEXT_PROVIDERS.includes(value as AgentTextProvider);

type GenerateParams = { model?: string; contents?: any; config?: any };

const asArray = <T,>(value: T | T[] | undefined | null): T[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

/** Gemini accepts a string, a Part, a Content or a list of either (mirrors localLlmService). */
const normalizeContents = (contents: any): Array<{ role: string; parts: any[] }> => {
  if (typeof contents === 'string') return [{ role: 'user', parts: [{ text: contents }] }];
  const list = asArray(contents);
  if (list.length === 0) return [];
  const looksLikeContent = (item: any) => item && typeof item === 'object' && Array.isArray(item.parts);
  if (list.every(looksLikeContent)) return list.map((item: any) => ({ role: item.role || 'user', parts: item.parts }));
  return [{ role: 'user', parts: list.map((item: any) => (typeof item === 'string' ? { text: item } : item)) }];
};

const instructionText = (instruction: any): string => {
  if (!instruction) return '';
  if (typeof instruction === 'string') return instruction;
  if (Array.isArray(instruction)) return instruction.map(instructionText).join('\n');
  if (Array.isArray(instruction.parts)) return instruction.parts.map((part: any) => part?.text || '').join('\n');
  if (typeof instruction.text === 'string') return instruction.text;
  return '';
};

const expectsJson = (params: GenerateParams) => String(params.config?.responseMimeType || '').toLowerCase() === 'application/json';

const responseJsonSchema = (params: GenerateParams) => {
  const config = params.config || {};
  return config.responseJsonSchema || (config.responseSchema ? geminiSchemaToJsonSchema(config.responseSchema) : null);
};

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

/** Text in, text out: no media parts, no function calling or other tools. */
export const isAgentServable = (params: GenerateParams) => {
  if (!isLocalServable(params)) return false;
  if (asArray(params.config?.tools).length > 0) return false;
  for (const content of normalizeContents(params.contents)) {
    for (const part of content.parts || []) {
      if (part?.inlineData || part?.fileData || part?.functionCall || part?.functionResponse) return false;
    }
  }
  return true;
};

const usesTools = (params: GenerateParams) =>
  asArray(params.config?.tools).length > 0
  || normalizeContents(params.contents).some((content) => (content.parts || []).some((part: any) => part?.functionCall || part?.functionResponse));

/** The selected agent, or null (Gemini/local selected, or a server without agents). */
export const selectedAgentTextProvider = (
  config: Pick<LocalLlmConfig, 'textProvider'> = getLocalLlmConfig(),
  agentsAvailable = isLocalAgentsAvailable(),
): AgentTextProvider | null => (agentsAvailable && isAgentTextProvider(config.textProvider) ? config.textProvider : null);

export type AgentRoute =
  | { kind: 'agent'; agent: AgentTextProvider }
  | { kind: 'delegate' }
  | { kind: 'unavailable'; message: string };

/**
 * Where one generateContent call goes. With an agent selected, text-only requests go to it;
 * the rest go to the local model or Gemini, and when neither can take them the caller gets
 * a message that says what the step needs.
 */
export const routeAgentRequest = (
  params: GenerateParams,
  options: { agent: AgentTextProvider | null; hasGeminiKey: boolean; localCanServe: boolean },
): AgentRoute => {
  const { agent, hasGeminiKey, localCanServe } = options;
  if (!agent) return { kind: 'delegate' };
  if (isAgentServable(params)) return { kind: 'agent', agent };
  if (hasGeminiKey || localCanServe) return { kind: 'delegate' };
  const label = AGENT_TEXT_PROVIDER_LABELS[agent];
  return {
    kind: 'unavailable',
    message: usesTools(params)
      ? `This step uses function calling, which ${label} cannot do as a text provider. Add a Gemini key in Settings or choose a local model with tool support in Local AI.`
      : `This step needs Gemini (it makes or reads images, video or audio); ${label} only handles text. Add a Gemini key in Settings.`,
  };
};

// ---------------------------------------------------------------------------
// Gemini request → one prompt
// ---------------------------------------------------------------------------

const TEXT_ONLY_RULES = [
  'Rules for this reply:',
  '- This is a text-only task. Do not use tools, read or write files, or run commands.',
  '- Answer directly with the requested content: no preamble, no closing remarks.',
].join('\n');

const jsonRules = (schema: unknown) => [
  'Output format:',
  '- Reply with exactly one JSON value and nothing else: no Markdown code fences, no commentary.',
  schema ? `- It must match this JSON Schema:\n${JSON.stringify(schema, null, 2)}` : '- Use a JSON object.',
].join('\n');

const partsText = (parts: any[]) => parts
  .filter((part: any) => typeof part?.text === 'string' && !part.thought)
  .map((part: any) => part.text)
  .join('');

/** System instruction, conversation and output format as one plain-text prompt. */
export const buildAgentPrompt = (params: GenerateParams): string => {
  const sections: string[] = [];
  const system = instructionText(params.config?.systemInstruction).trim();
  if (system) sections.push(`Instructions:\n${system}`);

  const turns = normalizeContents(params.contents)
    .map((content) => ({ role: content.role === 'model' ? 'Assistant' : 'User', text: partsText(content.parts || []).trim() }))
    .filter((turn) => turn.text);
  if (turns.length === 1 && turns[0].role === 'User') {
    sections.push(turns[0].text);
  } else if (turns.length) {
    sections.push(`Conversation so far:\n\n${turns.map((turn) => `[${turn.role}]\n${turn.text}`).join('\n\n')}\n\nWrite the next Assistant reply.`);
  }

  sections.push(TEXT_ONLY_RULES);
  if (expectsJson(params)) sections.push(jsonRules(responseJsonSchema(params)));
  return sections.join('\n\n');
};

// ---------------------------------------------------------------------------
// Reply → text or validated JSON
// ---------------------------------------------------------------------------

/** Pull the JSON value out of a reply: drops reasoning tags, code fences and surrounding prose. */
export const extractJson = (reply: string): unknown => {
  let text = String(reply || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  try {
    return JSON.parse(text);
  } catch (firstError) {
    const start = text.search(/[[{]/);
    const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* report the first error */
      }
    }
    throw new Error(`the reply is not valid JSON (${firstError instanceof Error ? firstError.message : String(firstError)})`);
  }
};

const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

/** Light JSON Schema check (type, required, properties, items, enum); returns the first problem or null. */
export const validateJson = (value: unknown, schema: any, path = '$'): string | null => {
  if (!schema || typeof schema !== 'object') return null;
  const types = asArray(schema.type).map(String);
  if (types.length) {
    const actual = typeOf(value);
    const ok = types.some((type) => type === actual || (type === 'integer' && actual === 'number' && Number.isInteger(value)) || (type === 'number' && actual === 'number'));
    if (!ok) return `${path} should be ${types.join(' or ')}, got ${actual}`;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return `${path} should be one of ${schema.enum.map((item: unknown) => JSON.stringify(item)).join(', ')}`;
  if (typeOf(value) === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of asArray(schema.required)) {
      if (!(String(key) in record)) return `${path}.${key} is missing`;
    }
    for (const [key, sub] of Object.entries(schema.properties || {})) {
      if (key in record) {
        const problem = validateJson(record[key], sub, `${path}.${key}`);
        if (problem) return problem;
      }
    }
  }
  if (Array.isArray(value) && schema.items) {
    for (let index = 0; index < value.length; index += 1) {
      const problem = validateJson(value[index], schema.items, `${path}[${index}]`);
      if (problem) return problem;
    }
  }
  return null;
};

const parseReply = (reply: string, schema: unknown) => {
  const value = extractJson(reply);
  const problem = validateJson(value, schema);
  if (problem) throw new Error(`the JSON does not match the expected format: ${problem}`);
  return value;
};

/** Text replies: drop reasoning tags and a fence wrapped around the whole answer. */
export const cleanAgentText = (reply: string) => {
  let text = String(reply || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = text.match(/^```[a-zA-Z-]*\n([\s\S]*?)\n```$/);
  if (fenced) text = fenced[1].trim();
  return text;
};

const toGeminiResponse = (text: string, agent: AgentTextProvider) => ({
  text,
  functionCalls: undefined,
  candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', index: 0 }],
  usageMetadata: {},
  modelVersion: agent,
});

type AgentWrite = (agent: AgentTextProvider, prompt: string, requestId: string, label?: string, signal?: AbortSignal) => Promise<string>;

/**
 * Names a request's step in the Agent activity window ("Shot prompts", "Script breakdown"…).
 * The name is kept beside the params object, so nothing extra is sent to Gemini.
 */
const stepLabels = new WeakMap<object, string>();
export const agentStep = <T extends object>(label: string, params: T): T => {
  stepLabels.set(params, label);
  return params;
};

/** The step's name: the caller's label, else the first meaningful line of the request. */
export const agentStepLabel = (params: GenerateParams) => {
  const given = params && typeof params === 'object' ? stepLabels.get(params as object) : undefined;
  if (given) return given;
  const firstUser = normalizeContents(params.contents).find((content) => content.role !== 'model');
  return describeAgentPrompt(firstUser ? partsText(firstUser.parts || []) : '', 'Text step');
};

/**
 * One text-step turn, shown in the Activity center with a Cancel button (review 4, #19): the
 * steps run in the background, so without it a slow or stuck agent could not be stopped.
 */
export const trackedAgentWrite = (
  write: AgentWrite = writeTextWithLocalAgent,
  cancelWrite: (requestId: string) => unknown = cancelLocalAgentWrite,
): AgentWrite => async (agent, prompt, requestId, step, signal) => {
  const label = AGENT_TEXT_PROVIDER_LABELS[agent];
  signal?.throwIfAborted();
  let cancelled = false;
  const stop = () => { cancelled = true; void cancelWrite(requestId); };
  signal?.addEventListener('abort', stop, { once: true });
  const task = startTask({
    label: step ? `${step} (${label})` : `${label} text step`,
    kind: 'agent',
    provider: label,
    message: 'Waiting for the agent…',
    cancel: stop,
  });
  try {
    const reply = await write(agent, prompt, requestId, step);
    task.complete();
    return reply;
  } catch (error) {
    if (cancelled) {
      task.cancel(); // records it as cancelled (asking the agent again to stop is harmless)
      throw new Error(`The ${label} text step was cancelled.`);
    }
    task.fail(error);
    throw error;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
};

let requestCounter = 0;
const nextRequestId = () => `text-${Date.now()}-${requestCounter += 1}`;

/**
 * Answer one Gemini-style generateContent call with an agent turn. JSON requests get the
 * schema in the prompt and one retry that quotes the parse error.
 */
export const generateContentWithAgent = async (
  params: GenerateParams,
  agent: AgentTextProvider,
  write: AgentWrite = trackedAgentWrite(),
) => {
  const label = AGENT_TEXT_PROVIDER_LABELS[agent];
  const prompt = buildAgentPrompt(params);
  const step = agentStepLabel(params);
  const signal: AbortSignal | undefined = params.config?.abortSignal;
  const reply = await write(agent, prompt, nextRequestId(), step, signal);
  if (!expectsJson(params)) {
    const text = cleanAgentText(reply);
    if (!text) throw new Error(`${label} returned an empty reply.`);
    return toGeminiResponse(text, agent);
  }

  const schema = responseJsonSchema(params);
  try {
    return toGeminiResponse(JSON.stringify(parseReply(reply, schema)), agent);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const retryPrompt = [
      prompt,
      `Your previous reply could not be used: ${reason}.`,
      `Previous reply:\n${reply.slice(0, 6000)}`,
      'Reply again with only the corrected JSON value.',
    ].join('\n\n');
    const retry = await write(agent, retryPrompt, nextRequestId(), `${step} (retry)`, signal);
    try {
      return toGeminiResponse(JSON.stringify(parseReply(retry, schema)), agent);
    } catch (retryError) {
      throw new Error(`${label} did not return usable JSON after one retry: ${retryError instanceof Error ? retryError.message : String(retryError)}`);
    }
  }
};

/**
 * An agent turn that failed is not asked again by the callers' retry loops (#54): each retry is a
 * new agent turn on the user's plan, and a failure such as "no allowance left" repeats anyway.
 * The agent itself already had its one JSON retry.
 */
export const finalAgentError = (error: unknown): Error => {
  const final = error instanceof Error ? error : new Error(String(error));
  (final as Error & { final?: boolean }).final = true;
  return final;
};

/**
 * Route the text requests of a Gemini client to the selected terminal agent. Wrap it
 * around `withLocalLlm(...)`. Idempotent; reads the setting on every call.
 */
export const withAgentLlm = (
  ai: GoogleGenAI,
  hasGeminiKey: boolean,
  answer: typeof generateContentWithAgent = generateContentWithAgent,
  pickAgent: () => AgentTextProvider | null = () => selectedAgentTextProvider(),
): GoogleGenAI => {
  const marked = ai as GoogleGenAI & { __agentLlm?: boolean };
  if (marked.__agentLlm) return ai;
  const models = ai.models as unknown as { generateContent: (params: any) => Promise<any> };
  const original = models.generateContent.bind(ai.models);
  models.generateContent = async (params: any) => {
    const route = routeAgentRequest(params, {
      agent: pickAgent(),
      hasGeminiKey,
      localCanServe: shouldUseLocalLlm(params, hasGeminiKey),
    });
    if (route.kind === 'agent') {
      try {
        return await answer(params, route.agent);
      } catch (error) {
        throw finalAgentError(error);
      }
    }
    if (route.kind === 'unavailable') throw finalAgentError(new Error(route.message));
    return original(params);
  };
  marked.__agentLlm = true;
  return ai;
};
