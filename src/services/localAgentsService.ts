import { closePaidQuestion } from './paidConsent.ts';
import type { FunctionDeclaration } from '@google/genai';
import { backend } from '../backend/client.ts';
import { fileAddress, filePathToUrl, isServedAddress, mapAddresses, playbackAddress, serveFolder } from '../utils/fileUrl.ts';

/**
 * Local coding agents (Claude Code, Codex) driven over ACP from the
 * local server (server/services/local-agents.js). They sign in with their own CLI login;
 * the editor never sees a token. The editor's tools are offered to them through a
 * local MCP server, registered from the renderer via `registerStudioTools`.
 */

export type LocalAgentId = 'claude-code' | 'codex';

export type LocalAgentInfo = {
  id: LocalAgentId;
  label: string;
  installed: boolean;
  binary: string | null;
  version: string | null;
  adapterAvailable: boolean;
  login: 'signed-in' | 'likely' | 'unknown';
  loginHint: string;
  running: boolean;
};

export type AcpToolCallUpdate = {
  toolCallId: string;
  title?: string | null;
  kind?: string | null;
  status?: 'pending' | 'in_progress' | 'completed' | 'failed' | null;
  content?: Array<{ type: string; content?: { type: string; text?: string }; text?: string; path?: string; oldText?: string | null; newText?: string }> | null;
  /** What the tool runs with, as the agent sends it. */
  rawInput?: unknown;
  locations?: Array<{ path: string; line?: number | null }> | null;
};

export type LocalAgentEvent =
  | { type: 'update'; agent: LocalAgentId; sessionId: string; update: { sessionUpdate: 'agent_message_chunk' | 'agent_thought_chunk' | 'user_message_chunk'; content: { type: 'text'; text: string } | { type: string } } | ({ sessionUpdate: 'tool_call' | 'tool_call_update' } & AcpToolCallUpdate) | { sessionUpdate: 'plan'; entries: Array<{ content: string; status: string; priority?: string }> } | { sessionUpdate: string; [key: string]: unknown } }
  | { type: 'permission'; agent: LocalAgentId; requestId: string; toolCall: AcpToolCallUpdate; options: Array<{ optionId: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' }> }
  | { type: 'turn'; agent: LocalAgentId; phase: 'start' | 'end' | 'error'; stopReason?: string; error?: string }
  | { type: 'session'; agent: LocalAgentId; sessionId: string }
  | { type: 'exit'; agent: LocalAgentId; code: number | null }
  | { type: 'log'; agent: LocalAgentId; text: string };

export type StudioToolSource = 'mcp' | 'api' | 'agent';
const agentsApi = () => backend().localAgents;
const toolsApi = () => backend().studioTools;

/** The assistant inside the app names a file of this computer: the user is asked, as with other agents (#80). Throws when they say no. */
export const allowAssistantFiles = async (args: Record<string, unknown> | undefined) => { await toolsApi()?.allowFiles?.(mapAddresses(args || {}, (text) => fileAddress(text.trim()))); };
/** The same when any agent names a file by the address the page plays it from, which says nothing to the local server (#111). */
export const allowServedFiles = async (args: Record<string, unknown> | undefined) => {
  const files = new Set<string>();
  const look = (value: unknown) => mapAddresses(value, (text) => {
    const file = fileAddress(text.trim());
    if (file !== text.trim()) files.add(file);
    // The page would still show it, written in another way.
    else if (isServedAddress(text)) throw new Error('This address of a project file cannot be used. Name the file by its item, or by its path.');
    // Some tools take JSON as a text.
    else if (/^\s*[[{]/.test(text) && /api\/v1/i.test(text)) { let inside: unknown; try { inside = JSON.parse(text); } catch { return text; } look(inside); }
    return text;
  });
  look(args);
  if (files.size) await allowAssistantFiles({ files: [...files] });
};
/**
 * What the open project keeps outside its folder, before an agent works in it (#80): a tool can reach such a file
 * without naming it (a screenshot, "all", a shot number). Asked once for all of them.
 */
const agreedOutside = new Set<string>();
export const allowOutsideFiles = async (urls: string[]) => {
  const all = [...new Set(urls.map(fileAddress))].filter((url) => !agreedOutside.has(url));
  // In parts: the local server refuses a call with too many names (#82).
  for (let at = 0; at < all.length; at += OUTSIDE_PART) await allowOutsidePart(all.slice(at, at + OUTSIDE_PART));
};
const OUTSIDE_PART = 2000;
const allowOutsidePart = async (outside: string[]): Promise<void> => {
  let tooMany = false;
  const missing = new Set(await toolsApi()?.allowFiles?.({ outside }).catch((error: Error) => {
    // One address can be read as several names.
    tooMany = outside.length > 1 && /names too many files/.test(error.message);
    if (tooMany) return [];
    throw new Error(`This project, or one in the Library, uses files from outside its folder. An agent can only go on when the user allows them: here, or by copying them into the project with the notice in the app. ${error.message}`);
  }));
  if (tooMany) {
    const half = Math.ceil(outside.length / 2);
    await allowOutsidePart(outside.slice(0, half));
    return allowOutsidePart(outside.slice(half));
  }
  outside.forEach((url) => { if (!missing.has(url)) agreedOutside.add(url); });
};


export const isLocalAgentsAvailable = () => Boolean(agentsApi());
/** Why there are none here. */
export const NO_LOCAL_AGENTS = 'Local agents are off in this server. They work when it runs on your own computer: not inside Docker, nor started with --no-agents.';

export const listLocalAgents = async (): Promise<LocalAgentInfo[]> => {
  const api = agentsApi();
  if (!api) return [];
  try { return await api.list(); } catch { return []; }
};

export const promptLocalAgent = (payload: { agent: LocalAgentId; text: string; cwd?: string | null }) => {
  const api = agentsApi();
  if (!api) throw new Error(NO_LOCAL_AGENTS);
  return api.prompt(payload);
};

export const cancelLocalAgent = (agent: LocalAgentId) => { closePaidQuestion(); return agentsApi()?.cancel({ agent }); };
export const stopLocalAgent = (agent: LocalAgentId) => { closePaidQuestion(); return agentsApi()?.stop({ agent }); };
export const answerLocalAgentPermission = (agent: LocalAgentId, requestId: string, optionId: string) => agentsApi()?.answerPermission({ agent, requestId, optionId });
export const openLocalAgentLogin = (agent: LocalAgentId | 'antigravity') => agentsApi()?.openLogin({ agent });
export const onLocalAgentEvent = (callback: (event: LocalAgentEvent) => void): (() => void) => agentsApi()?.onEvent(callback) || (() => undefined);

/** Gemini's FunctionDeclaration schema uses upper-case Type enums; MCP wants plain JSON Schema. */
const toJsonSchema = (schema: any): any => {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'type' && typeof value === 'string') out.type = value.toLowerCase();
    else if (key === 'properties' && value && typeof value === 'object') out.properties = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, toJsonSchema(v)]));
    else if (key === 'items') out.items = toJsonSchema(value);
    else if (key === 'nullable') continue;
    else out[key] = value;
  }
  return out;
};

