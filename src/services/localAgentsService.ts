import type { FunctionDeclaration } from '@google/genai';

/**
 * Local coding agents (Claude Code, Codex) driven over ACP from the Electron
 * main process (electron/local-agents.js). They sign in with their own CLI login;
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
  content?: Array<{ type: string; content?: { type: string; text?: string }; text?: string }> | null;
};

export type LocalAgentEvent =
  | { type: 'update'; agent: LocalAgentId; sessionId: string; update: { sessionUpdate: 'agent_message_chunk' | 'agent_thought_chunk' | 'user_message_chunk'; content: { type: 'text'; text: string } | { type: string } } | ({ sessionUpdate: 'tool_call' | 'tool_call_update' } & AcpToolCallUpdate) | { sessionUpdate: 'plan'; entries: Array<{ content: string; status: string; priority?: string }> } | { sessionUpdate: string; [key: string]: unknown } }
  | { type: 'permission'; agent: LocalAgentId; requestId: string; toolCall: AcpToolCallUpdate; options: Array<{ optionId: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' }> }
  | { type: 'turn'; agent: LocalAgentId; phase: 'start' | 'end' | 'error'; stopReason?: string; error?: string }
  | { type: 'session'; agent: LocalAgentId; sessionId: string }
  | { type: 'exit'; agent: LocalAgentId; code: number | null }
  | { type: 'log'; agent: LocalAgentId; text: string };

type LocalAgentsBridge = {
  list: () => Promise<LocalAgentInfo[]>;
  prompt: (payload: { agent: LocalAgentId; text: string; cwd?: string | null; permissionPolicy?: 'ask' | 'allow' }) => Promise<{ ok: true; stopReason?: string }>;
  cancel: (payload: { agent: LocalAgentId }) => Promise<{ ok: boolean }>;
  stop: (payload: { agent: LocalAgentId }) => Promise<{ ok: boolean }>;
  answerPermission: (payload: { agent: LocalAgentId; requestId: string; optionId: string }) => Promise<{ ok: boolean }>;
  openLogin: (payload: { agent: LocalAgentId | 'antigravity' }) => Promise<{ ok: boolean; hint?: string }>;
  onEvent: (callback: (event: LocalAgentEvent) => void) => () => void;
};

type StudioToolSource = 'mcp' | 'api' | 'agent';
type StudioToolsBridge = {
  register: (tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>) => Promise<{ ok: boolean; count: number }>;
  onCall: (callback: (call: { callId: string; name: string; args: Record<string, unknown>; source?: StudioToolSource }) => void) => () => void;
  reply: (payload: { callId: string; result?: unknown; error?: string }) => void;
  allowFiles?: (args: Record<string, unknown>) => Promise<string[]>;
  allowFolder?: (folder: string) => Promise<void>;
};

// Window.electron is typed twice in this codebase; read through any like the sibling services.
const agentsApi = (): LocalAgentsBridge | undefined => (typeof window !== 'undefined' ? (window as any).electron?.localAgents : undefined);
const toolsApi = (): StudioToolsBridge | undefined => (typeof window !== 'undefined' ? (window as any).electron?.studioTools : undefined);

/** Electron puts its own words before the message of the main process. */
const refused = (error: unknown): never => {
  throw new Error((error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''));
};
/** The assistant inside the app names a file of this computer: the user is asked, as with other agents (#80). Throws when they say no. */
export const allowAssistantFiles = async (args: Record<string, unknown> | undefined) => { await toolsApi()?.allowFiles?.(args || {}).catch(refused); };
/**
 * What the open project keeps outside its folder, before an agent works in it (#80): a tool can reach such a file
 * without naming it (a screenshot, "all", a shot number). Asked once for all of them.
 */
const agreedOutside = new Set<string>();
export const allowOutsideFiles = async (urls: string[]) => {
  const all = [...new Set(urls)].filter((url) => !agreedOutside.has(url));
  // In parts: the main process refuses a call with too many names (#82).
  for (let at = 0; at < all.length; at += OUTSIDE_PART) await allowOutsidePart(all.slice(at, at + OUTSIDE_PART));
};
const OUTSIDE_PART = 2000;
const allowOutsidePart = async (outside: string[]): Promise<void> => {
  let tooMany = false;
  const missing = new Set(await toolsApi()?.allowFiles?.({ outside }).catch(refused).catch((error: Error) => {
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

/** What the Media page shows of this computer: a folder, also when nobody asked for it (the last one, or Movies), and the files selected in others. */
type Shown = { folder: string | null; files: string[] };
let shown: Shown = { folder: null, files: [] };
export const setShownInMedia = (next: Shown | null) => { shown = next || { folder: null, files: [] }; };
/** Before an agent sees the screen. The page may change while the user answers. */
export const allowShownInMedia = async () => {
  for (let asked: Shown | null = null; asked !== shown;) {
    asked = shown;
    if (asked.folder) await allowAgentFolder(asked.folder);
    if (asked.files.length) await allowAssistantFiles({ files: asked.files });
  }
};
/** The same before an agent sees what is in a folder. */
export const allowAgentFolder = async (folder: string) => { await toolsApi()?.allowFolder?.(folder).catch(refused); };

export const isLocalAgentsAvailable = () => Boolean(agentsApi());

export const listLocalAgents = async (): Promise<LocalAgentInfo[]> => {
  const api = agentsApi();
  if (!api) return [];
  try { return await api.list(); } catch { return []; }
};

export const promptLocalAgent = (payload: { agent: LocalAgentId; text: string; cwd?: string | null; permissionPolicy?: 'ask' | 'allow' }) => {
  const api = agentsApi();
  if (!api) throw new Error('Local agents are only available in the desktop app.');
  return api.prompt(payload);
};

export const cancelLocalAgent = (agent: LocalAgentId) => agentsApi()?.cancel({ agent });
export const stopLocalAgent = (agent: LocalAgentId) => agentsApi()?.stop({ agent });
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
  return api.onCall(async ({ callId, name, args, source }) => {
    const fn = executor[name];
    if (!fn) { api.reply({ callId, error: `Unknown tool: ${name}` }); return; }
    try {
      const result = await fn(args || {}, { source: source || 'agent' });
      api.reply({ callId, result: result ?? { ok: true } });
    } catch (error) {
      api.reply({ callId, error: error instanceof Error ? error.message : String(error) });
    }
  });
};
