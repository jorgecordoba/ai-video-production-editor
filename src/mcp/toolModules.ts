/**
 * MCP tool modules for the "ai-video-studio" server.
 *
 * Every page/feature contributes a module with JSON-schema tools. src/app/agentTools.ts
 * merges all modules into the tool list it publishes to the local MCP server
 * (see `registerStudioTools` in services/localAgentsService.ts), so new
 * features become agent-drivable without touching the App tool table.
 *
 * Handlers get a `StudioToolContext`: read access to the current project
 * state plus a small set of write actions provided by src/app/agentTools.ts. UI-only state
 * (e.g. an export queue that lives in a page component) is reached through
 * live commands (see liveCommands.ts).
 */
import { askWithQuote, checkedArgs, requireConfirm } from './paidGuard.ts';
import type { MediaItem, TimelineClip, TimelineTrack, Workspace } from '../types';

export type JsonSchema = {
  type: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
  enum?: Array<string | number>;
  minimum?: number;
  maximum?: number;
};

export type StudioState = {
  activeWorkspace: Workspace;
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  mediaItems: MediaItem[];
  playheadPosition: number;
  selectedClipId: string | null;
  projectPath: string | null;
  projectName?: string | null;
  /** Optional project extensions (markers …). */
  extras: Record<string, unknown>;
};

export type StudioActions = {
  setActiveWorkspace: (workspace: Workspace) => void;
  updateClip: (clip: TimelineClip) => void;
  setTimelineClips: (clips: TimelineClip[]) => void;
  setTimelineTracks: (tracks: TimelineTrack[]) => void;
  addMediaItem: (item: MediaItem) => void;
  /** A file of this computer or an address, as an item of the project. It throws when it cannot be read. */
  importMedia: (url: string) => Promise<MediaItem>;
  setPlayhead: (seconds: number) => void;
  selectClip: (clipId: string | null) => void;
  setExtra: (key: string, value: unknown) => void;
};

export type StudioToolContext = {
  getState: () => StudioState;
  actions: StudioActions;
};

export type StudioToolResult = Record<string, unknown> & { ok?: boolean; message?: string };

/** `price` null: the app does not know it. */
export type PaidQuote = {
  details?: string[];
  price?: string | null;
  /** Not shown: when it changes while the user decides, the question comes again. */
  basis?: string;
};
/** Who calls a tool. `client` is only what it says of itself; `caller` is given by the server, or by the app for its own assistant. */
export type ToolCaller = { source?: string; client?: string; caller?: string };
/** Waits for the yes of the user, and throws without one. */
export type AskBeforePaid = (tool: string, args: Record<string, unknown>, meta: ToolCaller | undefined, quote: PaidQuote) => Promise<void | (() => void)>;

export type StudioTool = {
  /** snake_case, prefixed by area: timeline_, export_, media_, … */
  name: string;
  description: string;
  parameters: JsonSchema;
  /** Marks tools that change project data (shown to users as "write"). */
  writes?: boolean;
  /** Spends provider credits (prefixed "[COSTS CREDITS]" in the description). */
  cost?: 'paid';
  /** Deletes or irreversibly overwrites data (prefixed "[DELETES]"). */
  destructive?: boolean;
  /** Of a paid tool: what the user is told before they say yes. */
  quote?: (args: Record<string, unknown>, ctx: StudioToolContext) => Promise<PaidQuote>;
  handler: (args: Record<string, unknown>, ctx: StudioToolContext) => Promise<StudioToolResult> | StudioToolResult;
};

export type StudioToolModule = {
  id: string;
  label: string;
  tools: StudioTool[];
};

const modules = new Map<string, StudioToolModule>();
const listeners = new Set<() => void>();

export function registerStudioToolModule(module: StudioToolModule): void {
  for (const tool of module.tools) {
    if (!/^[a-z][a-z0-9_]*$/.test(tool.name)) throw new Error(`Invalid MCP tool name "${tool.name}" (use snake_case).`);
  }
  modules.set(module.id, module);
  listeners.forEach((listener) => listener());
}

export function listStudioToolModules(): StudioToolModule[] {
  return [...modules.values()];
}

export function subscribeStudioToolModules(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Declarations + executor in the shape `registerStudioTools` expects. A paid tool runs only after `askBeforePaid`. */
export function collectStudioTools(getContext: () => StudioToolContext, askBeforePaid: AskBeforePaid) {
  const declarations: Array<{ name: string; description: string; parameters: JsonSchema }> = [];
  const executor: Record<string, (args: Record<string, unknown>, meta?: ToolCaller) => Promise<StudioToolResult>> = {};
  const seen = new Set<string>();
  for (const module of modules.values()) {
    for (const tool of module.tools) {
      if (seen.has(tool.name)) throw new Error(`Duplicate MCP tool name "${tool.name}" (module ${module.id}).`);
      seen.add(tool.name);
      const prefix = `${tool.cost === 'paid' ? '[COSTS CREDITS] ' : ''}${tool.destructive ? '[DELETES] ' : ''}`;
      declarations.push({ name: tool.name, description: `${prefix}${tool.description}${tool.writes ? ' (changes the project)' : ''}`, parameters: tool.parameters });
      executor[tool.name] = async (given, meta) => {
        try {
          const args = tool.cost === 'paid' ? checkedArgs(tool.name, tool.parameters, given) : given;
          if (tool.cost === 'paid') {
            requireConfirm(args ?? {}, tool.name);
            await askWithQuote(async () => await tool.quote?.(args ?? {}, getContext()) ?? {}, (quote) => askBeforePaid(tool.name, args ?? {}, meta, quote));
          }
          const result = await tool.handler(args ?? {}, getContext());
          return { ok: true, ...result };
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
      };
    }
  }
  return { declarations, executor };
}

// ------------------------------------------------------------ helpers for handlers

export const str = (args: Record<string, unknown>, key: string, fallback?: string): string => {
  const value = args[key];
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (fallback !== undefined) return fallback;
  throw new Error(`Parameter "${key}" is required.`);
};

export const numArg = (args: Record<string, unknown>, key: string, fallback?: number): number => {
  const value = typeof args[key] === 'string' ? Number(args[key]) : args[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Parameter "${key}" must be a number.`);
};