/**
 * Publish the assistant's tools to the local MCP server and serve calls from it.
 * Returns an unsubscribe function; call again whenever the tool set changes.
 */
export const registerStudioTools = (
  tools: Array<FunctionDeclaration | { name: string; description?: string; parameters?: unknown }>,
  executor: { [name: string]: Function },
): (() => void) => {
  const api = toolsApi();
  if (!api) return () => undefined;
  const list = tools.map((tool) => ({
    name: tool.name || 'tool',
    description: tool.description || '',
    inputSchema: toJsonSchema(tool.parameters) || { type: 'object', properties: {} },
  }));
  void api.register(list);
  // A server that was started again knows no tools (#152).
  const stopComingBack = backend().session?.onBack(() => { void api.register(list); });
  const stopCalls = api.onCall(async ({ callId, name, args: given, source, client, caller, folders }) => {
    // A page of the local server plays the files that the agent named, and the user allowed, from there.
    const { mediaRoot } = backend();
    if (mediaRoot) for (const { folderPath, projectId } of folders ?? []) serveFolder(filePathToUrl(folderPath), mediaRoot, projectId);
    const args = folders?.length ? mapAddresses(given, playbackAddress) : given;
    const fn = executor[name];
    if (!fn) { api.reply({ callId, error: `Unknown tool: ${name}` }); return; }
    try {
      const result = await fn(args || {}, { source: source || 'agent', client, caller });
      api.reply({ callId, result: result ?? { ok: true } });
    } catch (error) {
      api.reply({ callId, error: error instanceof Error ? error.message : String(error) });
    }
  });
  return () => { stopCalls(); stopComingBack?.(); };
};
