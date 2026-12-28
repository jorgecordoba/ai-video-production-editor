/**
 * Renderer side of the external-agent connection (server/services/agent-connect.js and
 * server/services/studio-mcp-server.js): status, one-click connect for Claude Code / Codex /
 * Claude Desktop, the token, and a live feed of tool calls agents make.
 */
import { backend } from '../backend/client.ts';

export type StudioConnectClientId = 'claude-code' | 'codex' | 'claude-desktop';

export type StudioConnectStatus = {
  server: {
    running: boolean;
    port: number;
    mcpUrl: string | null;
    apiUrl: string | null;
    token: string;
    toolCount: number;
    discoveryFile: string;
    /** The tab of the app where agents work: this one, another one or none. */
    worksIn?: 'here' | 'elsewhere' | 'none';
  };
  serverName: string;
  bridge: { command: string; args: string[]; env: Record<string, string> };
  clients: Array<{ id: StudioConnectClientId; label: string; installed: boolean; connected: boolean; isOld?: boolean }>;
};

export type StudioConnectActivity = { phase?: 'start' | 'end'; callId?: string; tool: string; source: string; client?: string; ok?: boolean; error?: string; at: string };

const api = () => backend().studioConnect;

export const isStudioConnectAvailable = () => Boolean(api());
export const getStudioConnectStatus = () => api()?.status() ?? Promise.resolve(null);
export const connectStudioClient = (client: StudioConnectClientId) => api()!.connect({ client });
export const disconnectStudioClient = (client: StudioConnectClientId) => api()!.disconnect({ client });
export const workInThisTab = async () => { await backend().studioTools?.workHere(); };
export const regenerateStudioToken = () => api()!.regenerateToken();
export const getStudioConnectActivity = () => api()?.activity() ?? Promise.resolve([]);
export const onStudioConnectActivity = (callback: (entry: StudioConnectActivity) => void) => api()?.onActivity(callback) || (() => undefined);
