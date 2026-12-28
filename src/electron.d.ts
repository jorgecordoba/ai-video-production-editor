
export { };



declare global {
    interface Window {
        electron: {
            providerMode?: {
                mode: import('./utils/providerMode').ProviderMode;
                live: string[];
                get: () => Promise<import('./utils/providerMode').ProviderModeState>;
                choose: (mode: 'mock' | 'live') => Promise<import('./utils/providerMode').ProviderModeState>;
            };
            prices?: { fetchPages: () => Promise<{ pages: Record<string, string>; failed: string[] }> };
            fx?: {
                bakeDir: (payload: { folderPath: string; name: string; extension?: string }) => Promise<{ ok: boolean; dir?: string; path?: string; url?: string; error?: string }>;
                resolveSource: (payload: { folderPath: string; media: unknown }) => Promise<{ ok: boolean; path?: string; error?: string }>;
                bakeImage: (payload: { folderPath: string; name: string; bytes: Uint8Array; ext?: 'png' | 'exr' }) => Promise<{ ok: boolean; path?: string; url?: string; error?: string }>;
                bakeVideoBegin: (payload: { folderPath: string; name: string; width: number; height: number; fps: number; audioMedia?: unknown; audioStart?: number; audioDuration?: number }) => Promise<{ ok: boolean; sessionId?: string; error?: string }>;
                bakeVideoFrame: (payload: { sessionId: string; pixels: Uint8Array }) => Promise<{ ok: boolean; error?: string }>;
                bakeVideoEnd: (payload: { sessionId: string; cancel?: boolean }) => Promise<{ ok: boolean; path?: string; url?: string; canceled?: boolean; error?: string }>;
            };
            ofx?: import('./fx/ofx').OfxBridge;
            playback?: {
                cacheBegin: (payload: { key: string; fps: number }) => Promise<{ ok: boolean; sessionId?: string; encoder?: string; error?: string }>;
                cacheFrame: (payload: { sessionId: string; jpeg: Uint8Array | ArrayBuffer }) => Promise<{ ok: boolean; error?: string }>;
                cacheEnd: (payload: { sessionId: string; cancel?: boolean }) => Promise<{ ok: boolean; key?: string; path?: string; url?: string; canceled?: boolean; error?: string }>;
                cacheList: () => Promise<{ ok: boolean; dir?: string; entries: Array<{ key: string; path: string; url: string; bytes: number; mtimeMs: number }>; totalBytes?: number; error?: string }>;
                cacheClear: (payload?: { keys?: string[] }) => Promise<{ ok: boolean; removed?: number; error?: string }>;
                prepareMedia: (payload: { filePath: string; fileName?: string; variant: 'proxy' | 'optimized' }) => Promise<{ ok: boolean; variant?: 'proxy' | 'optimized'; sourcePath?: string; path?: string; url?: string; durationSeconds?: number | null; error?: string }>;
            };
            project: {
                selectFolder: (options?: { isOutput?: boolean }) => Promise<string | null>;
                selectFile: () => Promise<string | null>;
                mockMedia?: (payload: { folderPath: string; media: Array<{ path: string | null; url: string }> }) => Promise<boolean[]>;
                mediaFacts: (payload: { folderPath: string; path: string | null; url: string; kind: string }) => Promise<import('./utils/sequence').MediaFacts>;
                probeFolder: (payload: { folderPath: string }) => Promise<{ exists: boolean; folderExists?: boolean; empty?: boolean }>;
                initFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean }>;
                saveProject: (payload: { folderPath: string; project: any; assets?: any[] }) => Promise<{ ok: boolean }>;
                loadProject: (payload: { folderPath: string; ask?: boolean }) => Promise<{ project: any }>;
                readFile: (payload: { filePath: string }) => Promise<Uint8Array>;
                prepareVideoForEditing?: (payload: { filePath: string; fileName?: string }) => Promise<{
                    ok: boolean;
                    sourcePath: string;
                    sourceUrl: string;
                    proxyPath: string;
                    proxyUrl: string;
                    durationSeconds?: number | null;
                }>;
                openFolder: (payload: { folderPath: string }) => Promise<{ ok: boolean; error: string | null }>;
                listSystemFonts: () => Promise<{ fonts: string[]; error?: string }>;
                exportVideo: (payload: { folderPath: string; project: any; settings: any }) => Promise<{ ok: boolean; outputPath?: string; error?: string }>;
                exportStoryboardPdf: (payload: { folderPath?: string | null; defaultFileName?: string; html: string }) => Promise<{ ok: boolean; canceled?: boolean; outputPath?: string; error?: string }>;
                onExportProgress: (callback: (progress: any) => void) => void;
                removeExportProgressListener: () => void;
            };
            comfyui?: {
                start: (options: { command: string; args?: string[]; cwd?: string }) => Promise<any>;
                stop: () => Promise<any>;
                status: () => Promise<any>;
                getLogs: () => Promise<{ lines: string[] }>;
                clearLogs: () => Promise<{ ok: boolean }>;
            };
        };
    }
}
